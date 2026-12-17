"use client";

import React, { useMemo, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { addIstDays } from "@/lib/time/ist";
import {
  type HydratedMealSlot,
  MEAL_ORDER,
  formatIstDayMonth,
  makeSlotKey,
} from "@/components/meals/types";

interface CalendarRangePanelProps {
  todayIst: string;
  slotMap: Map<string, HydratedMealSlot>;
  rangeStart: string | null;
  rangeEnd: string | null;
  rangeMealsShown: boolean;
  onSelectRange: (start: string, end: string | null) => void;
  onShowMeals: () => void;
  onChangeDates: () => void;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function buildDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function CalendarRangePanel({
  todayIst,
  slotMap,
  rangeStart,
  rangeEnd,
  rangeMealsShown,
  onSelectRange,
  onShowMeals,
  onChangeDates,
}: CalendarRangePanelProps) {
  const maxDateIst = addIstDays(todayIst, 30);
  const [todayYear, todayMonth] = todayIst.split("-").map(Number);
  const [viewYear, setViewYear] = useState(todayYear || 2026);
  const [viewMonth, setViewMonth] = useState((todayMonth || 12) - 1);

  const [maxYear, maxMonth] = maxDateIst.split("-").map(Number);
  const minMonthKey = `${todayYear}-${String(todayMonth).padStart(2, "0")}`;
  const maxMonthKey = `${maxYear}-${String(maxMonth).padStart(2, "0")}`;
  const currentMonthKey = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;

  const canGoPrev = currentMonthKey > minMonthKey;
  const canGoNext = currentMonthKey < maxMonthKey;

  const { leadingBlanks, daysInMonth } = useMemo(() => {
    const firstUtc = new Date(Date.UTC(viewYear, viewMonth, 1));
    // Convert JS getUTCDay (0=Sun..6=Sat) to Monday-first index (0=Mon..6=Sun)
    const monFirst = (firstUtc.getUTCDay() + 6) % 7;
    const totalDays = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    return { leadingBlanks: monFirst, daysInMonth: totalDays };
  }, [viewMonth, viewYear]);

  const effectiveEnd = rangeEnd ?? rangeStart;
  const rangeSummaryText = useMemo(() => {
    if (!rangeStart) return "Select a Start date within the next 30 days";
    if (!rangeEnd) {
      return `${formatIstDayMonth(rangeStart)} selected — tap an End date or click Show meals`;
    }
    const startUtc = Date.parse(`${rangeStart}T00:00:00Z`);
    const endUtc = Date.parse(`${rangeEnd}T00:00:00Z`);
    const daysCount = Math.max(1, Math.round((endUtc - startUtc) / 86_400_000) + 1);
    return `${formatIstDayMonth(rangeStart)} – ${formatIstDayMonth(rangeEnd)} (${daysCount} ${
      daysCount === 1 ? "day" : "days"
    })`;
  }, [rangeEnd, rangeStart]);

  const handleDayClick = (dateKey: string) => {
    if (dateKey < todayIst || dateKey > maxDateIst) return;
    if (!rangeStart || (rangeStart !== null && rangeEnd !== null)) {
      onSelectRange(dateKey, null);
      return;
    }
    if (dateKey < rangeStart) {
      onSelectRange(dateKey, rangeStart);
    } else {
      onSelectRange(rangeStart, dateKey);
    }
  };

  if (rangeMealsShown && rangeStart) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-[14px] font-bold text-[#292929] tabular-nums">
            {rangeSummaryText}
          </span>
          <span className="text-[12px] text-gray-600">
            All open meals in range are pre-selected below
          </span>
        </div>
        <button
          type="button"
          onClick={onChangeDates}
          className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-[13px] font-semibold text-[#E63946] hover:bg-red-50 transition"
        >
          Change dates
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="30-day calendar range picker"
      className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6 max-w-[860px] flex flex-col gap-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!canGoPrev}
            aria-label="Previous month"
            onClick={() => {
              if (!canGoPrev) return;
              if (viewMonth === 0) {
                setViewYear((y) => y - 1);
                setViewMonth(11);
              } else {
                setViewMonth((m) => m - 1);
              }
            }}
            className="w-10 h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-[#292929] hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-bold text-[#292929]">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </h2>
            <p className="text-[12px] sm:text-[13px] text-gray-600">
              Tap Start, then End date (3 dots = B · L · D)
            </p>
          </div>
          <button
            type="button"
            disabled={!canGoNext}
            aria-label="Next month"
            onClick={() => {
              if (!canGoNext) return;
              if (viewMonth === 11) {
                setViewYear((y) => y + 1);
                setViewMonth(0);
              } else {
                setViewMonth((m) => m + 1);
              }
            }}
            className="w-10 h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-[#292929] hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Heat Dots Legend — strictly reflects real DB state */}
        <div
          className="flex items-center gap-4 text-[12px] font-semibold text-[#292929] bg-gray-50 px-3.5 py-2 rounded-xl border border-gray-200"
          data-testid="calendar-legend"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-green-600" aria-hidden="true" />
            <span>Open</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E63946]" aria-hidden="true" />
            <span>Cancelled</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-gray-400" aria-hidden="true" />
            <span>Closed</span>
          </span>
        </div>
      </div>

      {/* Mon..Sun Weekday Header */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center text-[11px] sm:text-[12px] font-semibold text-gray-500">
        <div>Mon</div>
        <div>Tue</div>
        <div>Wed</div>
        <div>Thu</div>
        <div>Fri</div>
        <div>Sat</div>
        <div>Sun</div>
      </div>

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {Array.from({ length: leadingBlanks }).map((_, i) => (
          <div key={`blank-${i}`} className="h-14 sm:h-16 rounded-xl bg-gray-50/70" />
        ))}

        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const dayNum = idx + 1;
          const dateKey = buildDateKey(viewYear, viewMonth, dayNum);
          const isOutOfBounds = dateKey < todayIst || dateKey > maxDateIst;
          const isStart = rangeStart === dateKey;
          const isEnd = rangeEnd === dateKey;
          const isInRange =
            Boolean(rangeStart && effectiveEnd) &&
            dateKey > rangeStart! &&
            dateKey < effectiveEnd!;
          const isSelectedEndpoint = isStart || isEnd;

          const dots = MEAL_ORDER.map((mealType) => {
            const slot = slotMap.get(makeSlotKey(dateKey, mealType));
            if (isOutOfBounds || !slot) {
              return { mealType, status: "closed" as const, cls: "bg-gray-300" };
            }
            // IMPORTANT FIX FROM STITCH: Cancelled dot ONLY reflects committed DB cancellation!
            if (slot.isCancelled) {
              return { mealType, status: "cancelled" as const, cls: "bg-[#E63946]" };
            }
            if (slot.isOpen) {
              return { mealType, status: "open" as const, cls: "bg-green-600" };
            }
            return { mealType, status: "closed" as const, cls: "bg-gray-400" };
          });

          let cellStyle =
            "h-14 sm:h-16 rounded-xl p-1.5 sm:p-2 flex flex-col items-start justify-between text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E63946] ";
          if (isOutOfBounds) {
            cellStyle += "bg-gray-100 text-gray-400 cursor-not-allowed";
          } else if (isSelectedEndpoint) {
            cellStyle += "bg-[#C81E2B] text-white font-bold shadow-sm";
          } else if (isInRange) {
            cellStyle += "bg-red-50 border border-[#E63946]/40 text-[#292929] font-semibold";
          } else {
            cellStyle += "bg-white border border-gray-200 text-[#292929] hover:border-[#E63946]";
          }

          return (
            <button
              key={dateKey}
              type="button"
              disabled={isOutOfBounds}
              data-testid={`cal-day-${dateKey}`}
              aria-label={`${dateKey}${isStart ? " (Start)" : isEnd ? " (End)" : ""}`}
              aria-pressed={isSelectedEndpoint || isInRange}
              onClick={() => handleDayClick(dateKey)}
              className={cellStyle}
            >
              <div className="w-full flex items-center justify-between gap-0.5">
                <span className="text-[13px] sm:text-[14px] font-semibold tabular-nums">
                  {dayNum}
                </span>
                {isStart && (
                  <span className="text-[9px] font-bold uppercase tracking-wider hidden sm:inline">
                    Start
                  </span>
                )}
                {!isStart && isEnd && (
                  <span className="text-[9px] font-bold uppercase tracking-wider hidden sm:inline">
                    End
                  </span>
                )}
              </div>
              <div
                className={`inline-flex items-center gap-1 rounded-full ${
                  isSelectedEndpoint ? "bg-white/95 px-1.5 py-0.5" : ""
                }`}
              >
                {dots.map((dot) => (
                  <span
                    key={dot.mealType}
                    data-dot-status={dot.status}
                    className={`w-1.5 h-1.5 rounded-full ${dot.cls}`}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>

      <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col">
          <span className="text-[14px] sm:text-[15px] font-bold text-[#292929] tabular-nums">
            {rangeSummaryText}
          </span>
          <span className="text-[12px] sm:text-[13px] text-gray-500">
            Past dates and dates over 30 days ahead are disabled
          </span>
        </div>
        <button
          type="button"
          disabled={!rangeStart}
          onClick={onShowMeals}
          className="px-5 py-3 rounded-xl bg-[#E63946] hover:bg-[#C81E2B] text-white text-[14px] sm:text-[15px] font-semibold shadow-sm inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed transition"
        >
          <span>Show meals</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
