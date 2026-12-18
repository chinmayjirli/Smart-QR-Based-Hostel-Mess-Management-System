"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType } from "@prisma/client";
import { ChefHat } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  MealPreparationPlanner,
  type PreparedDishReport,
} from "@/components/admin/ai/meal-preparation-planner";
import type {
  AuthoritativeCalculationResponseDto,
  ResolvedMealDto,
} from "@/components/admin/ai/types";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { normalizeRecipeKey } from "@/lib/recipes/validation";
import { toIstDateString } from "@/lib/time/ist";

const REALTIME_COUNT_EVENTS = [
  "meal.cancelled",
  "meal.uncancelled",
  "meal.closed",
  "meal.reopened",
  "guest.booked",
  "student.approved",
  "student.suspended",
  "student.unsuspended",
  "subscription.updated",
  "menu.daily_updated",
  "menu.template_updated",
  "menu.cycle_updated",
] as const;

function formatIstNowTimeLabel(): string {
  try {
    return `${new Date().toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })} IST`;
  } catch {
    return "Just now";
  }
}

export default function MealPreparationPlannerPage() {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const [todayIst] = useState(() => toIstDateString());

  const [mealDate, setMealDate] = useState(todayIst);
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [selectedDish, setSelectedDish] = useState("");

  const [currentMeal, setCurrentMeal] = useState<ResolvedMealDto | null>(null);
  const [slotContext, setSlotContext] =
    useState<AuthoritativeCalculationResponseDto | null>(null);
  const [slotContextLoading, setSlotContextLoading] = useState(true);
  const [slotContextError, setSlotContextError] = useState<string | null>(null);
  const [slotRefreshedAt, setSlotRefreshedAt] = useState<string | null>(null);

  const [calculating, setCalculating] = useState(false);
  const [approvingRecipe, setApprovingRecipe] = useState(false);
  const [calculationError, setCalculationError] = useState<string | null>(null);
  const [report, setReport] = useState<PreparedDishReport | null>(null);

  const redirectIfUnauthorized = useCallback((status: number) => {
    if (status === 401 || status === 403) {
      routerRef.current.push("/admin/login");
      return true;
    }
    return false;
  }, []);

  const loadSlotContext = useCallback(
    async (targetDate: string, targetMeal: MealType) => {
      setSlotContextLoading(true);
      setSlotContextError(null);
      try {
        const [menuRes, calcRes] = await Promise.all([
          fetch(
            `/api/admin/menu?startDate=${encodeURIComponent(targetDate)}&days=1`,
            { cache: "no-store" }
          ),
          fetch(
            `/api/admin/recipes/calculate?mealDate=${encodeURIComponent(targetDate)}&mealType=${encodeURIComponent(targetMeal)}`,
            { cache: "no-store" }
          ),
        ]);

        if (
          redirectIfUnauthorized(menuRes.status) ||
          redirectIfUnauthorized(calcRes.status)
        ) {
          return;
        }

        if (menuRes.ok) {
          const menuJson = (await menuRes.json().catch(() => ({}))) as {
            days?: Array<{ meals?: ResolvedMealDto[] }>;
          };
          const resolved =
            menuJson.days?.[0]?.meals?.find((m) => m.mealType === targetMeal) ??
            null;
          setCurrentMeal(resolved);
          setSelectedDish((prev) => {
            const dishes = resolved?.dishes ?? [];
            if (dishes.length === 0) return "";
            if (prev && dishes.includes(prev)) return prev;
            return dishes[0] ?? "";
          });
        } else {
          setCurrentMeal(null);
          setSelectedDish("");
          setSlotContextError("Unable to load the menu for the selected date and meal.");
        }

        if (calcRes.ok) {
          const calcJson =
            (await calcRes.json()) as AuthoritativeCalculationResponseDto;
          setSlotContext(calcJson);
          setSlotRefreshedAt(formatIstNowTimeLabel());
        } else {
          setSlotContext(null);
          setSlotRefreshedAt(null);
          setSlotContextError(
            "Unable to fetch live student booking count from database."
          );
        }
      } catch {
        setSlotContext(null);
        setSlotRefreshedAt(null);
        setSlotContextError(
          "Unable to reach database to retrieve live student booking counts."
        );
      } finally {
        setSlotContextLoading(false);
      }
    },
    [redirectIfUnauthorized]
  );

  // Refresh live menu + student booking count when date or meal changes
  useEffect(() => {
    void loadSlotContext(mealDate, mealType);
  }, [mealDate, mealType, loadSlotContext]);

  const handleMealDateChange = (nextDate: string) => {
    setMealDate(nextDate);
    setReport(null);
    setCalculationError(null);
  };

  const handleMealTypeChange = (nextMeal: MealType) => {
    setMealType(nextMeal);
    setReport(null);
    setCalculationError(null);
  };

  const handleSelectedDishChange = (nextDish: string) => {
    setSelectedDish(nextDish);
    setReport(null);
    setCalculationError(null);
  };

  const handleCalculateQuantities = useCallback(async () => {
    if (!selectedDish.trim()) return;

    setCalculating(true);
    setCalculationError(null);
    setSlotContextError(null);

    try {
      const res = await fetch(
        `/api/admin/recipes/calculate?mealDate=${encodeURIComponent(mealDate)}&mealType=${encodeURIComponent(mealType)}&dishName=${encodeURIComponent(selectedDish)}`,
        { cache: "no-store" }
      );
      if (redirectIfUnauthorized(res.status)) return;

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setSlotContext(null);
        setSlotRefreshedAt(null);
        setReport(null);
        const msg =
          errJson.error?.message ??
          "Failed to retrieve fresh live student booking count from database.";
        setSlotContextError(msg);
        setCalculationError(msg);
        return;
      }

      const fresh = (await res.json()) as AuthoritativeCalculationResponseDto;
      const nowLabel = formatIstNowTimeLabel();
      setSlotRefreshedAt(nowLabel);
      setSlotContext((prev) =>
        prev
          ? {
              ...prev,
              isMealClosed: fresh.isMealClosed,
              closedReason: fresh.closedReason,
              mealCountUsed: fresh.mealCountUsed,
              authoritativeCounts: fresh.authoritativeCounts,
              calculatedAt: fresh.calculatedAt,
            }
          : fresh
      );

      const targetKey = normalizeRecipeKey(selectedDish).normalized;
      const spaceVariant = targetKey.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
      const matchedCalc =
        fresh.calculations.find(
          (c) => c.normalizedDishName === targetKey || c.normalizedDishName === spaceVariant
        ) ??
        fresh.calculations[0] ??
        null;
      const matchedUnapproved =
        matchedCalc === null
          ? (fresh.unapprovedRecipes.find(
              (r) =>
                r.normalizedDishName === targetKey || r.normalizedDishName === spaceVariant
            ) ??
            fresh.unapprovedRecipes[0] ??
            null)
          : null;

      const eligibleStudentCount = Math.max(
        0,
        fresh.authoritativeCounts.eligibleCount -
          fresh.authoritativeCounts.cancelledCount
      );

      setReport({
        mealDate: fresh.mealDate,
        mealType: fresh.mealType,
        selectedDish,
        isMealClosed: fresh.isMealClosed,
        closedReason: fresh.closedReason,
        eligibleStudentCount,
        prebookedGuests: fresh.isMealClosed ? 0 : fresh.authoritativeCounts.prebookedGuests,
        walkInBuffer: fresh.isMealClosed ? 0 : fresh.authoritativeCounts.walkInBuffer,
        totalPortions: fresh.mealCountUsed,
        authoritativeCounts: fresh.authoritativeCounts,
        calculatedAtLabel: nowLabel,
        calculation: matchedCalc,
        unapprovedRecipe: matchedUnapproved,
      });
    } catch {
      setSlotContext(null);
      setSlotRefreshedAt(null);
      setReport(null);
      const msg =
        "Network or database error prevented fetching live student booking count.";
      setSlotContextError(msg);
      setCalculationError(msg);
    } finally {
      setCalculating(false);
    }
  }, [mealDate, mealType, redirectIfUnauthorized, selectedDish]);

  const handleApproveRecipe = useCallback(
    async (recipeId: string) => {
      setApprovingRecipe(true);
      setCalculationError(null);
      try {
        const res = await fetch(`/api/admin/recipes/${encodeURIComponent(recipeId)}/approve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reviewNote: "Approved from Meal Preparation Planner for kitchen calculation",
          }),
        });
        if (redirectIfUnauthorized(res.status)) return;
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          setCalculationError(errJson.error?.message ?? "Failed to approve recipe.");
          return;
        }
        await handleCalculateQuantities();
      } catch {
        setCalculationError("Network error while approving recipe.");
      } finally {
        setApprovingRecipe(false);
      }
    },
    [handleCalculateQuantities, redirectIfUnauthorized]
  );

  return (
    <AdminShell>
      <RealtimeBridge
        events={REALTIME_COUNT_EVENTS}
        onEvent={() => {
          void loadSlotContext(mealDate, mealType);
        }}
        onResync={() => {
          void loadSlotContext(mealDate, mealType);
        }}
      />
      <div className="min-h-full font-body text-[#243447]">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-5 sm:gap-6">
          <header
            className="mm-planner-hero-strip relative overflow-hidden rounded-2xl border border-[#E8E2D9] bg-[#FAF8F5] px-4 py-4 shadow-sm sm:px-6 sm:py-5"
            style={{
              backgroundImage: "url('/images/backgrounds/fresh-kitchen-ingredients.webp')",
            }}
          >
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#FAF8F5]/95 via-[#FAF8F5]/90 to-[#F3E8D5]/75"
              aria-hidden="true"
            />
            <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3.5">
                <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#E8B89D]/70 bg-[#F3E8D5] text-[#A61E36] shadow-sm">
                  <ChefHat className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="font-headline text-[22px] sm:text-[26px] font-bold leading-tight text-[#243447]">
                    Meal Preparation Planner
                  </h1>
                  <p className="mt-1 text-[13px] sm:text-[14px] text-[#526071]">
                    Calculate the ingredients required for each meal using live student booking data.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-full border border-[#E8B89D] bg-white/95 px-3 py-1 text-[11px] font-semibold text-[#243447] shadow-sm">
                  100% Vegetarian Mess
                </span>
              </div>
            </div>
          </header>

          <MealPreparationPlanner
            mealDate={mealDate}
            mealType={mealType}
            selectedDish={selectedDish}
            currentMeal={currentMeal}
            slotContext={slotContext}
            slotContextLoading={slotContextLoading}
            slotContextError={slotContextError}
            slotRefreshedAt={slotRefreshedAt}
            calculating={calculating}
            approvingRecipe={approvingRecipe}
            calculationError={calculationError}
            report={report}
            onMealDateChange={handleMealDateChange}
            onMealTypeChange={handleMealTypeChange}
            onSelectedDishChange={handleSelectedDishChange}
            onRefreshLiveCount={() => loadSlotContext(mealDate, mealType)}
            onCalculateQuantities={handleCalculateQuantities}
            onApproveRecipe={handleApproveRecipe}
            onCloseReport={() => setReport(null)}
          />
        </div>
      </div>
    </AdminShell>
  );
}
