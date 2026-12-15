import { MealType, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { getConfiguredGeminiModel } from "@/lib/ai/gemini-provider";
import { callNvidiaJsonCompletion, isNvidiaProviderConfigured } from "@/lib/ai/nvidia-provider";
import { extractJsonFromModelText } from "@/lib/ai/provider";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError } from "@/lib/errors";
import { FINALIZED_14_DAY_CYCLE_ENTRIES, resolveCyclePosition } from "@/lib/menu/finalized-menu";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { normalizeDishName } from "@/services/menu.service";

export const APPROXIMATE_DISCLAIMER =
  "Approximate estimate only — verify quantities manually before procurement.";

const ALLOWED_UNITS = ["g", "kg", "ml", "l", "pcs", "tsp", "tbsp"] as const;
export type IngredientUnit = (typeof ALLOWED_UNITS)[number];

export interface PerServingIngredient {
  name: string;
  quantityPerServing: number;
  unit: IngredientUnit;
}

export interface ScaledIngredient extends PerServingIngredient {
  totalQuantity: number;
  displayTotal: string;
}

const geminiResponseSchema = z.object({
  ingredients: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        quantityPerServing: z.number().positive().max(2000),
        unit: z.enum(ALLOWED_UNITS),
      })
    )
    .min(1)
    .max(40),
});

export function scaleIngredientsForCount(
  perServing: PerServingIngredient[],
  studentCount: number
): ScaledIngredient[] {
  if (!Number.isInteger(studentCount) || studentCount < 1 || studentCount > 5000) {
    throw new BadRequestError("studentCount must be an integer between 1 and 5000.");
  }

  return perServing.map((item) => {
    const rawTotal = item.quantityPerServing * studentCount;
    let displayTotal: string;
    if (item.unit === "g" && rawTotal >= 1000) {
      displayTotal = `${(rawTotal / 1000).toFixed(2)} kg`;
    } else if (item.unit === "ml" && rawTotal >= 1000) {
      displayTotal = `${(rawTotal / 1000).toFixed(2)} l`;
    } else {
      displayTotal = `${Number(rawTotal.toFixed(2))} ${item.unit}`;
    }

    return {
      ...item,
      totalQuantity: Number(rawTotal.toFixed(2)),
      displayTotal,
    };
  });
}

export interface GeminiClientLike {
  fetchPerServingIngredients(displayDishName: string): Promise<PerServingIngredient[]>;
}

export const defaultGeminiClient: GeminiClientLike = {
  async fetchPerServingIngredients(displayDishName: string): Promise<PerServingIngredient[]> {
    const prompt = [
      `Return realistic vegetarian institutional mess ingredients for ONE single serving of "${displayDishName}".`,
      `Respond ONLY with JSON matching: {"ingredients":[{"name":"string","quantityPerServing":number,"unit":"g|kg|ml|l|pcs|tsp|tbsp"}]}.`,
      `Do not scale for multiple people; quantityPerServing must be for 1 serving only.`,
    ].join(" ");

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && !apiKey.startsWith("replace-with-")) {
      try {
        const model = getConfiguredGeminiModel();
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey.trim(),
            },
            signal: AbortSignal.timeout(12_000),
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.2,
                maxOutputTokens: 1024,
              },
            }),
          }
        );

        if (res.ok) {
          const payload = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawText) {
            const parsedJson = extractJsonFromModelText(rawText);
            return geminiResponseSchema.parse(parsedJson).ingredients;
          }
        }
      } catch {
        // Fall through to emergency NVIDIA NIM provider if configured
      }
    }

    if (isNvidiaProviderConfigured(process.env)) {
      const fallback = await callNvidiaJsonCompletion(prompt, {
        maxTokens: 1024,
        temperature: 0.2,
      });
      const parsedJson = extractJsonFromModelText(fallback.rawText);
      return geminiResponseSchema.parse(parsedJson).ingredients;
    }

    throw new Error("GEMINI_AND_NVIDIA_UNAVAILABLE");
  },
};

export async function getOrGenerateScaledIngredients(
  input: {
    dishName: string;
    studentCount: number;
  },
  deps: { geminiClient?: GeminiClientLike } = {}
) {
  const { display, normalized } = normalizeDishName(input.dishName);
  if (!normalized || normalized.length < 2) {
    throw new BadRequestError("Dish name must be at least 2 characters.");
  }
  if (
    !Number.isInteger(input.studentCount) ||
    input.studentCount < 1 ||
    input.studentCount > 5000
  ) {
    throw new BadRequestError("Student count must be an integer between 1 and 5000.");
  }

  const cached = await prisma.recipeCache.findUnique({
    where: { normalizedDishName: normalized },
  });

  if (cached) {
    const perServing = geminiResponseSchema.shape.ingredients.parse(cached.ingredientsJson);
    return {
      dishName: cached.displayName,
      normalizedDishName: cached.normalizedDishName,
      studentCount: input.studentCount,
      source: cached.source,
      disclaimer: APPROXIMATE_DISCLAIMER,
      fallbackRequired: false,
      ingredients: scaleIngredientsForCount(perServing, input.studentCount),
    };
  }

  try {
    const client = deps.geminiClient ?? defaultGeminiClient;
    const perServing = await client.fetchPerServingIngredients(display);
    const validated = geminiResponseSchema.shape.ingredients.parse(perServing);

    await prisma.recipeCache.create({
      data: {
        normalizedDishName: normalized,
        displayName: display,
        ingredientsJson: validated as unknown as Prisma.InputJsonValue,
        source: "GEMINI",
      },
    });

    return {
      dishName: display,
      normalizedDishName: normalized,
      studentCount: input.studentCount,
      source: "GEMINI",
      disclaimer: APPROXIMATE_DISCLAIMER,
      fallbackRequired: false,
      ingredients: scaleIngredientsForCount(validated, input.studentCount),
    };
  } catch {
    return {
      dishName: display,
      normalizedDishName: normalized,
      studentCount: input.studentCount,
      source: "MANUAL_FALLBACK",
      disclaimer: APPROXIMATE_DISCLAIMER,
      fallbackRequired: true,
      message:
        "Gemini free tier unavailable or quota exhausted. Enter per-serving ingredients manually below to save & scale.",
      ingredients: [] as ScaledIngredient[],
    };
  }
}

