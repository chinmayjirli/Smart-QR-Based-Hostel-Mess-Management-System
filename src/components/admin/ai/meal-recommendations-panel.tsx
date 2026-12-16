"use client";

import React from "react";
import { MealType } from "@prisma/client";
import { ShieldCheck, Sparkles, Utensils } from "lucide-react";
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
    <section
      aria-label="Meal Recommendations"
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8B89D]/60 pb-3">
        <div className="flex items-center gap-2">
          <Utensils className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
          <h2 className="font-headline text-base font-bold text-[#243447]">
            Generate Meal Recommendation
          </h2>
        </div>

        {slotCalculation && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-md bg-[#F3E8D5] px-2.5 py-1 font-semibold text-[#243447] tabular-nums">
              Authoritative Meal Count: {mealCount}
            </span>
            {slotCalculation.isMealClosed && (
              <Badge variant="destructive">Meal Closed (Prep Count = 0)</Badge>
            )}
          </div>
        )}
      </div>

      <form onSubmit={onGenerate} className="grid gap-3 md:grid-cols-4 items-end">
        <div>
          <Label htmlFor="ai-rec-date" className="text-xs font-semibold text-[#243447]">
            Meal Date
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
            Meal Type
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
            Dish to Replace (Optional)
          </Label>
          <select
            id="ai-rec-replace"
            value={targetDishToReplace}
            onChange={(e) => onTargetDishChange(e.target.value)}
            className="mt-1 flex h-10 w-full rounded-md border border-[#E8B89D] bg-white px-3 text-sm text-[#243447]"
          >
            <option value="">Suggest complementary dish</option>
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

      {/* Current Menu Information */}
      <div className="rounded-md border border-[#E8B89D]/70 bg-[#F3E8D5]/35 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#243447]">
            Current Menu ({mealDate} · {mealType})
          </span>
          <span className="text-[11px] text-[#243447]/70">
            Source: {currentMeal?.source ?? (loadingContext ? "Loading..." : "UNPUBLISHED")}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {loadingContext ? (
            <span className="text-xs text-[#243447]/70">Loading current menu...</span>
          ) : currentMeal && currentMeal.dishes.length > 0 ? (
            currentMeal.dishes.map((dish) => (
              <span
                key={dish}
                className="inline-flex items-center gap-1 rounded-md border border-[#E8B89D]/80 bg-white px-2.5 py-0.5 text-xs font-medium text-[#243447]"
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
            <span className="text-xs text-[#243447]/70">No dishes scheduled for this meal.</span>
          )}
        </div>
      </div>

      {/* Latest Generated Preview */}
      {latestGenerated && (
        <div
          data-testid="latest-generated-recommendation"
          className="rounded-md border border-[#A61E36]/35 bg-[#F3E8D5]/25 p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A61E36]">
                New Pending Recommendation
              </p>
              <h3 className="font-headline text-base font-bold text-[#243447]">
                {latestGenerated.suggestedDish}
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
              <Badge variant="secondary">Count: {latestGenerated.mealCountUsed}</Badge>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#243447]">{latestGenerated.reasoning}</p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-[#243447]/75">
              Alternatives: {latestGenerated.alternativeDishes.join(", ")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onInspectInReview(latestGenerated)}
              className="h-7 border-[#243447]/30 bg-white text-xs text-[#243447]"
            >
              Review in Approvals
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
