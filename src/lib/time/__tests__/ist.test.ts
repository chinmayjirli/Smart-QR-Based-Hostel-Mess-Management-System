import { describe, expect, it } from "vitest";
import {
  addIstDays,
  diffIstDays,
  formatIstDateTime,
  formatIstMinutes,
  getIstDayOfWeek,
  getMealCutoffUtc,
  getMealWindowUtc,
  isStrictlyBefore,
  istDateTimeToUtcDate,
  nowIst,
  parseIstDateParts,
  toIstDateString,
  toIstMinutesOfDay,
} from "../ist";

describe("IST time utilities", () => {
  it("converts UTC instants across IST midnight boundary accurately", () => {
    // 2026-03-31 18:29:59.999 UTC = 2026-03-31 23:59:59.999 IST
    const beforeIstMidnight = new Date("2026-03-31T18:29:59.999Z");
    expect(toIstDateString(beforeIstMidnight)).toBe("2026-03-31");
    expect(toIstMinutesOfDay(beforeIstMidnight)).toBe(23 * 60 + 59);

    // 2026-03-31 18:30:00.000 UTC = 2026-04-01 00:00:00.000 IST
    const atIstMidnight = new Date("2026-03-31T18:30:00.000Z");
    expect(toIstDateString(atIstMidnight)).toBe("2026-04-01");
    expect(toIstMinutesOfDay(atIstMidnight)).toBe(0);
  });

  it("converts IST date + minutes to UTC Date accurately", () => {
    // 2026-12-04 03:30 IST = 2026-12-03 22:00 UTC
    const utc = istDateTimeToUtcDate("2026-12-04", 3 * 60 + 30);
    expect(utc.toISOString()).toBe("2026-12-03T22:00:00.000Z");
  });

  it("computes meal cut-offs and enforces strictly-before boundary", () => {
    // Breakfast at 07:30 IST (450m), cut-off 4h (240m) before = 03:30 IST (210m)
    const cutoff = getMealCutoffUtc("2026-12-04", 450, 240);
    expect(cutoff.toISOString()).toBe("2026-12-03T22:00:00.000Z");

    const oneMsBefore = new Date(cutoff.getTime() - 1);
    const exactCutoff = new Date(cutoff.getTime());
    const oneMsAfter = new Date(cutoff.getTime() + 1);

    expect(isStrictlyBefore(oneMsBefore, cutoff)).toBe(true);
    expect(isStrictlyBefore(exactCutoff, cutoff)).toBe(false);
    expect(isStrictlyBefore(oneMsAfter, cutoff)).toBe(false);
  });

  it("computes meal windows and handles negative cutoffs crossing midnight", () => {
    const window = getMealWindowUtc("2026-12-04", 20 * 60, 21 * 60 + 30);
    expect(window.start.toISOString()).toBe("2026-12-04T14:30:00.000Z");
    expect(window.end.toISOString()).toBe("2026-12-04T16:00:00.000Z");

    // Hypothetical 01:00 AM meal with 4h cutoff -> 21:00 PM previous IST day
    const prevDayCutoff = getMealCutoffUtc("2026-12-04", 60, 240);
    expect(toIstDateString(prevDayCutoff)).toBe("2026-12-03");
    expect(toIstMinutesOfDay(prevDayCutoff)).toBe(21 * 60);
  });

  it("adds and diffs IST calendar dates including leap years", () => {
    expect(addIstDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addIstDays("2024-02-29", 1)).toBe("2024-03-01");
    expect(addIstDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(diffIstDays("2026-12-01", "2026-12-31")).toBe(30);
    expect(diffIstDays("2026-12-10", "2026-12-05")).toBe(-5);
  });

  it("rejects invalid dates and formats human strings", () => {
    expect(() => parseIstDateParts("2026-02-30")).toThrow();
    expect(() => parseIstDateParts("04-12-2026")).toThrow();
    expect(formatIstMinutes(450)).toBe("7:30 AM");
    expect(formatIstMinutes(750)).toBe("12:30 PM");
    expect(formatIstMinutes(0)).toBe("12:00 AM");
    expect(formatIstMinutes(1200)).toBe("8:00 PM");
    expect(getIstDayOfWeek("2026-12-04")).toBe(5); // Friday
    const snap = nowIst(new Date("2026-12-04T07:00:00.000Z"));
    expect(snap.istDate).toBe("2026-12-04");
    expect(snap.minutesOfDay).toBe(12 * 60 + 30);
    expect(formatIstDateTime(snap.utc)).toContain("IST");
  });
});
