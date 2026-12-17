import { MealType } from "@prisma/client";
import { addIstDays, diffIstDays, getIstDayOfWeek } from "@/lib/time/ist";

export type ViewMode = "day" | "week" | "calendar";

export interface MenuMealEntryDto {
  mealType: MealType;
  source: string;
  dishes: string[];
  isPublished: boolean;
  isMealClosed: boolean;
  closedReason: string | null;
}

export interface MenuDayDto {
  mealDate: string;
  dayName?: string;
  meals: MenuMealEntryDto[];
}

export interface UpcomingMealDto {
  mealDate: string;
  mealType: MealType;
  cutoffUtc: string;
  windowStartUtc?: string;
  windowEndUtc?: string;
  isCancelled: boolean;
  refundPaise: number;
  estimatedRefundPaise?: number;
  isMealClosed?: boolean;
  closedReason?: string | null;
  planCoversDate?: boolean;
}

export interface MealsWorkspaceMeta {
  todayIst: string;
  serverTimeMs: number;
  refundPerMealPaise: number;
  refundBalancePaise: number;
  feePaidCapPaise: number;
  platesSavedThisMonth: number;
  cutoffMinutesBefore: number;
  canCancelPlan: boolean;
  demoBypassCutoff: boolean;
}

export interface ExplicitMealSlot {
  mealDate: string;
  mealType: MealType;
}

export interface CancelledSlotOutcome extends ExplicitMealSlot {
  refundPaise: number;
}

export interface FailedSlotOutcome extends ExplicitMealSlot {
  code: string;
  message: string;
}

export interface HydratedMealSlot {
  key: string;
  mealDate: string;
  mealType: MealType;
  dishes: string[];
  isPublished: boolean;
  isMealClosed: boolean;
  closedReason: string | null;
  isCancelled: boolean;
  refundPaise: number;
  estimatedRefundPaise: number;
  planCoversDate: boolean;
  cutoffUtc: string;
  windowStartUtc: string | null;
  remainingMs: number;
  isCutoffPassed: boolean;
  isLastHour: boolean;
  isOpen: boolean;
}

export const MEAL_LABELS: Record<MealType, string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  DINNER: "Dinner",
};

export const MEAL_DEFAULT_TIMES: Record<MealType, string> = {
  BREAKFAST: "7:30 AM",
  LUNCH: "12:30 PM",
  DINNER: "8:00 PM",
};

export const MEAL_ORDER: MealType[] = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];

export function makeSlotKey(mealDate: string, mealType: MealType): string {
  return `${mealDate}:${mealType}`;
}

export function parseSlotKey(key: string): ExplicitMealSlot {
  const [mealDate, mealType] = key.split(":");
  return {
    mealDate: mealDate ?? "",
    mealType: (mealType as MealType) ?? MealType.BREAKFAST,
  };
}

/**
 * Formats an IST "YYYY-MM-DD" date into a friendly heading like "Thu, 17 Dec".
 */
