"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { AnimatePresence, motion } from "motion/react";
import { StudentShell } from "@/components/layout/student-shell";
import { MM_EASE } from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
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

interface SelectedCalendarDay {
  dateKey: string; // YYYY-MM-DD
  label: string;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  expanded: boolean;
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
const MONTH_NAMES_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function buildCalendarDateKey(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

export default function StudentMealsPage() {
  const todayIst = toIstDateString();
  const [todayYear, todayMonth] = todayIst.split("-").map(Number);

  const [rangeDays, setRangeDays] = useState<1 | 7 | 30>(7);
  const [menuDays, setMenuDays] = useState<MenuDayDto[]>([]);
  const [upcomingMeals, setUpcomingMeals] = useState<UpcomingMealDto[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calYear, setCalYear] = useState(todayYear || 2026);
  const [calMonth, setCalMonth] = useState((todayMonth || 12) - 1);
  const [selectedCalDays, setSelectedCalDays] = useState<Record<string, SelectedCalendarDay>>({});
  const [calendarBusy, setCalendarBusy] = useState(false);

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
    try {
      const [menuRes, mealsRes] = await Promise.all([
        fetch(`/api/student/menu?days=${rangeDays}`),
        fetch(`/api/student/meals?days=14`),
      ]);
      if (!menuRes.ok || !mealsRes.ok) {
        const failed = !menuRes.ok ? menuRes : mealsRes;
        const errJson = (await failed.json().catch(() => ({}))) as { error?: { message: string } };
        setError(errJson.error?.message ?? "Unable to load meal schedule right now.");
        return;
      }
      const menuJson = (await menuRes.json()) as { days?: MenuDayDto[] };
      const mealsJson = (await mealsRes.json()) as { meals?: UpcomingMealDto[] };
      setMenuDays(menuJson.days ?? []);
      setUpcomingMeals(mealsJson.meals ?? []);
    } catch {
      setError("Network error while loading your meal schedule.");
    }
  }, [rangeDays]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cancelSingle = async (mealDate: string, meals: MealType[]) => {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/student/cancellations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dates: [mealDate], meals }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Could not cancel.");
      setMessage(`Cancelled ${meals.join(", ")} on ${mealDate}.`);
      await loadData();
    } catch {
      setError("Network error while cancelling meal.");
    }
  };

  const uncancelSingle = async (mealDate: string, mealType: MealType) => {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/student/cancellations/uncancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Could not un-cancel.");
      setMessage(`Restored ${mealType} on ${mealDate}.`);
      await loadData();
    } catch {
      setError("Network error while restoring meal.");
    }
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
    try {
      const res = await fetch("/api/student/cancellations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dates, meals: multiMeals }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        cancelled?: Array<{ mealDate: string }>;
        error?: { message: string };
      };
      if (!res.ok) return setError(json.error?.message ?? "Multi-day cancellation failed.");
      setMessage(`Cancelled ${json.cancelled?.length ?? 0} meal slots.`);
      await loadData();
    } catch {
      setError("Network error while cancelling multi-day meals.");
    }
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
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
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Rating submission failed.");
      setMessage(`Saved your ${ratingScore}/5 rating for today's ${ratingMeal}.`);
      setRatingComment("");
    } catch {
      setError("Network error while submitting meal rating.");
    }
  };

  const toggleCalendarDay = (dayNum: number) => {
    const dateKey = buildCalendarDateKey(calYear, calMonth, dayNum);
    setSelectedCalDays((prev) => {
      const next = { ...prev };
      if (next[dateKey]) {
        delete next[dateKey];
      } else {
        next[dateKey] = {
          dateKey,
          label: `${MONTH_NAMES_SHORT[calMonth]} ${dayNum}, ${calYear}`,
          breakfast: true,
          lunch: true,
          dinner: true,
          expanded: false,
        };
      }
      return next;
    });
  };

  const handleCalendarBatchCancel = async () => {
    const entries = Object.values(selectedCalDays);
    if (entries.length === 0) return;

    setCalendarBusy(true);
    setError(null);
    setMessage(null);
    let totalCancelled = 0;

    try {
      const groups = new Map<string, { dates: string[]; meals: MealType[] }>();
      for (const entry of entries) {
        const meals: MealType[] = [];
        if (entry.breakfast) meals.push(MealType.BREAKFAST);
        if (entry.lunch) meals.push(MealType.LUNCH);
        if (entry.dinner) meals.push(MealType.DINNER);
        if (meals.length === 0) continue;
        const key = meals.join(",");
        const existing = groups.get(key);
        if (existing) {
          existing.dates.push(entry.dateKey);
        } else {
          groups.set(key, { dates: [entry.dateKey], meals });
        }
      }

      if (groups.size === 0) {
        setError("Select at least one meal to cancel.");
        return;
      }

      for (const group of groups.values()) {
        const res = await fetch("/api/student/cancellations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(group),
        });
        const json = (await res.json()) as {
          cancelled?: Array<{ mealDate: string }>;
          error?: { message: string };
        };
        if (!res.ok) {
          setError(json.error?.message ?? "Calendar cancellation failed.");
          return;
        }
        totalCancelled += json.cancelled?.length ?? 0;
      }

      setCalendarOpen(false);
      setSelectedCalDays({});
      setMessage(`Cancelled ${totalCancelled} meal slot(s) from calendar selection.`);
      await loadData();
    } finally {
      setCalendarBusy(false);
    }
  };

  const selectedDayKeys = Object.keys(selectedCalDays).sort();
  const selectedMealTotal = selectedDayKeys.reduce((sum, key) => {
    const d = selectedCalDays[key];
    if (!d) return sum;
    return sum + (d.breakfast ? 1 : 0) + (d.lunch ? 1 : 0) + (d.dinner ? 1 : 0);
  }, 0);

  const firstWeekday = new Date(calYear, calMonth, 1).getDay();
  const daysInCalMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const prevMonthDays = new Date(calYear, calMonth, 0).getDate();
  const trailingDays = (7 - ((firstWeekday + daysInCalMonth) % 7)) % 7;

  const mealStatusMap = new Map(upcomingMeals.map((m) => [`${m.mealDate}:${m.mealType}`, m]));
  const cancelledList = upcomingMeals.filter((m) => m.isCancelled);
  const cancelledSavingsPaise = cancelledList.reduce((acc, m) => acc + m.refundPaise, 0);

  return (
    <StudentShell
      approved
      mobileBg="/images/cancel-mobile-bg.png"
      desktopBg="/images/cancel-desktop-bg.png"
    >
      <RealtimeBridge
        events={[
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "menu.daily_updated",
          "menu.template_updated",
          "menu.cycle_updated",
          "qr.served",
          "refund.paid",
          "subscription.updated",
          "student.suspended",
        ]}
        onEvent={(evt) => {
          if (evt.eventType === "student.suspended") {
            window.location.assign("/pending");
            return;
          }
          void loadData();
        }}
        onResync={() => void loadData()}
      />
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
                aria-expanded={calendarOpen}
                aria-controls="calendar-modal"
                aria-label="Open calendar to cancel multiple days"
                onClick={() => setCalendarOpen(true)}
                className="inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded bg-light-primary text-light-on-primary font-label text-label-md shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98]"
              >
                <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                  calendar_month
                </span>
                <span>Calendar</span>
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

        {/* 12-Column Split: Daily Meals + Range (8 cols) & Cutoff Windows + Rating (4 cols) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
          <div className="lg:col-span-8 flex flex-col gap-gutter-md">
            {/* Multi-Day Range Cancellation Card */}
            <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm">
              <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-sm mb-gutter-md">
                <div>
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Multi-Day Cancellation (Up to 30 Days Ahead)
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    Going home? Cancel a contiguous range or open the Calendar picker above.
                  </p>
                </div>
              </div>

              <form onSubmit={handleMultiDayCancel} className="grid gap-gutter-sm sm:grid-cols-4">
                <div className="flex flex-col gap-gutter-xs">
                  <label className="font-label text-label-md text-light-on-surface">
                    From (IST)
                  </label>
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
          </div>

          {/* Right 4 cols: Cutoff Windows + Quick Meal Feedback */}
          <aside className="lg:col-span-4 flex flex-col gap-gutter-md">
            <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-xs">
              <div className="flex items-center gap-gutter-xs">
                <span
                  className="material-symbols-outlined text-body-lg text-light-primary"
                  aria-hidden="true"
                >
                  schedule
                </span>
                <h2 className="font-label text-label-lg text-light-on-surface">Cutoff Windows</h2>
              </div>
              <ul className="flex flex-col gap-1.5 pt-1 text-light-on-surface-variant font-body text-body-md">
                <li className="flex items-center justify-between">
                  <span>Breakfast</span>
                  <span className="font-mono text-mono-md tabular-nums">4h prior (IST)</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Lunch</span>
                  <span className="font-mono text-mono-md tabular-nums">4h prior (IST)</span>
                </li>
                <li className="flex items-center justify-between">
                  <span>Dinner</span>
                  <span className="font-mono text-mono-md tabular-nums">4h prior (IST)</span>
                </li>
              </ul>
            </section>

            {/* Rate Today's Meal */}
            <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg shadow-sm">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                Rate Today&apos;s Meal
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant mb-gutter-sm">
                Share feedback (1-5 stars) visible in admin reports.
              </p>
              <form onSubmit={handleSubmitRating} className="grid gap-gutter-sm">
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
          </aside>
        </section>

        {/* Stitch Calendar Popup Modal */}
        <AnimatePresence>
          {calendarOpen && (
            <motion.div
              id="calendar-modal"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: MM_EASE }}
              className="fixed inset-0 z-50 flex items-center justify-center p-gutter-lg bg-charcoal/40"
              role="dialog"
              aria-modal="true"
              aria-labelledby="cal-modal-title"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.22, ease: MM_EASE }}
                className="w-full max-w-md bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg shadow-lg flex flex-col gap-gutter-md max-h-[90vh] overflow-y-auto"
              >
              <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                <div className="flex flex-col">
                  <h2
                    id="cal-modal-title"
                    className="font-headline text-headline-sm text-light-on-surface"
                  >
                    Select Days to Cancel
                  </h2>
                  <span className="font-body text-body-md text-light-on-surface-variant">
                    Click multiple dates, then cancel them all directly
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close calendar"
                  onClick={() => setCalendarOpen(false)}
                  className="w-8 h-8 rounded bg-light-surface-subtle border border-light-outline-variant flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low"
                >
                  <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-xs">
                  <select
                    aria-label="Select month"
                    value={calMonth}
                    onChange={(e) => setCalMonth(Number(e.target.value))}
                    className="rounded bg-light-surface-subtle border border-light-outline-variant px-2.5 py-1 font-label text-label-md text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={name} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <div className="inline-flex items-center rounded bg-light-surface-subtle border border-light-outline-variant px-2 py-0.5 gap-1">
                    <button
                      type="button"
                      aria-label="Previous year"
                      onClick={() => setCalYear((y) => Math.max(2020, y - 1))}
                      className="p-0.5 text-light-on-surface-variant hover:text-light-on-surface"
                    >
                      <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                        chevron_left
                      </span>
                    </button>
                    <input
                      type="number"
                      value={calYear}
                      min={2020}
                      max={2035}
                      onChange={(e) => setCalYear(Number(e.target.value) || 2026)}
                      aria-label="Edit year"
                      className="w-14 bg-transparent border-0 p-0 text-center font-mono text-mono-md text-light-on-surface tabular-nums focus:ring-0"
                    />
                    <button
                      type="button"
                      aria-label="Next year"
                      onClick={() => setCalYear((y) => Math.min(2035, y + 1))}
                      className="p-0.5 text-light-on-surface-variant hover:text-light-on-surface"
                    >
                      <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                        chevron_right
                      </span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-gutter-xs">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => {
                      if (calMonth === 0) {
                        setCalMonth(11);
                        setCalYear((y) => Math.max(2020, y - 1));
                      } else {
                        setCalMonth((m) => m - 1);
                      }
                    }}
                    className="w-8 h-8 rounded bg-light-surface-subtle border border-light-outline-variant flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low"
                  >
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      chevron_left
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => {
                      if (calMonth === 11) {
                        setCalMonth(0);
                        setCalYear((y) => Math.min(2035, y + 1));
                      } else {
                        setCalMonth((m) => m + 1);
                      }
                    }}
                    className="w-8 h-8 rounded bg-light-surface-subtle border border-light-outline-variant flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low"
                  >
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      chevron_right
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((wd) => (
                  <span key={wd} className="font-label text-label-sm text-light-on-surface-variant">
                    {wd}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center font-label text-label-md tabular-nums">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <span key={`prev-${i}`} className="py-1.5 text-light-on-surface-variant/50">
                    {prevMonthDays - firstWeekday + 1 + i}
                  </span>
                ))}
                {Array.from({ length: daysInCalMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const key = buildCalendarDateKey(calYear, calMonth, dayNum);
                  const selected = Boolean(selectedCalDays[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleCalendarDay(dayNum)}
                      className={
                        selected
                          ? "py-1.5 rounded bg-light-primary text-light-on-primary shadow-sm"
                          : "py-1.5 rounded text-light-on-surface hover:bg-light-surface-subtle"
                      }
                    >
                      {dayNum}
                    </button>
                  );
                })}
                {Array.from({ length: trailingDays }).map((_, i) => (
                  <span key={`next-${i}`} className="py-1.5 text-light-on-surface-variant/50">
                    {i + 1}
                  </span>
                ))}
              </div>

              {/* Selected Days & Per-Day Meals Checklist */}
              <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
                <span className="font-label text-label-md text-light-on-surface-variant">
                  Selected days &amp; meals
                </span>
                <div className="flex flex-col gap-gutter-xs">
                  {selectedDayKeys.length === 0 ? (
                    <span className="font-body text-body-md text-light-on-surface-variant">
                      Click dates above, then click Meals on any day to customize.
                    </span>
                  ) : (
                    selectedDayKeys.map((key) => {
                      const item = selectedCalDays[key];
                      if (!item) return null;
                      const dayMeals =
                        (item.breakfast ? 1 : 0) + (item.lunch ? 1 : 0) + (item.dinner ? 1 : 0);
                      return (
                        <div
                          key={key}
                          className="rounded bg-light-surface-subtle border border-light-outline-variant p-2.5 flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-label text-label-md text-light-on-surface">
                              {item.label}{" "}
                              <span className="text-light-on-surface-variant">
                                ({dayMeals}/3 meals)
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedCalDays((prev) => {
                                  const existing = prev[key];
                                  if (!existing) return prev;
                                  return {
                                    ...prev,
                                    [key]: { ...existing, expanded: !existing.expanded },
                                  };
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-light-surface border border-light-outline-variant font-label text-label-sm text-light-primary hover:bg-light-primary-soft"
                            >
                              {item.expanded ? "Hide Meals" : "Meals"}
                            </button>
                          </div>
                          {item.expanded && (
                            <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-light-outline-variant">
                              {(
                                [
                                  ["breakfast", "Breakfast"],
                                  ["lunch", "Lunch"],
                                  ["dinner", "Dinner"],
                                ] as const
                              ).map(([field, label]) => (
                                <label
                                  key={field}
                                  className="flex items-center justify-center gap-1.5 py-1 rounded bg-light-surface border border-light-outline-variant font-label text-label-sm text-light-on-surface cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={item[field]}
                                    onChange={(e) =>
                                      setSelectedCalDays((prev) => {
                                        const existing = prev[key];
                                        if (!existing) return prev;
                                        return {
                                          ...prev,
                                          [key]: { ...existing, [field]: e.target.checked },
                                        };
                                      })
                                    }
                                    className="rounded border-light-outline text-light-primary focus:ring-light-primary"
                                  />
                                  <span>{label}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
                <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
                  {selectedDayKeys.length === 0
                    ? "0 days selected"
                    : `${selectedDayKeys.length} ${selectedDayKeys.length === 1 ? "day" : "days"} · ${selectedMealTotal} ${selectedMealTotal === 1 ? "meal" : "meals"}`}
                </span>
                <button
                  type="button"
                  disabled={selectedDayKeys.length === 0 || calendarBusy}
                  onClick={() => void handleCalendarBatchCancel()}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2 rounded bg-light-primary text-light-on-primary font-label text-label-md shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98] disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                    event_busy
                  </span>
                  <span>
                    {calendarBusy
                      ? "Cancelling..."
                      : selectedDayKeys.length > 0
                        ? `Cancel (${selectedMealTotal})`
                        : "Cancel Selected"}
                  </span>
                </button>
              </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </StudentShell>
  );
}
