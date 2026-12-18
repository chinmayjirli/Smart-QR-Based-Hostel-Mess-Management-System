import { BadRequestError } from "@/lib/errors";
import { RECIPE_ALLOWED_UNITS, type RecipeUnit } from "@/lib/recipes/validation";

export interface PlannerQuantityConversionInput {
  rawQuantity: number;
  sourceUnit: RecipeUnit;
  /**
   * Optional ingredient-specific density (kg per litre) from database records.
   * Volumes (ml, l) are only converted to kg when a valid positive finite density is supplied.
   */
  densityKgPerLiter?: number | null;
  /**
   * Optional database-sourced mass per piece/spoon (kg per unit) for pcs/tsp/tbsp.
   * Count and spoon units are never converted to kg unless explicit database conversion data exists.
   */
  kgPerUnit?: number | null;
}

export interface PlannerConvertedQuantity {
  quantity: number;
  unit: RecipeUnit;
  formattedQuantity: string;
  displayText: string;
  convertedToKg: boolean;
}

/**
 * Rounds a non-negative finite value UP (ceiling) at the chosen decimal precision
 * so preparation reports never under-allocate ingredients due to downward rounding.
 */
function ceilToDecimals(value: number, decimals: number): number {
  const clean = Number(value.toFixed(6));
  if (clean === 0) return 0;
  const factor = 10 ** decimals;
  // Subtract a tiny epsilon before Math.ceil to prevent IEEE-754 float noise
  // (e.g. 1.14 * 100 === 114.00000000000001) from jumping an extra step.
  return Number((Math.ceil(clean * factor - 1e-9) / factor).toFixed(decimals));
}

function formatKgNumber(exactKg: number): { quantity: number; formattedQuantity: string } {
  const clean = Number(exactKg.toFixed(6));
  if (clean === 0) {
    return { quantity: 0, formattedQuantity: "0.00" };
  }

  // Standard kitchen display: 2 decimal places rounded UP to prevent shortages.
  if (clean >= 0.01) {
    const rounded = ceilToDecimals(clean, 2);
    return { quantity: rounded, formattedQuantity: rounded.toFixed(2) };
  }

  // Sub-10g quantities (< 0.01 kg): retain 3 or 4 decimal places rounded UP
  // so small spices never round down to 0.00 kg or inflate disproportionately.
  const decimals = clean >= 0.001 ? 3 : 4;
  const rounded = ceilToDecimals(clean, decimals);
  return { quantity: rounded, formattedQuantity: rounded.toFixed(decimals) };
}

function formatPreservedUnitNumber(
  rawValue: number
): { quantity: number; formattedQuantity: string } {
  const clean = Number(rawValue.toFixed(6));
  if (clean === 0) {
    return { quantity: 0, formattedQuantity: "0" };
  }

  const rounded =
    clean >= 0.01
      ? ceilToDecimals(clean, 2)
      : ceilToDecimals(clean, clean >= 0.001 ? 3 : 4);

  return {
    quantity: rounded,
    formattedQuantity: String(rounded),
  };
}

function assertOptionalPositiveFactor(
  factor: number | null | undefined,
  label: string
): number | null {
  if (factor === null || factor === undefined) return null;
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor <= 0) {
    throw new BadRequestError(
      `${label} conversion factor must be a positive finite number.`,
      "INVALID_CONVERSION_FACTOR"
    );
  }
  return factor;
}

/**
 * Formats scaled ingredient quantities for the Meal Preparation Planner:
 * - Solid mass quantities (`g`, `kg`) always display in `kg` (`1000 g = 1 kg`).
 * - Volume quantities (`ml`, `l`) convert to `kg` only when a database-backed
 *   `densityKgPerLiter` is provided; otherwise their original unit is preserved.
 * - Count/spoon quantities (`pcs`, `tsp`, `tbsp`) convert to `kg` only when an
 *   explicit `kgPerUnit` conversion factor exists; otherwise their original unit is preserved.
 * - Rounds upward so conversions never introduce meaningful ingredient shortages.
 */
export function formatPlannerIngredientQuantity(
  input: PlannerQuantityConversionInput
): PlannerConvertedQuantity {
  const { rawQuantity, sourceUnit } = input;

  if (typeof rawQuantity !== "number" || !Number.isFinite(rawQuantity) || rawQuantity < 0) {
    throw new BadRequestError(
      "Ingredient quantity must be a non-negative finite number.",
      "INVALID_QUANTITY"
    );
  }

  if (!RECIPE_ALLOWED_UNITS.includes(sourceUnit)) {
    throw new BadRequestError(`Unsupported ingredient unit "${String(sourceUnit)}".`, "UNSUPPORTED_UNIT");
  }

  const densityKgPerLiter = assertOptionalPositiveFactor(
    input.densityKgPerLiter,
    "Ingredient density"
  );
  const kgPerUnit = assertOptionalPositiveFactor(input.kgPerUnit, "Ingredient unit weight");

  if (sourceUnit === "g" || sourceUnit === "kg") {
    const exactKg = sourceUnit === "g" ? rawQuantity / 1000 : rawQuantity;
    const { quantity, formattedQuantity } = formatKgNumber(exactKg);
    return {
      quantity,
      unit: "kg",
      formattedQuantity,
      displayText: `${formattedQuantity} kg`,
      convertedToKg: sourceUnit === "g",
    };
  }

  if ((sourceUnit === "l" || sourceUnit === "ml") && densityKgPerLiter !== null) {
    const liters = sourceUnit === "ml" ? rawQuantity / 1000 : rawQuantity;
    const exactKg = liters * densityKgPerLiter;
    const { quantity, formattedQuantity } = formatKgNumber(exactKg);
    return {
      quantity,
      unit: "kg",
      formattedQuantity,
      displayText: `${formattedQuantity} kg`,
      convertedToKg: true,
    };
  }

  if ((sourceUnit === "pcs" || sourceUnit === "tsp" || sourceUnit === "tbsp") && kgPerUnit !== null) {
    const exactKg = rawQuantity * kgPerUnit;
    const { quantity, formattedQuantity } = formatKgNumber(exactKg);
    return {
      quantity,
      unit: "kg",
      formattedQuantity,
      displayText: `${formattedQuantity} kg`,
      convertedToKg: true,
    };
  }

  const { quantity, formattedQuantity } = formatPreservedUnitNumber(rawQuantity);
  return {
    quantity,
    unit: sourceUnit,
    formattedQuantity,
    displayText: `${formattedQuantity} ${sourceUnit}`,
    convertedToKg: false,
  };
}
