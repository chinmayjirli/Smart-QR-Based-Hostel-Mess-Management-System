import { MealType } from "@prisma/client";
import { addIstDays, formatIstMinutes, toIstDateString, toIstMinutesOfDay } from "@/lib/time/ist";

export interface MealWindowConfig {
  mealType: MealType;
  startMin: number;
  endMin: number;
}

export const DEFAULT_MEAL_WINDOWS: readonly MealWindowConfig[] = [
  { mealType: MealType.BREAKFAST, startMin: 450, endMin: 630 }, // 7:30 AM – 10:30 AM IST
  { mealType: MealType.LUNCH, startMin: 750, endMin: 900 }, // 12:30 PM – 3:00 PM IST
  { mealType: MealType.DINNER, startMin: 1200, endMin: 1290 }, // 8:00 PM – 9:30 PM IST
];

export interface ResolvedMealTarget {
  meal: MealType;
  mealDate: string;
  todayIst: string;
  label: string;
  timing: string;
  startTimeLabel: string;
  isActiveNow: boolean;
  isTomorrow: boolean;
  progressPct: number | null;
  periodKey: string;
}

function getWindowForMeal(
  windows: readonly MealWindowConfig[],
  mealType: MealType
): MealWindowConfig {
  return (
    windows.find((w) => w.mealType === mealType) ??
    DEFAULT_MEAL_WINDOWS.find((w) => w.mealType === mealType)!
  );
}

/**
 * Extracts today's IST minute windows from server-supplied meal schedules when available.
 */
export function buildMealWindowsFromSchedules(
  meals: Array<{
    mealDate: string;
    mealType: MealType;
    windowStartUtc?: string;
    windowEndUtc?: string;
  }>,
  todayIst: string
): MealWindowConfig[] {
  const todayMeals = meals.filter((m) => m.mealDate === todayIst && m.windowStartUtc && m.windowEndUtc);
  if (todayMeals.length === 0) {
    return [...DEFAULT_MEAL_WINDOWS];
  }

  return DEFAULT_MEAL_WINDOWS.map((fallback) => {
    const match = todayMeals.find((m) => m.mealType === fallback.mealType);
    if (!match?.windowStartUtc || !match.windowEndUtc) return fallback;
    const startMin = toIstMinutesOfDay(new Date(match.windowStartUtc));
    const endMin = toIstMinutesOfDay(new Date(match.windowEndUtc));
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
      return fallback;
    }
    return { mealType: fallback.mealType, startMin, endMin };
  });
}

function formatMealTitle(meal: MealType): string {
  return meal.charAt(0) + meal.slice(1).toLowerCase();
}

/**
 * Single authoritative IST meal-state resolver shared across Hero, QR Pass, Meal Service, and Menu.
 * Never depends on visitor device timezone.
 */
export function resolveCurrentMealTarget(
  now: Date = new Date(),
  windows: readonly MealWindowConfig[] = DEFAULT_MEAL_WINDOWS
): ResolvedMealTarget {
  const todayIst = toIstDateString(now);
  const mins = toIstMinutesOfDay(now);

  const breakfast = getWindowForMeal(windows, MealType.BREAKFAST);
  const lunch = getWindowForMeal(windows, MealType.LUNCH);
  const dinner = getWindowForMeal(windows, MealType.DINNER);

  const ordered = [breakfast, lunch, dinner];

  // 1. Check if any meal window is active right now
  for (const w of ordered) {
    if (mins >= w.startMin && mins <= w.endMin) {
      const span = Math.max(1, w.endMin - w.startMin);
      const progressPct = Math.min(100, Math.max(0, Math.round(((mins - w.startMin) / span) * 100)));
      const mealName = formatMealTitle(w.mealType);
      return {
        meal: w.mealType,
        mealDate: todayIst,
        todayIst,
        label: `${mealName} Active`,
        timing: `${formatIstMinutes(w.startMin)} – ${formatIstMinutes(w.endMin)} IST`,
        startTimeLabel: `${formatIstMinutes(w.startMin)} IST`,
        isActiveNow: true,
        isTomorrow: false,
        progressPct,
        periodKey: `${todayIst}:${w.mealType}:ACTIVE`,
      };
    }
  }

  // 2. Check upcoming meal later today
  for (const w of ordered) {
    if (mins < w.startMin) {
      const mealName = formatMealTitle(w.mealType);
      return {
        meal: w.mealType,
        mealDate: todayIst,
        todayIst,
        label: `Next: ${mealName}`,
        timing: `${formatIstMinutes(w.startMin)} – ${formatIstMinutes(w.endMin)} IST`,
        startTimeLabel: `${formatIstMinutes(w.startMin)} IST`,
        isActiveNow: false,
        isTomorrow: false,
        progressPct: null,
        periodKey: `${todayIst}:${w.mealType}:NEXT`,
      };
    }
  }

  // 3. After dinner ends -> rollover to Tomorrow's Breakfast
  const tomorrowIst = addIstDays(todayIst, 1);
  const startTimeLabel = `${formatIstMinutes(breakfast.startMin)} IST`;
  return {
    meal: MealType.BREAKFAST,
    mealDate: tomorrowIst,
    todayIst,
    label: "Next: Tomorrow's Breakfast",
    timing: startTimeLabel,
    startTimeLabel,
    isActiveNow: false,
    isTomorrow: true,
    progressPct: null,
    periodKey: `${tomorrowIst}:${MealType.BREAKFAST}:NEXT`,
  };
}

/**
 * Formats live IST date + 12h clock strictly under Asia/Kolkata regardless of browser locale TZ.
 */
export function formatLiveIstClock(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(date);
}
