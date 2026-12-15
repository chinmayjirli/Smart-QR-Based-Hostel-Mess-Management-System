import { RecipeStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { getFinalizedMenuDishesForRecipeCoverage } from "@/lib/menu/finalized-menu";
import { SAMPLE_14_DAY_VEG_RECIPES } from "@/lib/recipes/sample-recipes";
import {
  canConvertRecipeUnit,
  convertRecipeQuantity,
  normalizeRecipeKey,
  recipeCreateInputSchema,
} from "@/lib/recipes/validation";

describe("Phase 2 recipe validation, units, and 14-day sample recipes", () => {
  it("covers all 63 dishes of the finalized 14-day menu as strict SAMPLE_UNVERIFIED vegetarian recipes", () => {
    const finalizedDishes = getFinalizedMenuDishesForRecipeCoverage();
    const sampleMap = new Map(
      SAMPLE_14_DAY_VEG_RECIPES.map((r) => [normalizeRecipeKey(r.displayName).normalized, r])
    );

    expect(SAMPLE_14_DAY_VEG_RECIPES.length).toBe(finalizedDishes.length);

    for (const dish of finalizedDishes) {
      const sample = sampleMap.get(dish.normalizedDishName);
      expect(sample, `Missing sample recipe for finalized dish "${dish.displayName}"`).toBeDefined();
      expect(sample!.isVegetarian).toBe(true);
      expect(sample!.status).toBe(RecipeStatus.SAMPLE_UNVERIFIED);

      const validation = recipeCreateInputSchema.safeParse({
        displayName: sample!.displayName,
        mealCategory: sample!.mealCategory,
        isVegetarian: sample!.isVegetarian,
        description: sample!.description,
        prepNotes: sample!.prepNotes,
        ingredients: [...sample!.ingredients],
      });
      expect(
        validation.success,
        `Sample recipe "${sample!.displayName}" failed schema validation`
      ).toBe(true);
    }
  });

  it("rejects non-vegetarian dishes or ingredients while allowing vegetarian terms like Eggplant", () => {
    expect(
      recipeCreateInputSchema.safeParse({
        displayName: "Eggplant Bharta",
        mealCategory: "DINNER",
        isVegetarian: true,
        ingredients: [{ name: "Brinjal (Eggplant)", quantityPerServing: 80, unit: "g" }],
      }).success
    ).toBe(true);

    for (const badDish of ["Egg Curry", "Chicken Biryani", "Fish Fry", "Mutton Kurma"]) {
      const res = recipeCreateInputSchema.safeParse({
        displayName: badDish,
        mealCategory: "DINNER",
        isVegetarian: true,
        ingredients: [{ name: "Onion", quantityPerServing: 20, unit: "g" }],
      });
      expect(res.success).toBe(false);
    }

    expect(
      recipeCreateInputSchema.safeParse({
        displayName: "Veg Pulao",
        mealCategory: "DINNER",
        isVegetarian: false,
        ingredients: [{ name: "Rice", quantityPerServing: 90, unit: "g" }],
      }).success
    ).toBe(false);
  });

  it("rejects non-finite, zero, negative, oversized quantities and duplicate ingredients", () => {
    for (const badQty of [0, -10, Number.NaN, Number.POSITIVE_INFINITY, 2001]) {
      const res = recipeCreateInputSchema.safeParse({
        displayName: "Dal Fry",
        mealCategory: "DINNER",
        isVegetarian: true,
        ingredients: [{ name: "Toor Dal", quantityPerServing: badQty, unit: "g" }],
      });
      expect(res.success).toBe(false);
    }

    const dup = recipeCreateInputSchema.safeParse({
      displayName: "Dal Fry",
      mealCategory: "DINNER",
      isVegetarian: true,
      ingredients: [
        { name: "Toor Dal", quantityPerServing: 30, unit: "g" },
        { name: " toor   dal ", quantityPerServing: 10, unit: "g" },
      ],
    });
    expect(dup.success).toBe(false);
  });

  it("permits only explicit unambiguous unit conversions and blocks ambiguous unit guesses", () => {
    expect(canConvertRecipeUnit("g", "kg")).toBe(true);
    expect(canConvertRecipeUnit("ml", "l")).toBe(true);
    expect(convertRecipeQuantity(1250, "g", "kg")).toBe(1.25);
    expect(convertRecipeQuantity(2.5, "kg", "g")).toBe(2500);
    expect(convertRecipeQuantity(500, "ml", "l")).toBe(0.5);
    expect(convertRecipeQuantity(3, "pcs", "pcs")).toBe(3);

    expect(canConvertRecipeUnit("tsp", "g")).toBe(false);
    expect(canConvertRecipeUnit("pcs", "kg")).toBe(false);
    expect(canConvertRecipeUnit("tsp", "tbsp")).toBe(false);

    expect(() => convertRecipeQuantity(2, "tsp", "g")).toThrow(/explicit g<->kg and ml<->l/i);
    expect(() => convertRecipeQuantity(4, "pcs", "kg")).toThrow(/explicit g<->kg and ml<->l/i);
    expect(() => convertRecipeQuantity(2, "tsp", "tbsp")).toThrow(/explicit g<->kg and ml<->l/i);
  });
});
