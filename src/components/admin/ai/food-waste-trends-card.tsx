"use client";

import React from "react";
import { MealType } from "@prisma/client";
import { CloudOff, TrendingDown, TrendingUp } from "lucide-react";
import type { WasteAnalyticsOverviewDto } from "./types";

interface FoodWasteTrendsCardProps {
  analytics: WasteAnalyticsOverviewDto | null;
  loading: boolean;
  error: string | null;
  range: "7d" | "30d";
  onRangeChange: (next: "7d" | "30d") => void;
  onRetry: () => void;
  onOpenWasteLogger: () => void;
}

export function FoodWasteTrendsCard({
  analytics,
  loading,
  error,
  range,
  onRangeChange,
  onRetry,
  onOpenWasteLogger,
}: FoodWasteTrendsCardProps) {
  const loggedSlots = analytics?.range.loggedMealSlots ?? 0;

  // Aggregate trend series by mealDate chronologically for the SVG polyline
  const dailyPoints = React.useMemo(() => {
    const series = analytics?.trendSeries ?? [];
    const byDate = new Map<string, number>();
    for (const row of series) {
      byDate.set(row.mealDate, (byDate.get(row.mealDate) ?? 0) + row.leftoverFoodKg);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, kg]) => ({ date, kg: Number(kg.toFixed(2)) }));
  }, [analytics?.trendSeries]);

  const polylineData = React.useMemo(() => {
    if (dailyPoints.length === 0) return { points: "", coords: [] as Array<{ x: number; y: number; date: string; kg: number }> };
    const maxKg = Math.max(...dailyPoints.map((p) => p.kg), 1);
    const minX = 22;
    const maxX = 318;
    const minY = 18;
    const maxY = 74;
    const coords = dailyPoints.map((p, idx) => {
      const x =
        dailyPoints.length === 1
          ? (minX + maxX) / 2
          : minX + (idx / (dailyPoints.length - 1)) * (maxX - minX);
      const y = maxY - (p.kg / maxKg) * (maxY - minY);
      return { x: Math.round(x), y: Math.round(y), date: p.date, kg: p.kg };
    });
    return {
      points: coords.map((c) => `${c.x},${c.y}`).join(" "),
      coords,
    };
  }, [dailyPoints]);

  const mealBars = React.useMemo(() => {
    const getKg = (m: MealType) =>
      analytics?.byMealType.find((item) => item.mealType === m)?.leftoverFoodKg ?? 0;
    const bfast = getKg(MealType.BREAKFAST);
    const lunch = getKg(MealType.LUNCH);
    const dinner = getKg(MealType.DINNER);
    const maxVal = Math.max(bfast, lunch, dinner, 1);

    const scaleBar = (val: number) => {
      const height = val === 0 ? 4 : Math.max(10, Math.round((val / maxVal) * 64));
      return { y: 88 - height, height };
    };

    return {
      bfast: { kg: bfast, ...scaleBar(bfast) },
      lunch: { kg: lunch, ...scaleBar(lunch) },
      dinner: { kg: dinner, ...scaleBar(dinner) },
    };
  }, [analytics]);

  const highestMeal = React.useMemo(() => {
    if (!analytics || loggedSlots === 0) return null;
    const sorted = [...analytics.byMealType].sort((a, b) => b.leftoverFoodKg - a.leftoverFoodKg);
    return sorted[0] ?? null;
  }, [analytics, loggedSlots]);

  const deltaPts = analytics?.historicalComparison.changePercentagePoints;

  return (
    <section
      id="waste-section"
      aria-label="Food Waste Monitoring & Trends"
      className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-[16px] sm:text-[17px] font-bold text-[#243447]">
            Food Waste Monitoring &amp; Trends
          </h2>
          <p className="text-[12px] text-[#526071]">
            Recorded leftover food &amp; meal-wise breakdown
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            data-testid="waste-range-7d"
            onClick={() => onRangeChange("7d")}
            className={`min-h-[32px] rounded-lg px-2.5 py-1 transition ${
              range === "7d" ? "bg-[#243447] text-white" : "text-[#526071] hover:text-[#243447]"
            }`}
          >
            7 Days
          </button>
          <button
            type="button"
            data-testid="waste-range-30d"
            onClick={() => onRangeChange("30d")}
            className={`min-h-[32px] rounded-lg px-2.5 py-1 transition ${
              range === "30d" ? "bg-[#243447] text-white" : "text-[#526071] hover:text-[#243447]"
            }`}
          >
            30 Days
          </button>
        </div>
      </div>

      {error ? (
        <div
          data-testid="waste-section-error"
          className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-6 text-center flex flex-col items-center gap-2"
        >
          <CloudOff className="h-6 w-6 text-[#A61E36]" aria-hidden="true" />
          <p className="text-[13px] font-semibold text-[#243447]">Unable to load waste metrics</p>
          <p className="text-[12px] text-[#526071]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#243447] hover:bg-[#F3E8D5]"
          >
            Retry
          </button>
        </div>
      ) : loading && !analytics ? (
        <div className="h-56 animate-pulse rounded-xl bg-[#FAF8F5]" />
      ) : !analytics || loggedSlots === 0 ? (
        <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-6 text-center space-y-2">
          <p className="text-[13px] font-semibold text-[#243447]">
            {analytics?.statusMessage ?? "Insufficient data for food-waste analysis."}
          </p>
          <p className="text-[12px] text-[#526071]">
            No waste logs recorded in this {range === "7d" ? "7-day" : "30-day"} window yet.
          </p>
          <button
            type="button"
            onClick={onOpenWasteLogger}
            className="mt-1 rounded-xl bg-[#A61E36] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8E182D]"
          >
            Record Waste Log
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-[#526071]">
              Last {range === "7d" ? "7 days" : "30 days"} recorded waste ({loggedSlots} slot
              {loggedSlots === 1 ? "" : "s"})
            </span>
            <span className="font-bold text-[#A61E36] tabular-nums">
              {analytics.totals.totalLeftoverFoodKg.toFixed(1)} kg total
            </span>
          </div>

          {/* Daily Waste Line Trend */}
          <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#243447]">
                Daily Leftover Trend (kg)
              </span>
              {analytics.totals.weightWastePercentage !== null ? (
                <span className="rounded-full border border-[#E8E2D9] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#243447] tabular-nums">
                  {analytics.totals.weightWastePercentage}% comparable waste
                  {deltaPts !== null && deltaPts !== undefined
                    ? ` (${deltaPts > 0 ? "+" : ""}${deltaPts} pp)`
                    : ""}
                </span>
              ) : (
                <span className="rounded-full border border-[#E8E2D9] bg-white px-2 py-0.5 text-[10px] font-medium text-[#526071]">
                  Weight % unavailable
                </span>
              )}
            </div>

            {polylineData.coords.length >= 2 ? (
              <svg
                viewBox="0 0 340 90"
                className="h-24 w-full"
                aria-label="Food waste trend chart"
              >
                <line x1="16" y1="18" x2="324" y2="18" stroke="#E8E2D9" strokeDasharray="3 3" />
                <line x1="16" y1="46" x2="324" y2="46" stroke="#E8E2D9" strokeDasharray="3 3" />
                <line x1="16" y1="74" x2="324" y2="74" stroke="#E8E2D9" />
                <polyline
                  fill="none"
                  stroke="#A61E36"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylineData.points}
                />
                {polylineData.coords.map((pt, idx) => (
                  <circle
                    key={pt.date}
                    cx={pt.x}
                    cy={pt.y}
                    r="3.5"
                    fill={idx === polylineData.coords.length - 1 ? "#243447" : "#A61E36"}
                  >
                    <title>{`${pt.date}: ${pt.kg} kg`}</title>
                  </circle>
                ))}
              </svg>
            ) : (
              <p className="py-5 text-center text-[11px] text-[#526071]">
                {analytics.statusMessage ?? "Add at least 2 distinct dates to plot a line trend."}
              </p>
            )}
          </div>

          {/* Meal-wise Breakdown */}
          <svg
            viewBox="0 0 360 110"
            className="h-24 w-full"
            aria-label="Meal-wise food waste breakdown"
          >
            <line x1="20" y1="18" x2="340" y2="18" stroke="#E8E2D9" strokeDasharray="3 3" />
            <line x1="20" y1="54" x2="340" y2="54" stroke="#E8E2D9" strokeDasharray="3 3" />
            <line x1="20" y1="88" x2="340" y2="88" stroke="#E8E2D9" />
            <rect
              x="45"
              y={mealBars.bfast.y}
              width="36"
              height={mealBars.bfast.height}
              rx="5"
              fill="#243447"
            />
            <text x="63" y="104" textAnchor="middle" fontSize="11" fill="#526071">
              Breakfast
            </text>
            <rect
              x="160"
              y={mealBars.lunch.y}
              width="36"
              height={mealBars.lunch.height}
              rx="5"
              fill="#A61E36"
            />
            <text x="178" y="104" textAnchor="middle" fontSize="11" fill="#526071">
              Lunch
            </text>
            <rect
              x="275"
              y={mealBars.dinner.y}
              width="36"
              height={mealBars.dinner.height}
              rx="5"
              fill="#E8B89D"
            />
            <text x="293" y="104" textAnchor="middle" fontSize="11" fill="#526071">
              Dinner
            </text>
          </svg>

          <div className="grid grid-cols-3 gap-2 border-t border-[#E8E2D9] pt-2 text-center text-[12px]">
            <div>
              <div className="font-bold text-[#243447] tabular-nums">
                {mealBars.bfast.kg.toFixed(1)} kg
              </div>
              <div className="text-[11px] text-[#526071]">Breakfast</div>
            </div>
            <div>
              <div className="font-bold text-[#A61E36] tabular-nums">
                {mealBars.lunch.kg.toFixed(1)} kg
              </div>
              <div className="text-[11px] text-[#526071]">Lunch</div>
            </div>
            <div>
              <div className="font-bold text-[#243447] tabular-nums">
                {mealBars.dinner.kg.toFixed(1)} kg
              </div>
              <div className="text-[11px] text-[#526071]">Dinner</div>
            </div>
          </div>

          <div className="flex items-start justify-between gap-2 rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3 text-[12px] text-[#243447]">
            <div className="flex items-start gap-2 min-w-0">
              {deltaPts !== null && deltaPts !== undefined && deltaPts > 0 ? (
                <TrendingUp className="h-4 w-4 text-[#A61E36] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <TrendingDown
                  className="h-4 w-4 text-[#A61E36] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              <span>
                <strong>Trend Highlight:</strong>{" "}
                <span className="text-[#526071]">
                  {highestMeal && highestMeal.leftoverFoodKg > 0
                    ? `${highestMeal.mealType.charAt(0) + highestMeal.mealType.slice(1).toLowerCase()} recorded the highest leftover weight (${highestMeal.leftoverFoodKg.toFixed(1)} kg). ${analytics.historicalComparison.message}`
                    : analytics.historicalComparison.message}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenWasteLogger}
              className="shrink-0 font-semibold text-[#A61E36] hover:underline"
            >
              Manage Logs
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
