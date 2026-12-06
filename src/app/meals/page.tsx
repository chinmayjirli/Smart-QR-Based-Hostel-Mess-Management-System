"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { formatInr } from "@/lib/money/paise";
import { addIstDays, formatIstDateTime, toIstDateString } from "@/lib/time/ist";

interface MenuDayDto {
  mealDate: string;
  meals: Array<{
    mealType: MealType;
    source: string;
    dishes: string[];
    isPublished: boolean;
    isMealClosed: boolean;
    closedReason: string | null;
  }>;
}

interface UpcomingMealDto {
  mealDate: string;
  mealType: MealType;
  cutoffUtc: string;
  isCancelled: boolean;
  refundPaise: number;
}

const MEAL_ICONS: Record<MealType, string> = {
  BREAKFAST: "bakery_dining",
  LUNCH: "lunch_dining",
  DINNER: "dinner_dining",
};

export default function StudentMealsPage() {
  const [rangeDays, setRangeDays] = useState<1 | 7 | 30>(7);
  const [menuDays, setMenuDays] = useState<MenuDayDto[]>([]);
  const [upcomingMeals, setUpcomingMeals] = useState<UpcomingMealDto[]>([]);
  const [showCalendarRange, setShowCalendarRange] = useState(false);
  const [multiFrom, setMultiFrom] = useState(() => addIstDays(toIstDateString(), 1));
  const [multiTo, setMultiTo] = useState(() => addIstDays(toIstDateString(), 3));
  const [multiMeals, setMultiMeals] = useState<MealType[]>([
    MealType.BREAKFAST,
    MealType.LUNCH,
    MealType.DINNER,
  ]);
  const [ratingMeal, setRatingMeal] = useState<MealType>(MealType.LUNCH);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [menuRes, mealsRes] = await Promise.all([
      fetch(`/api/student/menu?days=${rangeDays}`),
      fetch(`/api/student/meals?days=14`),
    ]);
    const menuJson = (await menuRes.json()) as { days?: MenuDayDto[] };
    const mealsJson = (await mealsRes.json()) as { meals?: UpcomingMealDto[] };
    setMenuDays(menuJson.days ?? []);
    setUpcomingMeals(mealsJson.meals ?? []);
  }, [rangeDays]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cancelSingle = async (mealDate: string, meals: MealType[]) => {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/cancellations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dates: [mealDate], meals }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not cancel.");
    setMessage(`Cancelled ${meals.join(", ")} on ${mealDate}.`);
    await loadData();
  };

  const uncancelSingle = async (mealDate: string, mealType: MealType) => {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/cancellations/uncancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mealDate, mealType }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Could not un-cancel.");
    setMessage(`Restored ${mealType} on ${mealDate}.`);
    await loadData();
  };

  const handleMultiDayCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const dates: string[] = [];
    let cur = multiFrom;
    while (cur <= multiTo && dates.length < 31) {
      dates.push(cur);
      cur = addIstDays(cur, 1);
    }
    const res = await fetch("/api/student/cancellations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dates, meals: multiMeals }),
    });
    const json = (await res.json()) as {
      cancelled?: Array<{ mealDate: string }>;
      error?: { message: string };
    };
    if (!res.ok) return setError(json.error?.message ?? "Multi-day cancellation failed.");
    setMessage(`Cancelled ${json.cancelled?.length ?? 0} meal slots.`);
    await loadData();
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/student/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mealDate: toIstDateString(),
        mealType: ratingMeal,
        score: ratingScore,
        comment: ratingComment || undefined,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Rating submission failed.");
    setMessage(`Saved your ${ratingScore}/5 rating for today's ${ratingMeal}.`);
    setRatingComment("");
  };

  const mealStatusMap = new Map(upcomingMeals.map((m) => [`${m.mealDate}:${m.mealType}`, m]));
  const cancelledList = upcomingMeals.filter((m) => m.isCancelled);
  const cancelledSavingsPaise = cancelledList.reduce((acc, m) => acc + m.refundPaise, 0);

  return (
    <StudentShell
      approved
      mobileBg="/images/cancel-mobile-bg.png"
      desktopBg="/images/cancel-desktop-bg.png"
    >
      <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg">
        {/* Hero Header */}
        <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md animate-surface-enter">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                <span className="lg:hidden">Cancel Meals</span>
                <span className="hidden lg:inline">Cancel Upcoming Meals</span>
              </h1>
              <p className="font-body text-body-md lg:text-body-lg text-light-on-surface-variant">
                Cancel strictly before the 4-hour IST cutoff to reduce waste and earn refund credit.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-gutter-xs">
              <span className="font-label text-label-md px-3 py-1.5 rounded-full bg-light-primary-soft text-light-on-primary-soft tabular-nums">
                {cancelledList.length} Cancelled
              </span>
              <span className="font-mono text-mono-md px-3 py-1.5 rounded-full bg-light-success-container text-light-on-success-container tabular-nums">
                {formatInr(cancelledSavingsPaise)} saved
              </span>
              <button
                type="button"
                aria-expanded={showCalendarRange}
                onClick={() => setShowCalendarRange((v) => !v)}
                className="inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-md shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98]"
              >
                <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                  calendar_month
                </span>
                <span>Calendar Range</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
            <span className="font-label text-label-md text-light-on-surface-variant">
              View Window
            </span>
            <div className="inline-flex rounded bg-light-surface-subtle p-1 border border-light-outline-variant gap-1">
              {([1, 7, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setRangeDays(d)}
                  className={
                    rangeDays === d
                      ? "px-3 py-1 rounded bg-light-primary text-light-on-primary font-label text-label-md shadow-sm"
                      : "px-3 py-1 rounded text-light-on-surface-variant font-label text-label-md hover:bg-light-surface"
                  }
                >
                  {d === 1 ? "Today" : d === 7 ? "Week" : "Month (30d)"}
                </button>
              ))}
            </div>
          </div>
        </section>

        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        {/* Multi-Day Range Cancellation Card */}
        <section
          className={`bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm ${
            showCalendarRange ? "ring-2 ring-light-primary/25" : ""
          }`}
        >
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm mb-gutter-md">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                Multi-Day Cancellation (Up to 30 Days Ahead)
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Going home? Cancel several future dates at once.
              </p>
            </div>
          </div>

          <form onSubmit={handleMultiDayCancel} className="grid gap-gutter-sm sm:grid-cols-4">
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-light-on-surface">From (IST)</label>
              <input
                type="date"
                value={multiFrom}
                onChange={(e) => setMultiFrom(e.target.value)}
                required
                className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline font-mono text-mono-md text-light-on-surface tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label className="font-label text-label-md text-light-on-surface">To (IST)</label>
              <input
                type="date"
                value={multiTo}
                onChange={(e) => setMultiTo(e.target.value)}
                required
                className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline font-mono text-mono-md text-light-on-surface tabular-nums"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-4 text-xs font-label">
              {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => (
                <label key={m} className="flex items-center gap-1.5 text-light-on-surface">
                  <input
                    type="checkbox"
                    checked={multiMeals.includes(m)}
                    onChange={(e) =>
                      setMultiMeals((prev) =>
                        e.target.checked ? [...prev, m] : prev.filter((x) => x !== m)
                      )
                    }
                    className="h-4 w-4 rounded border-light-outline text-light-primary focus:ring-light-primary"
                  />
                  {m}
                </label>
              ))}
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full px-4 py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition"
              >
                Cancel Selected Range
              </button>
            </div>
          </form>
        </section>

        {/* Daily Meal Cards */}
        <div className="grid gap-gutter-md">
          {menuDays.map((day) => (
            <article
              key={day.mealDate}
              className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
            >
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                <h2 className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                  {day.mealDate} (IST)
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    cancelSingle(day.mealDate, [
                      MealType.BREAKFAST,
                      MealType.LUNCH,
                      MealType.DINNER,
                    ])
                  }
                  className="px-3 py-1.5 rounded border border-light-outline-variant bg-light-surface-subtle font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition"
                >
                  Cancel Whole Day
                </button>
              </div>

              <div className="grid gap-gutter-sm sm:grid-cols-3">
                {day.meals.map((meal) => {
                  const status = mealStatusMap.get(`${day.mealDate}:${meal.mealType}`);
                  const isCancelled = Boolean(status?.isCancelled);
                  return (
                    <div
                      key={meal.mealType}
                      className={`rounded-md border p-gutter-md flex flex-col justify-between gap-gutter-sm ${
                        meal.isMealClosed
                          ? "bg-light-surface-container border-light-outline"
                          : isCancelled
                            ? "bg-light-warning-container border-light-warning"
                            : "bg-light-surface-subtle border-light-outline-variant"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-on-surface">
                            <span
                              className="material-symbols-outlined text-body-md text-light-primary"
                              aria-hidden="true"
                            >
                              {MEAL_ICONS[meal.mealType]}
                            </span>
                            {meal.mealType}
                          </span>
                          {meal.isMealClosed ? (
                            <span className="px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-sm">
                              Closed
                            </span>
                          ) : isCancelled ? (
                            <span className="px-2 py-0.5 rounded-full bg-light-warning text-light-on-warning font-label text-label-sm tabular-nums">
                              Cancelled (+{formatInr(status?.refundPaise ?? 0)})
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-light-surface border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm">
                              {meal.source}
                            </span>
                          )}
                        </div>

                        <p className="font-body text-body-md text-light-on-surface-variant">
                          {meal.isMealClosed
                            ? `Meal closed: ${meal.closedReason ?? "Admin closure"}`
                            : meal.isPublished
                              ? meal.dishes.join(", ")
                              : "menu not published"}
                        </p>

                        {status && (
                          <p className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                            Cut-off: {formatIstDateTime(new Date(status.cutoffUtc))}
                          </p>
                        )}
                      </div>

                      {!meal.isMealClosed && (
                        <div className="pt-1">
                          {isCancelled ? (
                            <button
                              type="button"
                              onClick={() => uncancelSingle(day.mealDate, meal.mealType)}
                              className="w-full px-3 py-1.5 rounded bg-light-surface border border-light-outline font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition"
                            >
                              Un-cancel
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => cancelSingle(day.mealDate, [meal.mealType])}
                              className="w-full px-3 py-1.5 rounded bg-light-primary-soft text-light-on-primary-soft font-label text-label-md hover:bg-light-error-container transition"
                            >
                              Cancel {meal.mealType}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>

        {/* Rate Today's Meal */}
        <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            Rate Today&apos;s Meal
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant mb-gutter-sm">
            Share feedback (1-5 stars) visible in admin reports.
          </p>
          <form onSubmit={handleSubmitRating} className="grid gap-gutter-sm sm:grid-cols-4">
            <select
              className="h-10 rounded border border-light-outline bg-light-surface px-3 font-body text-body-md"
              value={ratingMeal}
              onChange={(e) => setRatingMeal(e.target.value as MealType)}
            >
              <option value={MealType.BREAKFAST}>Breakfast</option>
              <option value={MealType.LUNCH}>Lunch</option>
              <option value={MealType.DINNER}>Dinner</option>
            </select>
            <select
              className="h-10 rounded border border-light-outline bg-light-surface px-3 font-body text-body-md"
              value={ratingScore}
              onChange={(e) => setRatingScore(Number(e.target.value))}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} Star{n > 1 ? "s" : ""}
                </option>
              ))}
            </select>
            <input
              placeholder="Optional comment..."
              value={ratingComment}
              onChange={(e) => setRatingComment(e.target.value)}
              className="h-10 rounded border border-light-outline bg-light-surface px-3 font-body text-body-md"
            />
            <button
              type="submit"
              className="h-10 rounded bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition"
            >
              Submit Rating
            </button>
          </form>
        </section>
      </div>
    </StudentShell>
  );
}
