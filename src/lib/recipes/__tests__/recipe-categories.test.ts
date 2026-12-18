import { describe, expect, it } from "vitest";
import { categorizeIngredientForDisplay } from "@/lib/recipes/categories";

describe("categorizeIngredientForDisplay", () => {
  it("categorizes real MessMate ingredients into Vegetables, Pulses & Grains, Spices & Seasonings, and Other Ingredients", () => {
    expect(categorizeIngredientForDisplay("Potato")).toBe("Vegetables");
    expect(categorizeIngredientForDisplay("French Beans")).toBe("Vegetables");
    expect(categorizeIngredientForDisplay("Spinach (Palak)")).toBe("Vegetables");

    expect(categorizeIngredientForDisplay("Sona Masoori Rice")).toBe("Pulses & Grains");
    expect(categorizeIngredientForDisplay("Toor Dal")).toBe("Pulses & Grains");
    expect(categorizeIngredientForDisplay("Whole Wheat Flour (Atta)")).toBe("Pulses & Grains");

    expect(categorizeIngredientForDisplay("Mustard & Urad Dal Tempering")).toBe(
      "Spices & Seasonings"
    );
    expect(categorizeIngredientForDisplay("Sambar Powder & Tamarind")).toBe(
      "Spices & Seasonings"
    );
    expect(categorizeIngredientForDisplay("Turmeric & Salt")).toBe("Spices & Seasonings");

    expect(categorizeIngredientForDisplay("Cooking Oil")).toBe("Other Ingredients");
    expect(categorizeIngredientForDisplay("Fresh Paneer")).toBe("Other Ingredients");
    expect(categorizeIngredientForDisplay("Fresh Set Curd")).toBe("Other Ingredients");
  });
});
