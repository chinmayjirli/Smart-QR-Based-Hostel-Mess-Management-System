"use client";

import React from "react";
import { resolveDishThumbnail } from "@/lib/menu/dish-images";
import type { DailyMealOverviewSlot } from "./types";

interface TodaysMealOverviewProps {
  todayDate: string;
  meals: DailyMealOverviewSlot[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectMeal: (meal: DailyMealOverviewSlot) => void;
}

const FALLBACK_MEAL_DISH = {
  BREAKFAST: "Idli Sambar",
  LUNCH: "Chapati Rice",
  DINNER: "Vegetable Pulao",
} as const;

function getStatusBadgeMeta(status: DailyMealOverviewSlot["planningStatus"]) {
  if (status === "Planned") {
    return {
      pillClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
      dotClass: "bg-emerald-600",
    };
  }
  if (status === "Pending") {
    return {
      pillClass: "border-amber-200 bg-amber-50 text-amber-800",
      dotClass: "bg-amber-600",
    };
  }
  if (status === "Closed") {
    return {
      pillClass: "border-red-200 bg-red-50 text-[#A61E36]",
      dotClass: "bg-[#A61E36]",
    };
  }
  return {
    pillClass: "border-[#E8E2D9] bg-[#FAF8F5] text-[#526071]",
    dotClass: "bg-[#526071]",
  };
}

export function TodaysMealOverview({
  todayDate,
  meals,
  loading,
  error,
  onRetry,
  onSelectMeal,
}: TodaysMealOverviewProps) {
  return (
    <section aria-label="Today's Meal Overview" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-headline text-[16px] sm:text-[18px] font-bold text-[#243447]">
          Today&apos;s Meal Overview
        </h2>
        <span className="text-[12px] font-medium text-[#526071] tabular-nums">
          {todayDate} · Click a meal for details
        </span>
      </div>

      {error ? (
        <div className="rounded-2xl border border-[#E8E2D9] bg-white p-5 text-center space-y-2">
          <p className="text-[13px] font-semibold text-[#243447]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3.5 py-1.5 text-[12px] font-semibold text-[#243447] hover:bg-[#F3E8D5]"
          >
            Retry Meals Overview
          </button>
        </div>
      ) : loading && meals.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-2xl border border-[#E8E2D9] bg-white"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
          {meals.map((meal) => {
            const thumb = resolveDishThumbnail(
              meal.dishes[0] ?? FALLBACK_MEAL_DISH[meal.mealType]
            );
            const badge = getStatusBadgeMeta(meal.planningStatus);
            const menuSummary = meal.isMealClosed
              ? meal.closedReason || "Meal marked closed by administration"
              : meal.dishes.length > 0
                ? meal.dishes.join(", ")
                : "No menu assigned yet";

            return (
              <button
                key={meal.mealType}
                type="button"
                data-testid={`today-meal-card-${meal.mealType.toLowerCase()}`}
                onClick={() => onSelectMeal(meal)}
                className="rounded-2xl border border-[#E8E2D9] bg-white p-3.5 sm:p-4 text-left shadow-[0_1px_3px_rgba(36,52,71,0.04)] transition hover:-translate-y-0.5 hover:border-[#D5CBBF] hover:shadow-[0_6px_16px_rgba(36,52,71,0.06)] flex items-center gap-3.5"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumb.src}
                  alt={thumb.alt}
                  loading="lazy"
                  className="h-12 w-12 md:h-16 md:w-16 rounded-xl object-cover shrink-0 border border-[#E8E2D9]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-headline text-[14px] sm:text-[15px] font-bold text-[#243447]">
                      {meal.label}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold shrink-0 ${badge.pillClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
                      <span>{meal.planningStatus}</span>
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[12px] text-[#526071]">{menuSummary}</p>
                  <p className="mt-1 text-[11px] font-medium text-[#526071] tabular-nums">
                    {meal.timingLabel}
                    {meal.studentCount !== null ? ` · ${meal.studentCount} prep count` : ""}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
