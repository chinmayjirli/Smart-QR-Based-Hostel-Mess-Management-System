import { PlanType } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/repositories/plan.repository", () => ({
  planRepository: {
    findByType: vi.fn(async () => null),
    upsertPlan: vi.fn(async (data: Record<string, unknown>) => ({ id: "plan_1", ...data })),
  },
}));

vi.mock("@/repositories/settings.repository", () => ({
  settingsRepository: {
    upsertMealSetting: vi.fn(async (data: Record<string, unknown>) => ({ id: "ms_1", ...data })),
  },
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async () => ({ id: "audit_1" })),
  },
}));

vi.mock("@/services/realtime.service", () => ({
  commitAndEmitRealtimeEvents: vi.fn(async () => []),
}));

import { updateMealSettings, updatePlan } from "../settings.service";

describe("settings.service", () => {
  it("keeps MONTHLY plan duration fixed at 30 days and stores integer paise", async () => {
    const plan = await updatePlan({
      adminUserId: "admin_1",
      type: PlanType.MONTHLY,
      name: "Monthly Plan",
      durationDays: 99,
      feePaise: 320000,
      graceDays: 5,
      isActive: true,
      ipAddress: "127.0.0.1",
    });
    expect(plan.durationDays).toBe(30);
    expect(plan.feePaise).toBe(320000);
  });

  it("enforces next-day IST effectiveFrom for meal setting updates", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 IST
    await expect(
      updateMealSettings({
        adminUserId: "admin_1",
        effectiveFrom: "2026-12-04",
        breakfastStartMin: 450,
        breakfastEndMin: 630,
        lunchStartMin: 750,
        lunchEndMin: 900,
        dinnerStartMin: 1200,
        dinnerEndMin: 1290,
        cutoffMinutesBefore: 240,
        guestCutoffMinutesBefore: 120,
        maxGuestsPerHostPerMeal: 3,
        refundValuePaise: 4000,
        guestMealFeePaise: 6000,
        ipAddress: "127.0.0.1",
        now,
      })
    ).rejects.toThrow(/next IST day/i);

    const updated = await updateMealSettings({
      adminUserId: "admin_1",
      effectiveFrom: "2026-12-05",
      breakfastStartMin: 450,
      breakfastEndMin: 630,
      lunchStartMin: 750,
      lunchEndMin: 900,
      dinnerStartMin: 1200,
      dinnerEndMin: 1290,
      cutoffMinutesBefore: 240,
      guestCutoffMinutesBefore: 120,
      maxGuestsPerHostPerMeal: 3,
      refundValuePaise: 4000,
      guestMealFeePaise: 6000,
      ipAddress: "127.0.0.1",
      now,
    });
    expect(updated.effectiveFrom).toBe("2026-12-05");
  });
});
