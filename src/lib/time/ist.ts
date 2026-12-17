export const IST_OFFSET_MINUTES = 330; // +05:30
export const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

const IST_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates and parses an IST date string ("YYYY-MM-DD").
 */
export function parseIstDateParts(istDate: string): { year: number; month: number; day: number } {
  const match = IST_DATE_REGEX.exec(istDate);
  if (!match) {
    throw new Error(`Invalid IST date format: "${istDate}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: "${istDate}".`);
  }

  return { year, month, day };
}

/**
 * Formats a UTC Date instant into an IST calendar date string ("YYYY-MM-DD").
 */
export function toIstDateString(date: Date = new Date()): string {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(istShifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns the minute of day (0..1439) in IST for a given UTC Date instant.
 */
export function toIstMinutesOfDay(date: Date = new Date()): number {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  return istShifted.getUTCHours() * 60 + istShifted.getUTCMinutes();
}

/**
 * Returns the current IST snapshot for a given Date instant (default: now).
 */
export function nowIst(now: Date = new Date()): {
  utc: Date;
  istDate: string;
  minutesOfDay: number;
} {
  return {
    utc: now,
    istDate: toIstDateString(now),
    minutesOfDay: toIstMinutesOfDay(now),
  };
}

/**
 * Converts an IST calendar date ("YYYY-MM-DD") and minute offset from 00:00 IST
 * into an exact UTC Date instant. Supports negative or >=1440 offsets cleanly.
 */
export function istDateTimeToUtcDate(istDate: string, minutesFromMidnightIst = 0): Date {
  const { year, month, day } = parseIstDateParts(istDate);
  const istMidnightAsUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const utcMs = istMidnightAsUtcMs - IST_OFFSET_MS + minutesFromMidnightIst * 60 * 1000;
  return new Date(utcMs);
}

/**
 * Adds `days` (positive, zero, or negative) to an IST calendar date ("YYYY-MM-DD").
 * Safe because IST has no Daylight Saving Time.
 */
export function addIstDays(istDate: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new Error(`days must be an integer, got ${days}`);
  }
  const { year, month, day } = parseIstDateParts(istDate);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns whole-day difference (toIstDate - fromIstDate).
 * Positive if `toIstDate` is after `fromIstDate`.
 */
export function diffIstDays(fromIstDate: string, toIstDate: string): number {
  const from = parseIstDateParts(fromIstDate);
  const to = parseIstDateParts(toIstDate);
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * Strict boundary check: returns true ONLY when `now` is strictly before `target`.
 * At exact equality (`now.getTime() === target.getTime()`), returns false.
 */
export function isStrictlyBefore(now: Date, target: Date): boolean {
  return now.getTime() < target.getTime();
}

/**
 * Computes the UTC Date instant of a meal cut-off in IST.
 */
export function getMealCutoffUtc(
  istDate: string,
  mealStartMinutes: number,
  cutoffMinutesBefore: number
): Date {
  return istDateTimeToUtcDate(istDate, mealStartMinutes - cutoffMinutesBefore);
}

/**
 * Computes the UTC start and end instants for a meal window on an IST date.
 */
export function getMealWindowUtc(
  istDate: string,
  startMinutes: number,
  endMinutes: number
): { start: Date; end: Date } {
  return {
    start: istDateTimeToUtcDate(istDate, startMinutes),
    end: istDateTimeToUtcDate(istDate, endMinutes),
  };
}

/**
 * Formats minutes from midnight (0..1439) into "7:30 AM" / "8:00 PM".
 */
export function formatIstMinutes(minutesOfDay: number): string {
  const normalized = ((minutesOfDay % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, "0")} ${period}`;
}

/**
 * Formats a Date instant in IST for human display (e.g. "04 Dec 2026, 12:30 PM IST").
 */
export function formatIstDateTime(date: Date): string {
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

/**
 * Returns the day of week (0 = Sunday .. 6 = Saturday) for an IST date string.
 */
export function getIstDayOfWeek(istDate: string): number {
  const { year, month, day } = parseIstDateParts(istDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * Selects the current or next upcoming meal (IST) based on default serving end times
 * (Breakfast <= 10:30, Lunch <= 15:00, Dinner <= 21:30, otherwise next day's Breakfast).
 */
export function getDefaultQrMealTarget(now: Date = new Date()): {
  mealDate: string;
  mealType: "BREAKFAST" | "LUNCH" | "DINNER";
} {
  const istDate = toIstDateString(now);
  const mins = toIstMinutesOfDay(now);
  if (mins <= 630) return { mealDate: istDate, mealType: "BREAKFAST" };
  if (mins <= 900) return { mealDate: istDate, mealType: "LUNCH" };
  if (mins <= 1290) return { mealDate: istDate, mealType: "DINNER" };
  return { mealDate: addIstDays(istDate, 1), mealType: "BREAKFAST" };
}

/**
 * Returns inclusive IST month bounds ("YYYY-MM-01" .. "YYYY-MM-<lastDay>") for a given date.
 */
export function getIstMonthBounds(now: Date = new Date()): {
  monthStartIst: string;
  monthEndIst: string;
  monthLabel: string;
} {
  const todayIst = toIstDateString(now);
  const { year, month } = parseIstDateParts(todayIst);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  const monthLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "long",
    year: "numeric",
  }).format(now);
  return {
    monthStartIst: `${year}-${mm}-01`,
    monthEndIst: `${year}-${mm}-${String(daysInMonth).padStart(2, "0")}`,
    monthLabel,
  };
}
