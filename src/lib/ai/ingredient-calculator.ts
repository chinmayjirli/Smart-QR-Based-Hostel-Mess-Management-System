import { MealType, RecipeStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, NotFoundError } from "@/lib/errors";
import {
  RECIPE_ALLOWED_UNITS,
  type RecipeUnit,
  convertRecipeQuantity,
  isValidFinitePositiveQuantity,
  normalizeRecipeKey,
} from "@/lib/recipes/validation";
import { toIstDateString } from "@/lib/time/ist";
import { getMealCountsAndEnsureSnapshot, type MealCountsSummary } from "@/services/counts.service";
import { getResolvedMenuForRange } from "@/services/menu.service";

export interface CalculableRecipeIngredient {
  id?: string;
  name: string;
  normalizedName?: string;
  quantityPerServing: number;
  unit: string;
}

export interface CalculableRecipe {
  id: string;
  normalizedDishName: string;
  displayName: string;
  mealCategory: MealType;
  isVegetarian: boolean;
  status: RecipeStatus;
  version: number;
  ingredients: CalculableRecipeIngredient[];
}

export interface CalculatedIngredientLine {
  name: string;
  normalizedName: string;
  quantityPerServing: number;
  perServingUnit: RecipeUnit;
  rawTotalQuantity: number;
  totalQuantity: number;
  unit: RecipeUnit;
  displayTotal: string;
}

export interface RecipeCalculationResult {
  recipeId: string;
  recipeName: string;
  normalizedDishName: string;
  recipeVersion: number;
  recipeStatus: "APPROVED";
  mealCategory: MealType;
  mealCountUsed: number;
  bufferApplied: false;
  formula: string;
  calculatedAt: string;
  ingredients: CalculatedIngredientLine[];
}

export interface UnapprovedRecipeReport {
  recipeId: string;
  recipeName: string;
  normalizedDishName: string;
  status: Exclude<RecipeStatus, "APPROVED">;
  version: number;
  reason: string;
}

export interface AuthoritativeMealCalculationResult {
  mealDate: string;
  mealType: MealType;
  isMealClosed: boolean;
  closedReason: string | null;
  menuSource: string;
  mealCountUsed: number;
  authoritativeCounts: MealCountsSummary;
  calculations: RecipeCalculationResult[];
  unapprovedRecipes: UnapprovedRecipeReport[];
  missingRecipes: Array<{ displayName: string; normalizedDishName: string }>;
  aggregatedIngredients: Array<{
    name: string;
    normalizedName: string;
    totalQuantity: number;
    unit: RecipeUnit;
    displayTotal: string;
    sourceDishes: string[];
  }>;
  calculatedAt: string;
}

function assertAllowedUnit(unit: string, ingredientName: string): RecipeUnit {
  if (!RECIPE_ALLOWED_UNITS.includes(unit as RecipeUnit)) {
    throw new BadRequestError(
      `Unsupported unit "${unit}" for ingredient "${ingredientName}".`,
      "UNSUPPORTED_UNIT"
    );
  }
  return unit as RecipeUnit;
}

export function validateAuthoritativeMealCount(mealCount: number): number {
  if (
    typeof mealCount !== "number" ||
    !Number.isFinite(mealCount) ||
    !Number.isInteger(mealCount) ||
    mealCount < 0 ||
    mealCount > 10_000
  ) {
    throw new BadRequestError(
      "mealCount must be a finite integer between 0 and 10000.",
      "INVALID_MEAL_COUNT"
    );
  }
  return mealCount;
}

export function assertCalculableApprovedRecipe(
  recipe: CalculableRecipe | null | undefined
): asserts recipe is CalculableRecipe {
  if (!recipe) {
    throw new NotFoundError("Approved recipe not found for calculation.", "RECIPE_MISSING");
  }
  if (recipe.status !== RecipeStatus.APPROVED) {
    throw new BadRequestError(
      `Recipe "${recipe.displayName}" is ${recipe.status}. Only APPROVED recipes may be used in deterministic calculations.`,
      "RECIPE_NOT_APPROVED"
    );
  }
  if (!recipe.isVegetarian) {
    throw new BadRequestError(
      `Recipe "${recipe.displayName}" is not marked vegetarian.`,
      "NON_VEGETARIAN_NOT_ALLOWED"
    );
  }
  if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) {
    throw new BadRequestError(
      `Approved recipe "${recipe.displayName}" has no structured ingredients.`,
      "EMPTY_RECIPE_INGREDIENTS"
    );
  }
}

/**
 * Formats a deterministic scaled quantity using explicit unambiguous conversions only:
 *   g <-> kg and ml <-> l.
 * Preserves pcs, tsp, and tbsp strictly in their original unit.
 */
