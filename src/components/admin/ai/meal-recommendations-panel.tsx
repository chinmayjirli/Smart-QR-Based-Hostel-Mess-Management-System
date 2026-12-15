"use client";

import React from "react";
import { MealType } from "@prisma/client";
import { ShieldCheck, Sparkles, Utensils } from "lucide-react";
import { motion } from "motion/react";
import { MM_EASE } from "@/components/motion/student-motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  AiRecommendationDto,
  AuthoritativeCalculationResponseDto,
  ResolvedMealDto,
} from "./types";

interface MealRecommendationsPanelProps {
  mealDate: string;
  mealType: MealType;
  targetDishToReplace: string;
  currentMeal: ResolvedMealDto | null;
  slotCalculation: AuthoritativeCalculationResponseDto | null;
  latestGenerated: AiRecommendationDto | null;
  generating: boolean;
  loadingContext: boolean;
  error: string | null;
  onMealDateChange: (val: string) => void;
  onMealTypeChange: (val: MealType) => void;
  onTargetDishChange: (val: string) => void;
  onGenerate: (e: React.FormEvent) => void;
  onInspectInReview: (rec: AiRecommendationDto) => void;
}

export function MealRecommendationsPanel({
  mealDate,
  mealType,
  targetDishToReplace,
  currentMeal,
  slotCalculation,
  latestGenerated,
  generating,
  loadingContext,
  error,
  onMealDateChange,
  onMealTypeChange,
  onTargetDishChange,
  onGenerate,
  onInspectInReview,
}: MealRecommendationsPanelProps) {
  const isChapatiProtected = (dish: string) =>
    mealType === MealType.LUNCH && dish.trim().toLowerCase() === "chapati";

  const mealCount = slotCalculation?.mealCountUsed ?? 0;

  return (
    <motion.section
      aria-label="Meal Recommendations"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MM_EASE }}
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8B89D]/60 pb-3">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#243447] flex items-center gap-2">
            <Utensils className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
            Generate Vegetarian Meal Recommendation
          </h2>
          <p className="text-xs text-[#243447]/75">
            Uses live resolved menu, 14-day cycle variety context, and authoritative backend meal
            counts. Suggestions enter Pending review without altering the menu.
          </p>
        </div>
        {slotCalculation && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-[#F3E8D5] px-3 py-1 font-semibold text-[#243447] tabular-nums">
              Authoritative Meal Count: {mealCount}
            </span>
            {slotCalculation.isMealClosed && (
              <Badge variant="destructive">Meal Closed (Prep Count = 0)</Badge>
            )}
          </div>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}

      <form onSubmit={onGenerate} className="grid gap-3 md:grid-cols-4 items-end">
        <div>
          <Label htmlFor="ai-rec-date" className="text-xs font-semibold text-[#243447]">
            Meal Date (IST)
          </Label>
          <Input
            id="ai-rec-date"
            type="date"
            value={mealDate}
            onChange={(e) => onMealDateChange(e.target.value)}
            className="mt-1 border-[#E8B89D] bg-white font-mono text-xs"
            required
          />
        </div>

        <div>
          <Label htmlFor="ai-rec-meal" className="text-xs font-semibold text-[#243447]">
            Meal Category
          </Label>
          <select
            id="ai-rec-meal"
            value={mealType}
            onChange={(e) => onMealTypeChange(e.target.value as MealType)}
            className="mt-1 flex h-10 w-full rounded-md border border-[#E8B89D] bg-white px-3 text-sm text-[#243447]"
          >
            <option value={MealType.BREAKFAST}>Breakfast</option>
            <option value={MealType.LUNCH}>Lunch</option>
            <option value={MealType.DINNER}>Dinner</option>
          </select>
        </div>

        <div>
          <Label htmlFor="ai-rec-replace" className="text-xs font-semibold text-[#243447]">
            Optional Dish to Replace
          </Label>
          <select
            id="ai-rec-replace"
            value={targetDishToReplace}
            onChange={(e) => onTargetDishChange(e.target.value)}
            className="mt-1 flex h-10 w-full rounded-md border border-[#E8B89D] bg-white px-3 text-sm text-[#243447]"
          >
            <option value="">Suggest complementary addition / swap</option>
            {(currentMeal?.dishes ?? []).map((dish) => {
              const protectedChapati = isChapatiProtected(dish);
              return (
                <option key={dish} value={dish} disabled={protectedChapati}>
                  {dish}
                  {protectedChapati ? " (Protected in Lunch)" : ""}
                </option>
              );
            })}
          </select>
        </div>

        <Button
          type="submit"
          disabled={generating || loadingContext}
          className="bg-[#A61E36] text-white hover:bg-[#8E182D]"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {generating ? "Generating..." : "Generate Recommendation"}
        </Button>
      </form>

      {/* Live Resolved Menu Strip */}
      <div className="rounded-md border border-[#E8B89D]/80 bg-[#F3E8D5]/45 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#243447]">
            Current Menu for {mealDate} · {mealType}
          </span>
          <span className="text-[#243447]/70">
            Source: {currentMeal?.source ?? (loadingContext ? "Loading..." : "UNPUBLISHED")}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {loadingContext ? (
            <span className="text-xs text-[#243447]/70">Loading resolved menu...</span>
          ) : currentMeal && currentMeal.dishes.length > 0 ? (
            currentMeal.dishes.map((dish) => (
              <span
                key={dish}
                className="inline-flex items-center gap-1 rounded-full border border-[#E8B89D] bg-white px-2.5 py-0.5 text-xs font-medium text-[#243447]"
              >
                {dish}
                {isChapatiProtected(dish) && (
                  <ShieldCheck
                    className="h-3 w-3 text-[#A61E36]"
                    aria-label="Chapati preserved in lunch"
                  />
                )}
              </span>
            ))
          ) : (
            <span className="text-xs text-[#243447]/70">
              No active dishes resolved for this slot.
            </span>
          )}
        </div>
      </div>

      {/* Latest Generated Result Preview */}
      {latestGenerated && (
        <div
          data-testid="latest-generated-recommendation"
          className="rounded-lg border-2 border-[#A61E36]/30 bg-[#F3E8D5]/30 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A61E36]">
                Generated Pending Recommendation
              </p>
              <h3 className="font-headline text-lg font-bold text-[#243447]">
                Suggested Dish: {latestGenerated.suggestedDish}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">
                {latestGenerated.provider} · {latestGenerated.model}
              </Badge>
              <Badge
                variant={latestGenerated.recipeAvailability === "APPROVED" ? "success" : "warning"}
              >
                Recipe: {latestGenerated.recipeAvailability}
              </Badge>
              <Badge variant="secondary">Count Used: {latestGenerated.mealCountUsed}</Badge>
            </div>
          </div>

          <p className="text-sm text-[#243447]">{latestGenerated.reasoning}</p>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-md border border-[#E8B89D] bg-white p-3">
              <p className="text-xs font-semibold text-[#243447]">Alternative Vegetarian Dishes</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {latestGenerated.alternativeDishes.map((alt) => (
                  <Badge key={alt} variant="outline">
                    {alt}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="rounded-md border border-[#E8B89D] bg-white p-3">
              <p className="text-xs font-semibold text-[#243447]">Ingredient Calculation Summary</p>
              {latestGenerated.ingredientSummaryJson ? (
                <ul className="mt-1.5 space-y-1 text-xs text-[#243447]">
                  {latestGenerated.ingredientSummaryJson.ingredients.slice(0, 5).map((ing) => (
                    <li key={ing.normalizedName} className="flex justify-between font-mono">
                      <span>{ing.name}</span>
                      <span className="font-semibold">{ing.displayTotal}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-xs text-light-warning">
                  Unavailable ({latestGenerated.recipeAvailability}): approve a structured recipe
                  before calculating procurement quantities.
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onInspectInReview(latestGenerated)}
              className="border-[#243447] text-[#243447] hover:bg-[#243447] hover:text-white"
            >
              Open in Approval Review
            </Button>
          </div>
        </div>
      )}
    </motion.section>
  );
}