export async function saveRecipeCacheEdit(input: {
  adminUserId: string;
  dishName: string;
  ingredients: PerServingIngredient[];
  studentCount: number;
  ipAddress: string;
}) {
  const { display, normalized } = normalizeDishName(input.dishName);
  const validated = geminiResponseSchema.shape.ingredients.parse(input.ingredients);

  const saved = await prisma.recipeCache.upsert({
    where: { normalizedDishName: normalized },
    update: {
      displayName: display,
      ingredientsJson: validated as unknown as Prisma.InputJsonValue,
      source: "ADMIN_EDITED",
      editedById: input.adminUserId,
    },
    create: {
      normalizedDishName: normalized,
      displayName: display,
      ingredientsJson: validated as unknown as Prisma.InputJsonValue,
      source: "ADMIN_EDITED",
      editedById: input.adminUserId,
    },
  });

  await auditLogRepository.insert({
    actorId: input.adminUserId,
    actorRole: Role.ADMIN,
    action: "RECIPE_CACHE_EDITED",
    targetType: "RecipeCache",
    targetId: saved.id,
    afterJson: {
      normalizedDishName: saved.normalizedDishName,
      ingredientCount: validated.length,
    },
    ipAddress: input.ipAddress,
  });

  return {
    dishName: saved.displayName,
    normalizedDishName: saved.normalizedDishName,
    studentCount: input.studentCount,
    source: saved.source,
    disclaimer: APPROXIMATE_DISCLAIMER,
    fallbackRequired: false,
    ingredients: scaleIngredientsForCount(validated, input.studentCount),
  };
}

export async function listCachedRecipes() {
  return prisma.recipeCache.findMany({
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
}

export interface MenuDishRecipeStatus {
  normalizedDishName: string;
  displayName: string;
  usedIn: string[];
  status: "CACHED" | "MISSING";
  recipeSource: string | null;
  ingredientCount: number;
}

export async function listMenuDishRecipeCoverage(): Promise<MenuDishRecipeStatus[]> {
  const [cycleRows, cachedRows] = await Promise.all([
    prisma.menuCycle.findMany({ orderBy: [{ dayIndex: "asc" }, { mealType: "asc" }] }),
    prisma.recipeCache.findMany(),
  ]);

  const byNormalized = new Map<
    string,
    { normalizedDishName: string; displayName: string; usedIn: string[] }
  >();

  const sourceEntries: Array<{
    dayIndex: number;
    mealType: MealType;
    dishes: string[];
    labelPrefix: string;
  }> =
    cycleRows.length > 0
      ? cycleRows.map((c) => {
          const pos = resolveCyclePosition(c.anchorDate, c.anchorDate, c.cycleLength);
          const weekNum = c.dayIndex < 7 ? 1 : 2;
          const weekdayNames = [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
          ];
          const dayLabel =
            c.cycleLength === 14 && pos.dayOfWeek === 1
              ? (weekdayNames[c.dayIndex % 7] ?? `Day ${c.dayIndex + 1}`)
              : `Day ${c.dayIndex + 1}`;
          return {
            dayIndex: c.dayIndex,
            mealType: c.mealType,
            dishes: c.dishes,
            labelPrefix: c.cycleLength === 14 ? `Week ${weekNum} ${dayLabel}` : dayLabel,
          };
        })
      : FINALIZED_14_DAY_CYCLE_ENTRIES.map((e) => ({
          dayIndex: e.dayIndex,
          mealType: e.mealType,
          dishes: e.dishes,
          labelPrefix: `Week ${e.week} ${e.dayName}`,
        }));

  for (const entry of sourceEntries) {
    const slotLabel = `${entry.labelPrefix} ${entry.mealType}`;
    for (const rawDish of entry.dishes) {
      const { display, normalized } = normalizeDishName(rawDish);
      if (!normalized) continue;
      const existing = byNormalized.get(normalized);
      if (existing) {
        if (!existing.usedIn.includes(slotLabel)) {
          existing.usedIn.push(slotLabel);
        }
      } else {
        byNormalized.set(normalized, {
          normalizedDishName: normalized,
          displayName: display,
          usedIn: [slotLabel],
        });
      }
    }
  }

  const cachedMap = new Map(cachedRows.map((r) => [r.normalizedDishName, r]));

  return Array.from(byNormalized.values())
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((dish) => {
      const cached = cachedMap.get(dish.normalizedDishName);
      let ingredientCount = 0;
      if (cached && Array.isArray(cached.ingredientsJson)) {
        ingredientCount = cached.ingredientsJson.length;
      }
      return {
        normalizedDishName: dish.normalizedDishName,
        displayName: dish.displayName,
        usedIn: dish.usedIn,
        status: cached ? "CACHED" : "MISSING",
        recipeSource: cached?.source ?? null,
        ingredientCount,
      };
    });
}