export function formatDeterministicQuantity(
  rawQuantity: number,
  sourceUnit: RecipeUnit
): { totalQuantity: number; unit: RecipeUnit; displayTotal: string } {
  if (typeof rawQuantity !== "number" || !Number.isFinite(rawQuantity) || rawQuantity < 0) {
    throw new BadRequestError(
      "Calculated ingredient quantity must be a non-negative finite number.",
      "INVALID_QUANTITY"
    );
  }

  if (rawQuantity === 0) {
    return {
      totalQuantity: 0,
      unit: sourceUnit,
      displayTotal: `0 ${sourceUnit}`,
    };
  }

  let outputQuantity = Number(rawQuantity.toFixed(4));
  let outputUnit: RecipeUnit = sourceUnit;

  if (sourceUnit === "g" && rawQuantity >= 1000) {
    outputQuantity = convertRecipeQuantity(rawQuantity, "g", "kg");
    outputUnit = "kg";
  } else if (sourceUnit === "kg" && rawQuantity < 1) {
    outputQuantity = convertRecipeQuantity(rawQuantity, "kg", "g");
    outputUnit = "g";
  } else if (sourceUnit === "ml" && rawQuantity >= 1000) {
    outputQuantity = convertRecipeQuantity(rawQuantity, "ml", "l");
    outputUnit = "l";
  } else if (sourceUnit === "l" && rawQuantity < 1) {
    outputQuantity = convertRecipeQuantity(rawQuantity, "l", "ml");
    outputUnit = "ml";
  }

  return {
    totalQuantity: outputQuantity,
    unit: outputUnit,
    displayTotal: `${outputQuantity} ${outputUnit}`,
  };
}

/**
 * Pure deterministic calculator:
 *   Total quantity = Quantity per serving x Meal count
 * Uses zero cooking buffers, zero AI guesses, and supports 0 meal counts safely.
 */
export function calculateRecipeIngredients(
  recipe: CalculableRecipe | null | undefined,
  mealCount: number,
  options?: { now?: Date }
): RecipeCalculationResult {
  assertCalculableApprovedRecipe(recipe);
  const validatedCount = validateAuthoritativeMealCount(mealCount);

  const lines: CalculatedIngredientLine[] = recipe.ingredients.map((item) => {
    if (!isValidFinitePositiveQuantity(item.quantityPerServing)) {
      throw new BadRequestError(
        `Invalid per-serving quantity (${String(item.quantityPerServing)}) for "${item.name}" in "${recipe.displayName}".`,
        "INVALID_RECIPE_QUANTITY"
      );
    }

    const perServingUnit = assertAllowedUnit(item.unit, item.name);
    const norm = normalizeRecipeKey(item.name);
    const rawTotalQuantity = Number((item.quantityPerServing * validatedCount).toFixed(6));
    const formatted = formatDeterministicQuantity(rawTotalQuantity, perServingUnit);

    return {
      name: norm.display,
      normalizedName: item.normalizedName ?? norm.normalized,
      quantityPerServing: item.quantityPerServing,
      perServingUnit,
      rawTotalQuantity,
      totalQuantity: formatted.totalQuantity,
      unit: formatted.unit,
      displayTotal: formatted.displayTotal,
    };
  });

  return {
    recipeId: recipe.id,
    recipeName: recipe.displayName,
    normalizedDishName: recipe.normalizedDishName,
    recipeVersion: recipe.version,
    recipeStatus: "APPROVED",
    mealCategory: recipe.mealCategory,
    mealCountUsed: validatedCount,
    bufferApplied: false,
    formula: "quantityPerServing * mealCount",
    calculatedAt: (options?.now ?? new Date()).toISOString(),
    ingredients: lines,
  };
}

type AggregationBucketKey = string;

function unitAggregationGroup(unit: RecipeUnit): { group: string; baseUnit: RecipeUnit } {
  if (unit === "g" || unit === "kg") return { group: "mass", baseUnit: "g" };
  if (unit === "ml" || unit === "l") return { group: "volume", baseUnit: "ml" };
  return { group: unit, baseUnit: unit };
}

