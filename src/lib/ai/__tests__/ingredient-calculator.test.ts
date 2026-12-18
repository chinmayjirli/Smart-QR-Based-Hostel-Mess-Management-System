import { MealType, RecipeStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestError, NotFoundError } from "@/lib/errors";

const { mockCounts, mockMenu, mockRecipes } = vi.hoisted(() => ({
  mockCounts: vi.fn(),
  mockMenu: vi.fn(),
  mockRecipes: vi.fn(),
}));

vi.mock("@/services/counts.service", () => ({
  getMealCountsAndEnsureSnapshot: (...args: unknown[]) => mockCounts(...args),
}));

vi.mock("@/services/menu.service", () => ({
  getResolvedMenuForRange: (...args: unknown[]) => mockMenu(...args),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    recipe: {
      findMany: (...args: unknown[]) => mockRecipes(...args),
    },
  },
}));

import {
  type CalculableRecipe,
  calculateAuthoritativeMealIngredients,
  calculateRecipeIngredients,
} from "../ingredient-calculator";

function makeApprovedRecipe(overrides?: Partial<CalculableRecipe>): CalculableRecipe {
  return {
    id: "rec_approved_1",
    normalizedDishName: "rice",
    displayName: "Rice",
    mealCategory: MealType.LUNCH,
    isVegetarian: true,
    status: RecipeStatus.APPROVED,
    version: 3,
    ingredients: [
      { name: "Sona Masoori Rice", normalizedName: "sona masoori rice", quantityPerServing: 120, unit: "g" },
    ],
    ...overrides,
  };
}