export function formatIstShortDate(istDate: string): string {
  const [y, m, d] = istDate.split("-").map(Number);
  if (!y || !m || !d) return istDate;
  const date = new Date(Date.UTC(y, m - 1, d, 6, 0, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

/**
 * Formats IST date with year for calendar summary: "18 Dec 2026".
 */
export function formatIstDayMonth(istDate: string): string {
  const [y, m, d] = istDate.split("-").map(Number);
  if (!y || !m || !d) return istDate;
  const date = new Date(Date.UTC(y, m - 1, d, 6, 0, 0));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function computeCutoffBadge(
  cutoffUtcIso: string,
  nowMs: number,
  demoBypassCutoff = false
): {
  remainingMs: number;
  isExpired: boolean;
  isLastHour: boolean;
  label: string;
  progressRatio: number;
} {
  const cutoffMs = new Date(cutoffUtcIso).getTime();
  const rawRemaining = cutoffMs - nowMs;
  const remainingMs = Number.isFinite(rawRemaining) ? rawRemaining : 0;

  if (!demoBypassCutoff && remainingMs <= 0) {
    return {
      remainingMs: 0,
      isExpired: true,
      isLastHour: false,
      label: "Cut-off passed",
      progressRatio: 0,
    };
  }

  if (demoBypassCutoff && remainingMs <= 0) {
    return {
      remainingMs: 60 * 60 * 1000,
      isExpired: false,
      isLastHour: false,
      label: "Demo open",
      progressRatio: 0.75,
    };
  }

  const ONE_HOUR_MS = 60 * 60 * 1000;
  const FIVE_HOURS_MS = 5 * ONE_HOUR_MS;
  const isLastHour = remainingMs <= ONE_HOUR_MS;
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;

  let label: string;
  if (remainingMs < 60_000) {
    label = `${Math.max(1, Math.ceil(remainingMs / 1000))}s left`;
  } else if (days >= 1) {
    label = `${days}d ${remHours}h left`;
  } else if (hours >= 1) {
    label = `${hours}h ${String(mins).padStart(2, "0")}m left`;
  } else {
    label = `${mins}m left`;
  }

  const progressRatio = Math.max(0.08, Math.min(1, remainingMs / FIVE_HOURS_MS));
  return { remainingMs, isExpired: false, isLastHour, label, progressRatio };
}

/**
 * Resolves a local dish photo path under /images/dishes/ for known dishes,
 * or returns null for unknown / unpublished menus so a clean local fallback card is shown.
 */
export function resolveMealCardPhoto(
  dishes: string[],
  mealLabel: string
): { src: string; alt: string } | null {
  for (const dish of dishes) {
    const lower = dish.trim().toLowerCase();
    if (!lower) continue;
    if (lower.includes("dosa") || lower.includes("uttapam")) {
      return { src: "/images/dishes/dosa.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (lower.includes("idli") || lower.includes("vada")) {
      return { src: "/images/dishes/idli.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("upma") ||
      lower.includes("pongal") ||
      lower.includes("poha") ||
      lower.includes("avalakki") ||
      lower.includes("khichdi") ||
      lower.includes("peanuts")
    ) {
      return { src: "/images/dishes/poha-upma.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("chapati") ||
      lower.includes("paratha") ||
      lower.includes("poori") ||
      lower.includes("papad")
    ) {
      return { src: "/images/dishes/chapati.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("pulao") ||
      lower.includes("biryani") ||
      lower.includes("rice") ||
      lower.includes("bath")
    ) {
      return { src: "/images/dishes/pulao-rice.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("sambar") ||
      lower.includes("rasam") ||
      lower.includes("dal") ||
      lower.includes("pappu")
    ) {
      return { src: "/images/dishes/sambar-dal.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("raita") ||
      lower.includes("curd") ||
      lower.includes("buttermilk") ||
      lower.includes("chutney") ||
      lower.includes("banana") ||
      lower.includes("sweet")
    ) {
      return { src: "/images/dishes/raita-curd.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
    if (
      lower.includes("sagu") ||
      lower.includes("palya") ||
      lower.includes("kurma") ||
      lower.includes("chana") ||
      lower.includes("paneer") ||
      lower.includes("masala") ||
      lower.includes("fry") ||
      lower.includes("curry") ||
      lower.includes("sabzi") ||
      lower.includes("aloo") ||
      lower.includes("brinjal") ||
      lower.includes("beans") ||
      lower.includes("cabbage") ||
      lower.includes("beetroot") ||
      lower.includes("potato") ||
      lower.includes("tomato") ||
      lower.includes("kootu")
    ) {
      return { src: "/images/dishes/sabzi-curry.webp", alt: `${mealLabel}: ${dishes.join(", ")}` };
    }
  }
  return null;
}

/**
 * Returns [startDate, endDate] (IST "YYYY-MM-DD") for upcoming Saturday..Sunday within the 30-day window.
 */
export function getUpcomingWeekendRangeIst(todayIst: string): { start: string; end: string } {
  const dow = getIstDayOfWeek(todayIst); // 0=Sun..6=Sat
  if (dow === 6) {
    return { start: todayIst, end: addIstDays(todayIst, 1) };
  }
  if (dow === 0) {
    return { start: todayIst, end: todayIst };
  }
  const daysToSat = 6 - dow;
  const sat = addIstDays(todayIst, daysToSat);
  const sun = addIstDays(sat, 1);
  return { start: sat, end: sun };
}

export function shouldConfirmBeforeSwipeCancel(remainingMs: number): boolean {
  return remainingMs > 0 && remainingMs <= 60 * 60 * 1000;
}

export function enumerateIstDateRange(startDate: string, endDate: string, maxDays = 31): string[] {
  if (!startDate || !endDate || endDate < startDate) return [];
  const diff = diffIstDays(startDate, endDate);
  if (diff < 0) return [];
  const dates: string[] = [];
  for (let i = 0; i <= diff && dates.length < maxDays; i++) {
    dates.push(addIstDays(startDate, i));
  }
  return dates;
}
