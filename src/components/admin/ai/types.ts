import { MealType, RecipeStatus } from "@prisma/client";

export interface CalculatedIngredientLineDto {
  name: string;
  normalizedName: string;
  quantityPerServing: number;
  perServingUnit: string;
  rawTotalQuantity: number;
  totalQuantity: number;
  unit: string;
  displayTotal: string;
}

export interface RecipeCalculationDto {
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
  ingredients: CalculatedIngredientLineDto[];
}

export interface ResolvedMealDto {
  mealDate: string;
  mealType: MealType;
  source: string;
  dishes: string[];
  isPublished: boolean;
  isMealClosed: boolean;
  closedReason: string | null;
}

export interface AuthoritativeCalculationResponseDto {
  mealDate: string;
  mealType: MealType;
  isMealClosed: boolean;
  closedReason: string | null;
  menuSource: string;
  mealCountUsed: number;
  authoritativeCounts: {
    eligibleCount: number;
    cancelledCount: number;
    prebookedGuests: number;
    walkInBuffer: number;
    prepCount: number;
    effectiveServeCount: number;
    isLocked: boolean;
  };
  calculations: RecipeCalculationDto[];
  unapprovedRecipes: Array<{
    recipeId: string;
    recipeName: string;
    normalizedDishName: string;
    status: Exclude<RecipeStatus, "APPROVED">;
    version: number;
    reason: string;
  }>;
  missingRecipes: Array<{
    displayName: string;
    normalizedDishName: string;
  }>;
  calculatedAt: string;
}
