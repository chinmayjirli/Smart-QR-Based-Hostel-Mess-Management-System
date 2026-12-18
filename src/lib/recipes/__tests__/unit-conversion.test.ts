import { describe, expect, it } from "vitest";
import { BadRequestError } from "@/lib/errors";
import { formatPlannerIngredientQuantity } from "../unit-conversion";

describe("Meal Preparation Planner kg unit conversion", () => {
  it("converts gram (g) quantities to kilograms (kg) with 2 decimal places", () => {
    expect(formatPlannerIngredientQuantity({ rawQuantity: 8500, sourceUnit: "g" })).toEqual({
      quantity: 8.5,
      unit: "kg",
      formattedQuantity: "8.50",
      displayText: "8.50 kg",
      convertedToKg: true,
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 4250, sourceUnit: "g" })).toMatchObject({
      quantity: 4.25,
      unit: "kg",
      displayText: "4.25 kg",
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 3750, sourceUnit: "g" })).toMatchObject({
      quantity: 3.75,
      unit: "kg",
      displayText: "3.75 kg",
    });

    // Sub-1 kg solid amounts must also be displayed in kg
    expect(formatPlannerIngredientQuantity({ rawQuantity: 500, sourceUnit: "g" })).toMatchObject({
      quantity: 0.5,
      unit: "kg",
      displayText: "0.50 kg",
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 240, sourceUnit: "g" })).toMatchObject({
      quantity: 0.24,
      unit: "kg",
      displayText: "0.24 kg",
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 0, sourceUnit: "g" })).toMatchObject({
      quantity: 0,
      unit: "kg",
      displayText: "0.00 kg",
    });
  });

  it("displays quantities already stored in kg directly without reverting sub-1 kg values to grams", () => {
    expect(formatPlannerIngredientQuantity({ rawQuantity: 0.5, sourceUnit: "kg" })).toEqual({
      quantity: 0.5,
      unit: "kg",
      formattedQuantity: "0.50",
      displayText: "0.50 kg",
      convertedToKg: false,
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 12, sourceUnit: "kg" })).toMatchObject({
      quantity: 12,
      unit: "kg",
      displayText: "12.00 kg",
    });
  });

  it("rounds upward safely so conversion never causes meaningful ingredient shortages or IEEE-754 drift", () => {
    // 1.234 kg must round up to 1.24 kg rather than down to 1.23 kg (which would create a 4g shortage)
    expect(formatPlannerIngredientQuantity({ rawQuantity: 1234, sourceUnit: "g" })).toMatchObject({
      quantity: 1.24,
      unit: "kg",
      displayText: "1.24 kg",
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 8501, sourceUnit: "g" })).toMatchObject({
      quantity: 8.51,
      unit: "kg",
      displayText: "8.51 kg",
    });

    // Exact IEEE-754 values like 1.14, 0.29, 0.57 must not spuriously round up
    expect(formatPlannerIngredientQuantity({ rawQuantity: 1140, sourceUnit: "g" }).displayText).toBe(
      "1.14 kg"
    );
    expect(formatPlannerIngredientQuantity({ rawQuantity: 290, sourceUnit: "g" }).displayText).toBe(
      "0.29 kg"
    );
    expect(formatPlannerIngredientQuantity({ rawQuantity: 570, sourceUnit: "g" }).displayText).toBe(
      "0.57 kg"
    );

    // Tiny spice weights (< 10 g) keep 3-4 decimals rounded up rather than becoming 0.00 kg
    expect(formatPlannerIngredientQuantity({ rawQuantity: 4, sourceUnit: "g" }).displayText).toBe(
      "0.004 kg"
    );
    expect(formatPlannerIngredientQuantity({ rawQuantity: 4.2, sourceUnit: "g" }).displayText).toBe(
      "0.005 kg"
    );
    expect(formatPlannerIngredientQuantity({ rawQuantity: 0.5, sourceUnit: "g" }).displayText).toBe(
      "0.0005 kg"
    );
  });

  it("preserves ml and l unless an explicit database density factor is provided", () => {
    expect(formatPlannerIngredientQuantity({ rawQuantity: 480, sourceUnit: "ml" })).toEqual({
      quantity: 480,
      unit: "ml",
      formattedQuantity: "480",
      displayText: "480 ml",
      convertedToKg: false,
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 2.5, sourceUnit: "l" })).toEqual({
      quantity: 2.5,
      unit: "l",
      formattedQuantity: "2.5",
      displayText: "2.5 l",
      convertedToKg: false,
    });

    // With explicit density (e.g., cooking oil 0.91 kg/L)
    expect(
      formatPlannerIngredientQuantity({
        rawQuantity: 1000,
        sourceUnit: "ml",
        densityKgPerLiter: 0.91,
      })
    ).toEqual({
      quantity: 0.91,
      unit: "kg",
      formattedQuantity: "0.91",
      displayText: "0.91 kg",
      convertedToKg: true,
    });

    expect(
      formatPlannerIngredientQuantity({
        rawQuantity: 2,
        sourceUnit: "l",
        densityKgPerLiter: 1.03,
      })
    ).toMatchObject({
      quantity: 2.06,
      unit: "kg",
      displayText: "2.06 kg",
      convertedToKg: true,
    });
  });

  it("preserves pcs, tsp, and tbsp without explicit unit weight data", () => {
    expect(formatPlannerIngredientQuantity({ rawQuantity: 200, sourceUnit: "pcs" })).toEqual({
      quantity: 200,
      unit: "pcs",
      formattedQuantity: "200",
      displayText: "200 pcs",
      convertedToKg: false,
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 12.5, sourceUnit: "tsp" })).toMatchObject({
      quantity: 12.5,
      unit: "tsp",
      displayText: "12.5 tsp",
      convertedToKg: false,
    });

    expect(formatPlannerIngredientQuantity({ rawQuantity: 8, sourceUnit: "tbsp" })).toMatchObject({
      quantity: 8,
      unit: "tbsp",
      displayText: "8 tbsp",
      convertedToKg: false,
    });

    // Optional explicit kgPerUnit factor converts cleanly
    expect(
      formatPlannerIngredientQuantity({
        rawQuantity: 100,
        sourceUnit: "pcs",
        kgPerUnit: 0.05,
      })
    ).toMatchObject({
      quantity: 5,
      unit: "kg",
      displayText: "5.00 kg",
      convertedToKg: true,
    });
  });

  it("rejects negative, non-finite, unsupported units, and invalid conversion factors", () => {
    expect(() =>
      formatPlannerIngredientQuantity({ rawQuantity: -5, sourceUnit: "g" })
    ).toThrow(BadRequestError);
    expect(() =>
      formatPlannerIngredientQuantity({ rawQuantity: Number.NaN, sourceUnit: "g" })
    ).toThrow(BadRequestError);
    expect(() =>
      formatPlannerIngredientQuantity({
        rawQuantity: 1000,
        sourceUnit: "ml",
        densityKgPerLiter: 0,
      })
    ).toThrow(BadRequestError);
    expect(() =>
      formatPlannerIngredientQuantity({
        rawQuantity: 10,
        sourceUnit: "pcs",
        kgPerUnit: -0.1,
      })
    ).toThrow(BadRequestError);
  });
});
