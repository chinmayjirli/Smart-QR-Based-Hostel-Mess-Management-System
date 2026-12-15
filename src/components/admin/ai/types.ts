import { MealType, RecommendationStatus, RecipeStatus } from "@prisma/client";

export interface ProviderStatusDto {
  gemini: {
    role: "PRIMARY";
    enabled: boolean;
    configured: boolean;
    model: string;
  };
  nvidia: {
    role: "SECONDARY_OPTIONAL";
    enabled: boolean;
    configured: boolean;
    model: string | null;
  };
}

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

export interface AiRecommendationDto {
  id: string;
  mealDate: string;
  mealType: MealType;
  menuSource: string;
  currentDishes: string[];
  targetDishToReplace: string | null;
  proposedDishes: string[];
  suggestedDish: string;
  alternativeDishes: string[];
  repetitiveDishes: string[];
  varietySuggestions: string[];
  reasoning: string;
  dataConsideredJson: string[];
  missingDataNotes: string | null;
  insufficientContext: boolean;
  recipeId: string | null;
  recipeVersion: number | null;
  recipeAvailability: string;
  mealCountUsed: number;
  mealCountLocked: boolean;
  isMealClosedSnapshot: boolean;
  ingredientSummaryJson: RecipeCalculationDto | null;
  provider: string;
  model: string;
  status: RecommendationStatus;
  generatedById: string;
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  appliedById: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isCurrentlyStale?: boolean;
  staleReason?: string | null;
}

export interface RecommendationCountsDto {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  applied: number;
  stale: number;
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
  aggregatedIngredients: Array<{
    name: string;
    normalizedName: string;
    totalQuantity: number;
    unit: string;
    displayTotal: string;
    sourceDishes: string[];
  }>;
  calculatedAt: string;
}
