"use client";

import React from "react";
import { MealType } from "@prisma/client";
import {
  AlertTriangle,
  Calendar,
  ClipboardList,
  RefreshCw,
  ShieldCheck,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { categorizeIngredientForDisplay } from "@/lib/recipes/categories";
import { formatPlannerIngredientQuantity } from "@/lib/recipes/unit-conversion";
import { RECIPE_ALLOWED_UNITS, type RecipeUnit } from "@/lib/recipes/validation";
import type {
  AuthoritativeCalculationResponseDto,
  ResolvedMealDto,
} from "./types";

export interface PreparedDishReport {
  mealDate: string;
  mealType: MealType;
  selectedDish: string;
  isMealClosed: boolean;
  closedReason: string | null;
  eligibleStudentCount: number;
  prebookedGuests: number;
  walkInBuffer: number;
  totalPortions: number;
  authoritativeCounts: AuthoritativeCalculationResponseDto["authoritativeCounts"];
  calculatedAtLabel: string;
  calculation: AuthoritativeCalculationResponseDto["calculations"][number] | null;
  unapprovedRecipe: AuthoritativeCalculationResponseDto["unapprovedRecipes"][number] | null;
}

interface MealPreparationPlannerProps {
  mealDate: string;
  mealType: MealType;
  selectedDish: string;
  currentMeal: ResolvedMealDto | null;
  slotContext: AuthoritativeCalculationResponseDto | null;
  slotContextLoading: boolean;
  slotContextError: string | null;
  slotRefreshedAt: string | null;
  calculating: boolean;
  approvingRecipe: boolean;
  calculationError: string | null;
  report: PreparedDishReport | null;
  onMealDateChange: (val: string) => void;
  onMealTypeChange: (val: MealType) => void;
  onSelectedDishChange: (val: string) => void;
  onRefreshLiveCount: () => Promise<void> | void;
  onCalculateQuantities: () => Promise<void> | void;
  onApproveRecipe?: (recipeId: string) => Promise<void> | void;
  onCloseReport: () => void;
}

const MEAL_TYPE_OPTIONS: Array<{ value: MealType; label: string }> = [
  { value: MealType.BREAKFAST, label: "Breakfast" },
  { value: MealType.LUNCH, label: "Lunch" },
  { value: MealType.DINNER, label: "Dinner" },
];

function formatIstDisplayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function formatMealTypeTitleCase(meal: MealType): string {
  switch (meal) {
    case MealType.BREAKFAST:
      return "Breakfast";
    case MealType.LUNCH:
      return "Lunch";
    case MealType.DINNER:
      return "Dinner";
  }
}

function formatMenuSourceLabel(source: string): string {
  switch (source) {
    case "CYCLE":
      return "14-Day Cycle Menu";
    case "DAILY":
      return "Daily Override";
    case "WEEKLY_TEMPLATE":
      return "Weekday Template";
    case "UNPUBLISHED":
      return "Unpublished";
    default:
      return source;
  }
}

export function MealPreparationPlanner({
  mealDate,
  mealType,
  selectedDish,
  currentMeal,
  slotContext,
  slotContextLoading,
  slotContextError,
  slotRefreshedAt,
  calculating,
  approvingRecipe,
  calculationError,
  report,
  onMealDateChange,
  onMealTypeChange,
  onSelectedDishChange,
  onRefreshLiveCount,
  onCalculateQuantities,
  onApproveRecipe,
  onCloseReport,
}: MealPreparationPlannerProps) {
  const dishes = currentMeal?.dishes ?? [];
  const isMealClosed = Boolean(currentMeal?.isMealClosed || slotContext?.isMealClosed);
  const netEligibleStudents = slotContext
    ? Math.max(
        0,
        slotContext.authoritativeCounts.eligibleCount -
          slotContext.authoritativeCounts.cancelledCount
      )
    : null;

  const isCalculationDisabled =
    slotContextLoading ||
    calculating ||
    Boolean(slotContextError) ||
    !slotContext ||
    !selectedDish.trim() ||
    dishes.length === 0;

  const categorizedIngredients = React.useMemo(() => {
    if (!report?.calculation) return [];
    return report.calculation.ingredients.map((ing) => {
      const sourceUnit = RECIPE_ALLOWED_UNITS.includes(ing.perServingUnit as RecipeUnit)
        ? (ing.perServingUnit as RecipeUnit)
        : RECIPE_ALLOWED_UNITS.includes(ing.unit as RecipeUnit)
          ? (ing.unit as RecipeUnit)
          : "g";
      const rawQuantity =
        typeof ing.rawTotalQuantity === "number" && Number.isFinite(ing.rawTotalQuantity)
          ? ing.rawTotalQuantity
          : ing.totalQuantity;
      const converted = formatPlannerIngredientQuantity({
        rawQuantity,
        sourceUnit,
      });

      return {
        ...ing,
        category: categorizeIngredientForDisplay(ing.name),
        formattedQuantity: converted.formattedQuantity,
        displayUnit: converted.unit,
      };
    });
  }, [report]);

  return (
    <div className="flex flex-col gap-5">
      {/* Meal Selection + Live Student Meal Count */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
        {/* Meal Selection */}
        <section
          aria-label="Meal Selection"
          className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] lg:col-span-7 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E2D9] pb-3">
            <div className="flex items-center gap-2">
              <Utensils className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
              <h2 className="font-headline text-[16px] font-bold text-[#243447]">
                Meal Selection
              </h2>
            </div>
            {currentMeal && (
              <span
                data-testid="menu-source-badge"
                className="rounded-full border border-[#E8E2D9] bg-[#FAF8F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#526071]"
              >
                {formatMenuSourceLabel(currentMeal.source)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="planner-target-date"
                className="block text-[12px] font-semibold text-[#243447]"
              >
                Target Date
              </label>
              <div className="relative mt-1">
                <Calendar
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A61E36]"
                  aria-hidden="true"
                />
                <input
                  id="planner-target-date"
                  type="date"
                  value={mealDate}
                  onChange={(e) => onMealDateChange(e.target.value)}
                  className="h-10 w-full rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] pl-8 pr-3 text-[13px] font-semibold text-[#243447] outline-none focus:border-[#A61E36]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="planner-meal-type"
                className="block text-[12px] font-semibold text-[#243447]"
              >
                Meal Type
              </label>
              <select
                id="planner-meal-type"
                value={mealType}
                onChange={(e) => onMealTypeChange(e.target.value as MealType)}
                className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3 text-[13px] font-semibold text-[#243447] outline-none focus:border-[#A61E36]"
              >
                {MEAL_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="planner-dish-select"
                className="block text-[12px] font-semibold text-[#243447]"
              >
                Dish
              </label>
              <select
                id="planner-dish-select"
                value={selectedDish}
                onChange={(e) => onSelectedDishChange(e.target.value)}
                disabled={slotContextLoading || dishes.length === 0}
                className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3 text-[13px] font-semibold text-[#243447] outline-none focus:border-[#A61E36] disabled:opacity-60"
              >
                {dishes.length === 0 ? (
                  <option value="">No menu dishes available</option>
                ) : (
                  dishes.map((dish) => {
                    const isLunchChapati =
                      mealType === MealType.LUNCH &&
                      dish.trim().toLowerCase() === "chapati";
                    return (
                      <option key={dish} value={dish}>
                        {dish}
                        {isLunchChapati ? " (Lunch Required)" : ""}
                      </option>
                    );
                  })
                )}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3.5 py-2.5 text-[12px] text-[#526071]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#243447]">Scheduled Vegetarian Menu:</span>
              {mealType === MealType.LUNCH &&
                dishes.some((d) => d.trim().toLowerCase() === "chapati") && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F3E8D5] px-2 py-0.5 text-[10px] font-semibold text-[#243447]">
                    <ShieldCheck className="h-3 w-3 text-[#A61E36]" aria-hidden="true" />
                    Lunch Chapati Included
                  </span>
                )}
            </div>
            <p className="mt-1 leading-relaxed">
              {slotContextLoading && !currentMeal
                ? "Loading resolved menu..."
                : dishes.length > 0
                  ? dishes.join(", ")
                  : "No dishes published for this date and meal."}
            </p>
          </div>

          {isMealClosed && (
            <Alert variant="warning">
              This meal slot is marked closed ({currentMeal?.closedReason ?? "Closed by administration"}). Preparation demand evaluates to 0 portions.
            </Alert>
          )}
        </section>

        {/* Live Student Meal Count */}
        <section
          aria-label="Live Student Meal Count"
          className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] lg:col-span-5 flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-2 border-b border-[#E8E2D9] pb-3">
            <div>
              <h2 className="font-headline text-[16px] font-bold text-[#243447] flex items-center gap-2">
                <Users className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
                Live Student Meal Count
              </h2>
              <p className="mt-0.5 text-[11px] text-[#526071]">
                Real PostgreSQL bookings · Excludes cancelled, expired &amp; QR scans
              </p>
            </div>
            <button
              type="button"
              aria-label="Refresh live student booking count"
              onClick={() => void onRefreshLiveCount()}
              disabled={slotContextLoading || calculating}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] text-[#243447] transition hover:border-[#A61E36] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${slotContextLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>

          {slotContextError ? (
            <div data-testid="live-booking-error" className="space-y-2">
              <Alert variant="destructive">{slotContextError}</Alert>
              <p className="text-[11px] text-[#A61E36]">
                Calculation is disabled until live database booking counts are retrieved.
              </p>
            </div>
          ) : slotContextLoading && !slotContext ? (
            <div
              data-testid="live-booking-loading"
              className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-4 text-center text-[12px] text-[#526071]"
            >
              Fetching latest eligible student bookings from PostgreSQL...
            </div>
          ) : slotContext ? (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-3 rounded-xl border border-[#E8B89D]/60 bg-[#F3E8D5]/45 px-4 py-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[#526071]">
                    Final Preparation Count
                  </div>
                  <div
                    data-testid="planner-live-booking-count"
                    className="font-headline text-[28px] font-bold leading-tight text-[#243447] tabular-nums"
                  >
                    {slotContext.mealCountUsed}
                  </div>
                  <div className="text-[11px] text-[#526071] tabular-nums">
                    {isMealClosed ? (
                      "Meal closed (0 portions)"
                    ) : (
                      <>
                        {netEligibleStudents} eligible bookings
                        {slotContext.authoritativeCounts.prebookedGuests > 0
                          ? ` + ${slotContext.authoritativeCounts.prebookedGuests} prebooked guests`
                          : ""}
                        {slotContext.authoritativeCounts.walkInBuffer > 0
                          ? ` + ${slotContext.authoritativeCounts.walkInBuffer} walk-in buffer`
                          : ""}
                        {` = ${slotContext.mealCountUsed} final portions`}
                      </>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                    Live DB
                  </span>
                  <div
                    data-testid="planner-last-updated"
                    className="mt-1 text-[11px] text-[#526071] tabular-nums"
                  >
                    {slotRefreshedAt ? `Updated ${slotRefreshedAt}` : "Syncing..."}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-center text-[11px] sm:grid-cols-4">
                <div className="rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2 py-1.5">
                  <div className="text-[#526071]">Eligible Bookings</div>
                  <div
                    data-testid="planner-eligible-bookings"
                    className="font-bold text-[#243447] tabular-nums"
                  >
                    {netEligibleStudents}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2 py-1.5">
                  <div className="text-[#526071]">Cancelled</div>
                  <div className="font-bold text-[#A61E36] tabular-nums">
                    {slotContext.authoritativeCounts.cancelledCount}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2 py-1.5">
                  <div className="text-[#526071]">Prebooked Guests</div>
                  <div className="font-bold text-[#243447] tabular-nums">
                    {slotContext.authoritativeCounts.prebookedGuests}
                  </div>
                </div>
                <div className="rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2 py-1.5">
                  <div className="text-[#526071]">Walk-In Buffer</div>
                  <div
                    data-testid="planner-walkin-buffer"
                    className="font-bold text-[#243447] tabular-nums"
                  >
                    {isMealClosed ? 0 : slotContext.authoritativeCounts.walkInBuffer}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <Button
            type="button"
            data-testid="btn-recommend-ingredients"
            disabled={isCalculationDisabled}
            onClick={() => void onCalculateQuantities()}
            className="min-h-[44px] w-full rounded-xl bg-[#A61E36] px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-[#8E182D] disabled:opacity-50"
          >
            <Utensils className="h-4 w-4" aria-hidden="true" />
            <span>
              {calculating
                ? "Fetching Live Count & Calculating..."
                : "Recommend Ingredients"}
            </span>
          </Button>
        </section>
      </div>

      {calculationError && (
        <div data-testid="calculation-error-banner">
          <Alert variant="destructive">{calculationError}</Alert>
        </div>
      )}

      {/* Preparation Report */}
      {report && !calculationError && !slotContextError && (
        <section
          aria-label="Preparation Quantity Report"
          data-testid="preparation-quantity-report"
          className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-6 shadow-[0_1px_3px_rgba(36,52,71,0.04)] space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8E2D9] pb-4">
            <div>
              <h2 className="font-headline text-[18px] font-bold text-[#243447] flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
                Preparation Report — {report.selectedDish}
              </h2>
              <p className="mt-0.5 text-[12px] text-[#526071] tabular-nums">
                Last calculated at{" "}
                <span className="font-semibold text-[#243447]">
                  {report.calculatedAtLabel}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="btn-recalculate-report"
                disabled={calculating || slotContextLoading}
                onClick={() => void onCalculateQuantities()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-1 text-[12px] font-semibold text-[#243447] transition hover:border-[#A61E36] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${calculating ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Recalculate</span>
              </button>
              <button
                type="button"
                data-testid="btn-close-report"
                onClick={onCloseReport}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E8E2D9] bg-white px-3 py-1 text-[12px] font-semibold text-[#526071] transition hover:text-[#243447]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-4">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 text-[13px]">
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Selected Dish</dt>
                <dd className="font-bold text-[#243447] text-right">{report.selectedDish}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Target Date</dt>
                <dd
                  data-testid="report-target-date"
                  className="font-semibold text-[#243447] text-right tabular-nums"
                >
                  {formatIstDisplayDate(report.mealDate)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Meal Type</dt>
                <dd
                  data-testid="report-meal-type"
                  className="font-semibold text-[#243447] text-right"
                >
                  {formatMealTypeTitleCase(report.mealType)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Expected Student Meal Count</dt>
                <dd
                  data-testid="report-eligible-students"
                  className="font-bold text-[#243447] text-right tabular-nums"
                >
                  {report.eligibleStudentCount}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Prebooked Guests</dt>
                <dd
                  data-testid="report-prebooked-guests"
                  className="font-bold text-[#243447] text-right tabular-nums"
                >
                  {report.prebookedGuests}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-b border-[#E8E2D9]/70 pb-2 sm:border-b-0 sm:pb-0">
                <dt className="font-medium text-[#526071]">Walk-In Buffer</dt>
                <dd
                  data-testid="report-walkin-buffer"
                  className="font-bold text-[#243447] text-right tabular-nums"
                >
                  {report.walkInBuffer}
                </dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E8B89D] pt-3 text-[13px]">
              <span className="font-semibold text-[#243447]">
                Recommended Total Portions
                {!report.isMealClosed && (
                  <span className="ml-2 text-[12px] font-normal text-[#526071] tabular-nums">
                    ({report.eligibleStudentCount} + {report.prebookedGuests} + {report.walkInBuffer})
                  </span>
                )}
              </span>
              <span
                data-testid="report-total-portions"
                className="text-[16px] font-bold text-[#A61E36] tabular-nums"
              >
                {report.totalPortions} portions
              </span>
            </div>
          </div>

          {!report.calculation ? (
            report.unapprovedRecipe ? (
              <div
                data-testid="unapproved-recipe-message"
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-[13px] text-amber-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">
                      Recipe &ldquo;{report.unapprovedRecipe.recipeName}&rdquo; requires admin approval before kitchen calculation.
                    </div>
                    <p className="mt-0.5 text-[12px] text-amber-900">
                      Status: <span className="font-semibold">{report.unapprovedRecipe.status}</span> (v{report.unapprovedRecipe.version}).
                    </p>
                  </div>
                </div>
                {onApproveRecipe &&
                  (report.unapprovedRecipe.status === "SAMPLE_UNVERIFIED" ||
                    report.unapprovedRecipe.status === "DRAFT") && (
                    <Button
                      type="button"
                      size="sm"
                      data-testid="btn-approve-recipe-inline"
                      disabled={approvingRecipe || calculating}
                      onClick={() => void onApproveRecipe(report.unapprovedRecipe!.recipeId)}
                      className="shrink-0 rounded-lg bg-[#A61E36] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#8E182D] disabled:opacity-50"
                    >
                      {approvingRecipe ? "Approving..." : "Approve Recipe & Calculate"}
                    </Button>
                  )}
              </div>
            ) : (
              <div
                data-testid="missing-recipe-message"
                className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-2.5 text-[13px] font-semibold text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Recipe quantity data is unavailable for this dish.</span>
              </div>
            )
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#D5CCC0] bg-white">
              <table
                data-testid="preparation-ingredients-table"
                className="w-full min-w-[540px] border-collapse text-left text-[13px] text-[#243447]"
              >
                <thead className="border-b border-[#D5CCC0] bg-[#F3E8D5] text-[12px] font-bold text-[#243447]">
                  <tr className="divide-x divide-[#D5CCC0]">
                    <th scope="col" className="w-16 px-3.5 py-3 text-center">
                      Sl. No.
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Ingredient Name
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Category
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Required Quantity
                    </th>
                    <th scope="col" className="w-24 px-4 py-3">
                      Unit
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DAD0]">
                  {categorizedIngredients.map((ing, index) => (
                    <tr
                      key={ing.normalizedName}
                      className="divide-x divide-[#E2DAD0] transition-colors hover:bg-[#FAF8F5]"
                    >
                      <td className="px-3.5 py-3 text-center font-medium text-[#526071] tabular-nums">
                        {index + 1}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#243447]">
                        {ing.name}
                      </td>
                      <td className="px-4 py-3 text-[#243447]">
                        {ing.category}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#A61E36] tabular-nums">
                        {ing.formattedQuantity}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#243447]">
                        {ing.displayUnit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
