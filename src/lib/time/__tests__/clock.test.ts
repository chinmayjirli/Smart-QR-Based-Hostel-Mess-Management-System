import { describe, expect, it } from "vitest";
import { createFixedClock, resolveNow, systemClock } from "@/lib/time/clock";

describe("Clock provider", () => {
  it("returns current time for systemClock and deterministic time for createFixedClock", () => {
    const before = Date.now();
    const sys = systemClock.now().getTime();
    const after = Date.now();
    expect(sys).toBeGreaterThanOrEqual(before);
    expect(sys).toBeLessThanOrEqual(after);

    const fixed = createFixedClock("2026-11-15T08:30:00.000Z");
    expect(fixed.now().toISOString()).toBe("2026-11-15T08:30:00.000Z");
    expect(resolveNow(fixed).toISOString()).toBe("2026-11-15T08:30:00.000Z");

    const explicit = new Date("2026-12-01T00:00:00.000Z");
    expect(resolveNow(fixed, explicit).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});