function aggregateCalculatedLines(calculations: RecipeCalculationResult[]) {
  const buckets = new Map<
    AggregationBucketKey,
    {
      name: string;
      normalizedName: string;
      baseQuantity: number;
      baseUnit: RecipeUnit;
      sourceDishes: Set<string>;
    }
  >();

  for (const calc of calculations) {
    for (const line of calc.ingredients) {
      const { group, baseUnit } = unitAggregationGroup(line.perServingUnit);
      const key = `${line.normalizedName}::${group}`;
      const baseQty =
        line.rawTotalQuantity === 0
          ? 0
          : convertRecipeQuantity(line.rawTotalQuantity, line.perServingUnit, baseUnit);

      const existing = buckets.get(key);
      if (existing) {
        existing.baseQuantity = Number((existing.baseQuantity + baseQty).toFixed(6));
        existing.sourceDishes.add(calc.recipeName);
      } else {
        buckets.set(key, {
          name: line.name,
          normalizedName: line.normalizedName,
          baseQuantity: baseQty,
          baseUnit,
          sourceDishes: new Set([calc.recipeName]),
        });
      }
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((bucket) => {
      const formatted = formatDeterministicQuantity(bucket.baseQuantity, bucket.baseUnit);
      return {
        name: bucket.name,
        normalizedName: bucket.normalizedName,
        totalQuantity: formatted.totalQuantity,
        unit: formatted.unit,
        displayTotal: formatted.displayTotal,
        sourceDishes: Array.from(bucket.sourceDishes).sort(),
      };
    });
}

/**
 * Authoritative slot-based calculator:
 * Pulls verified meal counts directly from `getMealCountsAndEnsureSnapshot` and
 * menu/closure status from `getResolvedMenuForRange`.
 * A closed meal always evaluates to 0 preparation demand.
 */
export async function calculateAuthoritativeMealIngredients(input: {
  mealDate?: string;
  mealType: MealType;
  dishNames?: string[];
  now?: Date;
}): Promise<AuthoritativeMealCalculationResult> {
  const now = input.now ?? new Date();
  const mealDate = input.mealDate ?? toIstDateString(now);

  const [countSummary, resolvedRange] = await Promise.all([
    getMealCountsAndEnsureSnapshot(mealDate, input.mealType, now),
    getResolvedMenuForRange(mealDate, 1),
  ]);

  const resolvedMeal = resolvedRange.days[0]?.meals.find((m) => m.mealType === input.mealType);
  const isMealClosed = resolvedMeal?.isMealClosed ?? false;
  const closedReason = resolvedMeal?.closedReason ?? null;
  const mealCountUsed = isMealClosed ? 0 : countSummary.prepCount;

  const requestedDishes =
    input.dishNames && input.dishNames.length > 0
      ? input.dishNames.map((d) => normalizeRecipeKey(d))
      : (resolvedMeal?.dishes ?? []).map((d) => normalizeRecipeKey(d));

  const uniqueDishes: Array<{ display: string; normalized: string; lookupKeys: string[] }> = [];
  const seenDishKeys = new Set<string>();
  const allLookupKeys = new Set<string>();
  for (const item of requestedDishes) {
    if (!item.normalized || seenDishKeys.has(item.normalized)) continue;
    seenDishKeys.add(item.normalized);
    const spaceVariant = item.normalized.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
    const keys = spaceVariant !== item.normalized ? [item.normalized, spaceVariant] : [item.normalized];
    keys.forEach((k) => allLookupKeys.add(k));
    uniqueDishes.push({ display: item.display, normalized: item.normalized, lookupKeys: keys });
  }

  const dbRecipes =
    allLookupKeys.size > 0
      ? await prisma.recipe.findMany({
          where: {
            normalizedDishName: { in: Array.from(allLookupKeys) },
          },
          include: {
            ingredients: { orderBy: { sortOrder: "asc" } },
          },
        })
      : [];

  const recipeByNormalized = new Map(dbRecipes.map((r) => [r.normalizedDishName, r]));

  const calculations: RecipeCalculationResult[] = [];
  const unapprovedRecipes: UnapprovedRecipeReport[] = [];
  const missingRecipes: Array<{ displayName: string; normalizedDishName: string }> = [];

  for (const dish of uniqueDishes) {
    const rec = dish.lookupKeys
      .map((k) => recipeByNormalized.get(k))
      .find((matched): matched is NonNullable<typeof matched> => Boolean(matched));
    if (!rec) {
      missingRecipes.push({
        displayName: dish.display,
        normalizedDishName: dish.normalized,
      });
      continue;
    }

    if (rec.status !== RecipeStatus.APPROVED) {
      unapprovedRecipes.push({
        recipeId: rec.id,
        recipeName: rec.displayName,
        normalizedDishName: rec.normalizedDishName,
        status: rec.status,
        version: rec.version,
        reason: `Recipe has status ${rec.status} and requires admin approval before kitchen calculation.`,
      });
      continue;
    }

    calculations.push(calculateRecipeIngredients(rec, mealCountUsed, { now }));
  }

  return {
    mealDate,
    mealType: input.mealType,
    isMealClosed,
    closedReason,
    menuSource: resolvedMeal?.source ?? "UNPUBLISHED",
    mealCountUsed,
    authoritativeCounts: countSummary,
    calculations,
    unapprovedRecipes,
    missingRecipes,
    aggregatedIngredients: aggregateCalculatedLines(calculations),
    calculatedAt: now.toISOString(),
  };
}