describe("ingredient-calculator (Phase 3 deterministic engine)", () => {
  beforeEach(() => {
    mockCounts.mockReset();
    mockMenu.mockReset();
    mockRecipes.mockReset();
  });

  it("calculates exact quantities (100 x 120g = 12kg, ml->l) with zero cooking buffer and records version metadata", () => {
    const recipe = makeApprovedRecipe({
      displayName: "Lemon Rice",
      normalizedDishName: "lemon rice",
      ingredients: [
        { name: "Sona Masoori Rice", quantityPerServing: 120, unit: "g" },
        { name: "Lemon Juice", quantityPerServing: 15, unit: "ml" },
        { name: "Butter Portion", quantityPerServing: 0.005, unit: "kg" },
        { name: "Curd Splash", quantityPerServing: 0.005, unit: "l" },
      ],
    });

    const result = calculateRecipeIngredients(recipe, 100);

    expect(result.recipeId).toBe("rec_approved_1");
    expect(result.recipeVersion).toBe(3);
    expect(result.mealCountUsed).toBe(100);
    expect(result.bufferApplied).toBe(false);

    expect(result.ingredients[0]).toMatchObject({
      name: "Sona Masoori Rice",
      rawTotalQuantity: 12000,
      totalQuantity: 12,
      unit: "kg",
      displayTotal: "12 kg",
    });
    expect(result.ingredients[1]).toMatchObject({
      name: "Lemon Juice",
      rawTotalQuantity: 1500,
      totalQuantity: 1.5,
      unit: "l",
      displayTotal: "1.5 l",
    });
    // Exact sub-1 kg/l conversions
    expect(result.ingredients[2]).toMatchObject({
      totalQuantity: 500,
      unit: "g",
      displayTotal: "500 g",
    });
    expect(result.ingredients[3]).toMatchObject({
      totalQuantity: 500,
      unit: "ml",
      displayTotal: "500 ml",
    });
  });

  it("handles zero meal counts cleanly without throwing or adding any buffer", () => {
    const recipe = makeApprovedRecipe({
      ingredients: [
        { name: "Rice", quantityPerServing: 120, unit: "g" },
        { name: "Papad", quantityPerServing: 1, unit: "pcs" },
      ],
    });

    const result = calculateRecipeIngredients(recipe, 0);
    expect(result.mealCountUsed).toBe(0);
    expect(result.bufferApplied).toBe(false);
    expect(result.ingredients[0]).toMatchObject({
      rawTotalQuantity: 0,
      totalQuantity: 0,
      unit: "g",
      displayTotal: "0 g",
    });
    expect(result.ingredients[1]).toMatchObject({
      rawTotalQuantity: 0,
      totalQuantity: 0,
      unit: "pcs",
      displayTotal: "0 pcs",
    });
  });

  it("preserves pcs, tsp, and tbsp strictly without ambiguous unit conversions", () => {
    const recipe = makeApprovedRecipe({
      displayName: "Special Side",
      normalizedDishName: "special side",
      ingredients: [
        { name: "Urad Papad", quantityPerServing: 2, unit: "pcs" },
        { name: "Mustard Seeds", quantityPerServing: 1.5, unit: "tsp" },
        { name: "Ghee", quantityPerServing: 1, unit: "tbsp" },
      ],
    });

    const result = calculateRecipeIngredients(recipe, 1000);
    expect(result.ingredients[0]).toMatchObject({ totalQuantity: 2000, unit: "pcs", displayTotal: "2000 pcs" });
    expect(result.ingredients[1]).toMatchObject({ totalQuantity: 1500, unit: "tsp", displayTotal: "1500 tsp" });
    expect(result.ingredients[2]).toMatchObject({ totalQuantity: 1000, unit: "tbsp", displayTotal: "1000 tbsp" });
  });

  it("rejects missing, SAMPLE_UNVERIFIED, DRAFT, ARCHIVED recipes and invalid quantities (negative, NaN, Infinity)", () => {
    expect(() => calculateRecipeIngredients(null, 50)).toThrow(NotFoundError);

    for (const status of [
      RecipeStatus.SAMPLE_UNVERIFIED,
      RecipeStatus.DRAFT,
      RecipeStatus.ARCHIVED,
    ]) {
      expect(() =>
        calculateRecipeIngredients(makeApprovedRecipe({ status }), 50)
      ).toThrow(/Only APPROVED recipes/i);
    }

    const approved = makeApprovedRecipe();
    expect(() => calculateRecipeIngredients(approved, -1)).toThrow(BadRequestError);
    expect(() => calculateRecipeIngredients(approved, Number.NaN)).toThrow(BadRequestError);
    expect(() => calculateRecipeIngredients(approved, Number.POSITIVE_INFINITY)).toThrow(BadRequestError);

    for (const badQty of [-5, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        calculateRecipeIngredients(
          makeApprovedRecipe({
            ingredients: [{ name: "Rice", quantityPerServing: badQty, unit: "g" }],
          }),
          25
        )
      ).toThrow(BadRequestError);
    }
  });

  it("uses authoritative counts, separates approved vs unapproved/missing dishes, and zeroes closed meals", async () => {
    mockCounts.mockResolvedValue({
      mealDate: "2026-12-15",
      mealType: MealType.LUNCH,
      cutoffUtc: "2026-12-15T03:00:00.000Z",
      isLocked: true,
      lockedAt: "2026-12-15T03:00:00.000Z",
      eligibleCount: 50,
      cancelledCount: 5,
      prebookedGuests: 2,
      walkInBuffer: 1,
      prepCount: 48,
      lateAdditions: 0,
      lateCancellations: 0,
      walkInActual: 0,
      effectiveServeCount: 47,
    });
    mockMenu.mockResolvedValue({
      days: [
        {
          mealDate: "2026-12-15",
          meals: [
            {
              mealType: MealType.LUNCH,
              source: "CYCLE",
              dishes: ["Rice", "Chapati", "Sambar"],
              isMealClosed: false,
              closedReason: null,
            },
          ],
        },
      ],
    });
    mockRecipes.mockResolvedValue([
      makeApprovedRecipe({ id: "rec_rice", version: 2 }),
      makeApprovedRecipe({
        id: "rec_chapati",
        normalizedDishName: "chapati",
        displayName: "Chapati",
        status: RecipeStatus.SAMPLE_UNVERIFIED,
        version: 1,
      }),
    ]);

    const openResult = await calculateAuthoritativeMealIngredients({
      mealDate: "2026-12-15",
      mealType: MealType.LUNCH,
    });

    expect(openResult.isMealClosed).toBe(false);
    expect(openResult.mealCountUsed).toBe(48);
    expect(openResult.calculations).toHaveLength(1);
    expect(openResult.calculations[0]?.recipeName).toBe("Rice");
    expect(openResult.calculations[0]?.recipeVersion).toBe(2);
    expect(openResult.calculations[0]?.ingredients[0]?.displayTotal).toBe("5.76 kg");
    expect(openResult.unapprovedRecipes).toHaveLength(1);
    expect(openResult.unapprovedRecipes[0]?.status).toBe(RecipeStatus.SAMPLE_UNVERIFIED);
    expect(openResult.missingRecipes).toEqual([
      { displayName: "Sambar", normalizedDishName: "sambar" },
    ]);

    // Closed meal MUST result in 0 preparation demand despite 48 historical prep bookings
    mockMenu.mockResolvedValue({
      days: [
        {
          mealDate: "2026-12-15",
          meals: [
            {
              mealType: MealType.LUNCH,
              source: "DAILY",
              dishes: ["Rice"],
              isMealClosed: true,
              closedReason: "Annual Hostel Maintenance",
            },
          ],
        },
      ],
    });
    mockRecipes.mockResolvedValue([makeApprovedRecipe({ id: "rec_rice", version: 2 })]);

    const closedResult = await calculateAuthoritativeMealIngredients({
      mealDate: "2026-12-15",
      mealType: MealType.LUNCH,
    });

    expect(closedResult.isMealClosed).toBe(true);
    expect(closedResult.closedReason).toBe("Annual Hostel Maintenance");
    expect(closedResult.mealCountUsed).toBe(0);
    expect(closedResult.calculations[0]?.ingredients[0]?.displayTotal).toBe("0 g");
  });

  it("associates menu dish formatting variants (e.g. 'Potato-Fry' / ' Potato  Fry ') cleanly with approved Potato Fry recipe", async () => {
    mockCounts.mockResolvedValue({
      mealDate: "2026-12-18",
      mealType: MealType.LUNCH,
      cutoffUtc: "2026-12-18T03:00:00.000Z",
      isLocked: true,
      lockedAt: "2026-12-18T03:00:00.000Z",
      eligibleCount: 30,
      cancelledCount: 0,
      prebookedGuests: 0,
      walkInBuffer: 2,
      prepCount: 32,
      lateAdditions: 0,
      lateCancellations: 0,
      walkInActual: 0,
      effectiveServeCount: 30,
    });
    mockMenu.mockResolvedValue({
      days: [
        {
          mealDate: "2026-12-18",
          meals: [
            {
              mealType: MealType.LUNCH,
              source: "DAILY",
              dishes: ["Potato-Fry", "Unknown Mystery Side"],
              isMealClosed: false,
              closedReason: null,
            },
          ],
        },
      ],
    });
    mockRecipes.mockResolvedValue([
      makeApprovedRecipe({
        id: "rec_potato_fry",
        normalizedDishName: "potato fry",
        displayName: "Potato Fry",
        ingredients: [
          { name: "Potato", quantityPerServing: 75, unit: "g" },
          { name: "Cooking Oil", quantityPerServing: 7, unit: "ml" },
          { name: "Chilli, Turmeric & Mustard Seeds", quantityPerServing: 3, unit: "g" },
        ],
      }),
    ]);

    const res = await calculateAuthoritativeMealIngredients({
      mealDate: "2026-12-18",
      mealType: MealType.LUNCH,
      dishNames: ["Potato-Fry", "Unknown Mystery Side"],
    });

    expect(res.authoritativeCounts.eligibleCount).toBe(30);
    expect(res.authoritativeCounts.walkInBuffer).toBe(2);
    expect(res.mealCountUsed).toBe(32);
    expect(res.calculations).toHaveLength(1);
    expect(res.calculations[0]?.recipeName).toBe("Potato Fry");
    expect(res.calculations[0]?.ingredients[0]?.rawTotalQuantity).toBe(2400);
    expect(res.calculations[0]?.ingredients[1]?.rawTotalQuantity).toBe(224);
    expect(res.calculations[0]?.ingredients[2]?.rawTotalQuantity).toBe(96);
    expect(res.missingRecipes).toEqual([
      { displayName: "Unknown Mystery Side", normalizedDishName: "unknown mystery side" },
    ]);
  });
});
