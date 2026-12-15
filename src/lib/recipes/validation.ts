import { MealType } from "@prisma/client";
import { z } from "zod";
import { BadRequestError } from "@/lib/errors";

export const RECIPE_ALLOWED_UNITS = ["g", "kg", "ml", "l", "pcs", "tsp", "tbsp"] as const;
export type RecipeUnit = (typeof RECIPE_ALLOWED_UNITS)[number];

const NON_VEG_PATTERN =
  /\b(?:egg|eggs|omelette|chicken|mutton|lamb|goat|fish|prawn|prawns|shrimp|crab|beef|pork|bacon|ham|meat|seafood|keema)\b/i;

export function normalizeRecipeKey(raw: string): { display: string; normalized: string } {
  const display = raw.trim().replace(/\s+/g, " ");
  return {
    display,
    normalized: display.toLowerCase(),
  };
}

export function assertVegetarianText(value: string, fieldLabel: string): void {
  if (NON_VEG_PATTERN.test(value)) {
    throw new BadRequestError(
      `${fieldLabel} contains non-vegetarian terms. MessMate recipes must be strictly Indian vegetarian.`,
      "NON_VEGETARIAN_NOT_ALLOWED"
    );
  }
}

export function isValidFinitePositiveQuantity(qty: unknown, max = 2000): qty is number {
  return typeof qty === "number" && Number.isFinite(qty) && qty > 0 && qty <= max;
}

const CONVERSION_TABLE: Partial<Record<RecipeUnit, Partial<Record<RecipeUnit, number>>>> = {
  g: { g: 1, kg: 0.001 },
  kg: { kg: 1, g: 1000 },
  ml: { ml: 1, l: 0.001 },
  l: { l: 1, ml: 1000 },
  pcs: { pcs: 1 },
  tsp: { tsp: 1 },
  tbsp: { tbsp: 1 },
};

export function canConvertRecipeUnit(fromUnit: RecipeUnit, toUnit: RecipeUnit): boolean {
  return Boolean(CONVERSION_TABLE[fromUnit]?.[toUnit]);
}

/**
 * Converts between explicitly supported unambiguous unit pairs only:
 *   g <-> kg and ml <-> l (plus identical units).
 * Never assumes approximate conversions for pcs, tsp, or tbsp.
 */
export function convertRecipeQuantity(
  quantity: number,
  fromUnit: RecipeUnit,
  toUnit: RecipeUnit
): number {
  if (!isValidFinitePositiveQuantity(quantity, 10_000_000)) {
    throw new BadRequestError("Quantity must be a positive finite number.", "INVALID_QUANTITY");
  }
  const factor = CONVERSION_TABLE[fromUnit]?.[toUnit];
  if (!factor) {
    throw new BadRequestError(
      `Cannot convert between "${fromUnit}" and "${toUnit}". Only explicit g<->kg and ml<->l conversions are supported.`,
      "UNSUPPORTED_UNIT_CONVERSION"
    );
  }
  return Number((quantity * factor).toFixed(4));
}

export const recipeIngredientInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Ingredient name is required.")
    .max(80, "Ingredient name must be 80 characters or fewer.")
    .superRefine((val, ctx) => {
      if (NON_VEG_PATTERN.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Ingredient "${val}" is non-vegetarian and is not allowed.`,
        });
      }
    }),
  quantityPerServing: z
    .number({ invalid_type_error: "Quantity per serving must be a valid number." })
    .finite("Quantity per serving must be a finite number.")
    .positive("Quantity per serving must be greater than zero.")
    .max(2000, "Quantity per serving must not exceed 2000."),
  unit: z.enum(RECIPE_ALLOWED_UNITS),
});

export type RecipeIngredientInput = z.infer<typeof recipeIngredientInputSchema>;

export const recipeCreateInputSchema = z
  .object({
    displayName: z.string().trim().min(2, "Recipe name must be at least 2 characters.").max(100),
    mealCategory: z.nativeEnum(MealType),
    isVegetarian: z.literal(true, {
      errorMap: () => ({ message: "Only vegetarian recipes are permitted in MessMate." }),
    }),
    description: z.string().trim().max(400).optional().nullable(),
    prepNotes: z.string().trim().max(600).optional().nullable(),
    ingredients: z
      .array(recipeIngredientInputSchema)
      .min(1, "At least one structured ingredient is required.")
      .max(40, "Maximum 40 ingredients per recipe."),
  })
  .superRefine((data, ctx) => {
    for (const [label, text] of [
      ["Recipe name", data.displayName],
      ["Description", data.description ?? ""],
      ["Preparation notes", data.prepNotes ?? ""],
    ] as const) {
      if (text && NON_VEG_PATTERN.test(text)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} contains non-vegetarian terms.`,
        });
      }
    }

    const seen = new Set<string>();
    data.ingredients.forEach((item, index) => {
      const key = normalizeRecipeKey(item.name).normalized;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ingredients", index, "name"],
          message: `Duplicate ingredient "${item.name}" in the same recipe.`,
        });
      }
      seen.add(key);
    });
  });

export const recipeUpdateInputSchema = z
  .object({
    displayName: z.string().trim().min(2).max(100).optional(),
    mealCategory: z.nativeEnum(MealType).optional(),
    isVegetarian: z
      .literal(true, {
        errorMap: () => ({ message: "Only vegetarian recipes are permitted in MessMate." }),
      })
      .optional(),
    description: z.string().trim().max(400).optional().nullable(),
    prepNotes: z.string().trim().max(600).optional().nullable(),
    changeReason: z.string().trim().max(240).optional(),
    ingredients: z
      .array(recipeIngredientInputSchema)
      .min(1, "At least one structured ingredient is required.")
      .max(40)
      .optional(),
  })
  .superRefine((data, ctx) => {
    for (const [label, text] of [
      ["Recipe name", data.displayName ?? ""],
      ["Description", data.description ?? ""],
      ["Preparation notes", data.prepNotes ?? ""],
    ] as const) {
      if (text && NON_VEG_PATTERN.test(text)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${label} contains non-vegetarian terms.`,
        });
      }
    }

    if (data.ingredients) {
      const seen = new Set<string>();
      data.ingredients.forEach((item, index) => {
        const key = normalizeRecipeKey(item.name).normalized;
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["ingredients", index, "name"],
            message: `Duplicate ingredient "${item.name}" in the same recipe.`,
          });
        }
        seen.add(key);
      });
    }
  });

export const recipeApproveInputSchema = z.object({
  reviewNote: z.string().trim().max(240).optional(),
});
