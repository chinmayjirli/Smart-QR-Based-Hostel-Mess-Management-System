import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError } from "@/lib/errors";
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
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.startsWith("replace-with-")) {
      throw new Error("GEMINI_API_KEY_MISSING");
    }

    const prompt = [
      `Return realistic vegetarian institutional mess ingredients for ONE single serving of "${displayDishName}".`,
      `Respond ONLY with JSON matching: {"ingredients":[{"name":"string","quantityPerServing":number,"unit":"g|kg|ml|l|pcs|tsp|tbsp"}]}.`,
      `Do not scale for multiple people; quantityPerServing must be for 1 serving only.`,
    ].join(" ");

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

    if (!res.ok) {
      throw new Error(`GEMINI_HTTP_${res.status}`);
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("GEMINI_EMPTY_RESPONSE");
    }

    const parsedJson = JSON.parse(rawText) as unknown;
    const validated = geminiResponseSchema.parse(parsedJson);
    return validated.ingredients;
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
