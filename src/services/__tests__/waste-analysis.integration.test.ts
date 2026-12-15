import { MealType, Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/security/crypto";
import {
  getWasteAnalytics,
  recordMealWasteLog,
  updateMealWasteLog,
} from "@/services/waste-analysis.service";

async function resetDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "meal_waste_logs",
      "audit_log",
      "users"
    RESTART IDENTITY CASCADE;
  `);
}

describe("Food-Waste Recording & Analytics Real-PostgreSQL Integration (Phase 6)", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("persists waste logs, enforces unique date+meal, records audited corrections, and computes real baseline deltas", async () => {
    const pwHash = await hashPassword("Pass1234!");
    const admin = await prisma.user.create({
      data: {
        email: "admin-waste@test.edu",
        name: "Admin Waste",
        passwordHash: pwHash,
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });

    const d1 = await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-01",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 90,
      leftoverFoodKg: 4,
      comparablePreparedKg: 40,
      ingredientWastage: [{ ingredientName: "Rice", wastedQuantity: 1.5, unit: "kg" }],
    });

    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-02",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 94,
      leftoverFoodKg: 6,
      comparablePreparedKg: 60,
    });

    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-03",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 98,
      leftoverFoodKg: 2,
      comparablePreparedKg: 40,
    });

    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-04",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 95,
      leftoverFoodKg: 3,
      comparablePreparedKg: 60,
      ingredientWastage: [{ ingredientName: "Rice", wastedQuantity: 500, unit: "g" }],
    });

    // Duplicate slot fails
    await expect(
      recordMealWasteLog({
        actorId: admin.id,
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: "2026-12-01",
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 90,
        leftoverFoodKg: 1,
      })
    ).rejects.toThrow(/already exists/i);

    // Correct d1 with documented reason
    const corrected = await updateMealWasteLog({
      id: d1.id,
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      leftoverFoodKg: 4,
      notes: "Confirmed container weight",
      correctionReason: "Verified kitchen weigh-in log",
    });
    expect(corrected.revisionCount).toBe(2);

    const { analytics } = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });

    expect(analytics.hasSufficientTrendData).toBe(true);
    expect(analytics.totals.totalLeftoverFoodKg).toBe(15);
    expect(analytics.totals.weightWastePercentage).toBe(7.5);
    expect(analytics.historicalComparison.hasComparableBaseline).toBe(true);
    expect(analytics.historicalComparison.baselineWastePercentage).toBe(10);
    expect(analytics.historicalComparison.currentWastePercentage).toBe(5);
    expect(analytics.historicalComparison.changePercentagePoints).toBe(-5);
    expect(analytics.ingredientBreakdown[0]).toMatchObject({
      ingredientName: "Rice",
      totalQuantity: 2,
      unit: "kg",
      displayTotal: "2 kg",
    });

    const auditActions = (
      await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } })
    ).map((a) => a.action);
    expect(auditActions).toContain("MEAL_WASTE_RECORDED");
    expect(auditActions).toContain("MEAL_WASTE_UPDATED");
  });

  it("includes zero-leftover rows with positive prepared weight and excludes rows missing comparablePreparedKg in PostgreSQL analytics", async () => {
    const pwHash = await hashPassword("Pass1234!");
    const admin = await prisma.user.create({
      data: {
        email: "admin-zero-waste@test.edu",
        name: "Admin Zero Waste",
        passwordHash: pwHash,
        role: Role.ADMIN,
        isActive: true,
        emailVerifiedAt: new Date(),
      },
    });

    // Mixed: 0 kg / 10 kg + 2 kg / 20 kg => 2 / 30 = 6.67%, plus missing comparablePreparedKg (5 kg) excluded from %
    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-01",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 100,
      leftoverFoodKg: 0,
      comparablePreparedKg: 10,
    });

    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-02",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 90,
      leftoverFoodKg: 2,
      comparablePreparedKg: 20,
    });

    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-03",
      mealType: MealType.LUNCH,
      preparedServings: 90,
      servedServings: 70,
      leftoverFoodKg: 5,
      comparablePreparedKg: null,
    });

    const mixedResult = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });

    expect(mixedResult.analytics.range.loggedMealSlots).toBe(3);
    expect(mixedResult.analytics.range.unloggedMealSlots).toBe(12);
    expect(mixedResult.analytics.range.zeroLeftoverSlots).toBe(1);
    expect(mixedResult.analytics.totals.totalLeftoverFoodKg).toBe(7);
    expect(mixedResult.analytics.totals.comparableWeightSampleCount).toBe(2);
    expect(mixedResult.analytics.totals.comparableLeftoverFoodKg).toBe(2);
    expect(mixedResult.analytics.totals.comparablePreparedFoodKg).toBe(30);
    expect(mixedResult.analytics.totals.weightWastePercentage).toBe(6.67);
    expect(mixedResult.analytics.totals.wastePercentageUnavailableReason).toBeNull();

    // All-zero leftover with positive prepared weight => 0%
    await prisma.mealWasteLog.deleteMany({});
    await recordMealWasteLog({
      actorId: admin.id,
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-01",
      mealType: MealType.DINNER,
      preparedServings: 80,
      servedServings: 80,
      leftoverFoodKg: 0,
      comparablePreparedKg: 15,
    });

    const allZeroResult = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-02",
    });
    expect(allZeroResult.analytics.totals.weightWastePercentage).toBe(0);
    expect(allZeroResult.analytics.totals.comparableWeightSampleCount).toBe(1);
    expect(allZeroResult.analytics.totals.comparablePreparedFoodKg).toBe(15);
    expect(allZeroResult.analytics.range.zeroLeftoverSlots).toBe(1);
  });
});
