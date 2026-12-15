import { MealType, Prisma, Role } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BadRequestError, ConflictError, ForbiddenError } from "@/lib/errors";

interface MockWasteRow {
  id: string;
  mealDate: string;
  mealType: MealType;
  preparedServings: number;
  servedServings: number;
  servedExceedsPreparedException: string | null;
  leftoverFoodKg: number;
  comparablePreparedKg: number | null;
  ingredientWastageJson: unknown;
  notes: string | null;
  revisionCount: number;
  recordedById: string;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const { wasteStore, auditCalls } = vi.hoisted(() => ({
  wasteStore: new Map<string, MockWasteRow>(),
  auditCalls: [] as Array<Record<string, unknown>>,
}));

let wasteSeq = 1;

vi.mock("@/lib/db/prisma", () => {
  const tx = {
    mealWasteLog: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { id?: string; mealDate_mealType?: { mealDate: string; mealType: MealType } };
        }) => {
          if (where.id) return wasteStore.get(where.id) ?? null;
          if (where.mealDate_mealType) {
            return (
              Array.from(wasteStore.values()).find(
                (r) =>
                  r.mealDate === where.mealDate_mealType!.mealDate &&
                  r.mealType === where.mealDate_mealType!.mealType
              ) ?? null
            );
          }
          return null;
        }
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: { mealDate?: { gte?: string; lte?: string } };
        } = {}) => {
          return Array.from(wasteStore.values())
            .filter((r) => {
              if (where?.mealDate?.gte && r.mealDate < where.mealDate.gte) return false;
              if (where?.mealDate?.lte && r.mealDate > where.mealDate.lte) return false;
              return true;
            })
            .sort((a, b) => a.mealDate.localeCompare(b.mealDate));
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `waste_${wasteSeq++}`;
        const now = new Date();
        const row: MockWasteRow = {
          id,
          mealDate: data.mealDate as string,
          mealType: data.mealType as MealType,
          preparedServings: data.preparedServings as number,
          servedServings: data.servedServings as number,
          servedExceedsPreparedException:
            (data.servedExceedsPreparedException as string | null) ?? null,
          leftoverFoodKg: data.leftoverFoodKg as number,
          comparablePreparedKg: (data.comparablePreparedKg as number | null) ?? null,
          ingredientWastageJson:
            data.ingredientWastageJson === Prisma.JsonNull ? null : data.ingredientWastageJson,
          notes: (data.notes as string | null) ?? null,
          revisionCount: (data.revisionCount as number) ?? 1,
          recordedById: data.recordedById as string,
          updatedById: null,
          createdAt: now,
          updatedAt: now,
        };
        wasteStore.set(id, row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const cur = wasteStore.get(where.id)!;
          const next: MockWasteRow = {
            ...cur,
            ...(data.preparedServings !== undefined
              ? { preparedServings: data.preparedServings as number }
              : {}),
            ...(data.servedServings !== undefined
              ? { servedServings: data.servedServings as number }
              : {}),
            ...(data.servedExceedsPreparedException !== undefined
              ? {
                  servedExceedsPreparedException:
                    data.servedExceedsPreparedException as string | null,
                }
              : {}),
            ...(data.leftoverFoodKg !== undefined
              ? { leftoverFoodKg: data.leftoverFoodKg as number }
              : {}),
            ...(data.comparablePreparedKg !== undefined
              ? { comparablePreparedKg: data.comparablePreparedKg as number | null }
              : {}),
            ...(data.ingredientWastageJson !== undefined
              ? {
                  ingredientWastageJson:
                    data.ingredientWastageJson === Prisma.JsonNull
                      ? null
                      : data.ingredientWastageJson,
                }
              : {}),
            ...(data.notes !== undefined ? { notes: data.notes as string | null } : {}),
            revisionCount: (data.revisionCount as number) ?? cur.revisionCount + 1,
            updatedById: (data.updatedById as string) ?? cur.updatedById,
            updatedAt: new Date(),
          };
          wasteStore.set(cur.id, next);
          return next;
        }
      ),
    },
    auditLog: {
      findMany: vi.fn(async () => auditCalls),
    },
  };

  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
  };
});

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async (entry: Record<string, unknown>) => {
      auditCalls.push(entry);
      return { id: `audit_${auditCalls.length}` };
    }),
  },
}));

import {
  calculateWeightWastePercentage,
  explainWasteAnalyticsWithAi,
  getWasteAnalytics,
  INSUFFICIENT_WASTE_DATA_MESSAGE,
  recordMealWasteLog,
  updateMealWasteLog,
} from "../waste-analysis.service";

describe("waste-analysis.service (Phase 6 recording & deterministic analytics)", () => {
  beforeEach(() => {
    wasteStore.clear();
    auditCalls.length = 0;
  });

  it("enforces admin-only RBAC, rejects invalid counts/weights, and handles zero leftovers & duplicates", async () => {
    await expect(
      recordMealWasteLog({
        actorId: "stu-1",
        actorRole: Role.STUDENT,
        ipAddress: "127.0.0.1",
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 95,
        leftoverFoodKg: 2,
      })
    ).rejects.toThrow(ForbiddenError);

    // Invalid: served > prepared without exception reason
    await expect(
      recordMealWasteLog({
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        preparedServings: 90,
        servedServings: 95,
        leftoverFoodKg: 0,
      })
    ).rejects.toThrow(/documented exception reason/i);

    // Invalid: negative or NaN leftover weight
    for (const badKg of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        recordMealWasteLog({
          actorId: "admin-1",
          actorRole: Role.ADMIN,
          ipAddress: "127.0.0.1",
          mealDate: "2026-12-10",
          mealType: MealType.LUNCH,
          preparedServings: 100,
          servedServings: 90,
          leftoverFoodKg: badKg,
        })
      ).rejects.toThrow();
    }

    // Valid zero-leftover measurement succeeds
    const created = await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-10",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 100,
      leftoverFoodKg: 0,
      comparablePreparedKg: 45,
      notes: "Zero leftover lunch",
    });
    expect(created.leftoverFoodKg).toBe(0);
    expect(created.revisionCount).toBe(1);

    // Duplicate (mealDate, mealType) rejected
    await expect(
      recordMealWasteLog({
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: "2026-12-10",
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 95,
        leftoverFoodKg: 1.5,
      })
    ).rejects.toThrow(ConflictError);
  });

  it("requires documented correction reason on updates and logs immutable before/after audit snapshots", async () => {
    const created = await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-11",
      mealType: MealType.DINNER,
      preparedServings: 120,
      servedServings: 110,
      leftoverFoodKg: 4.5,
    });

    await expect(
      updateMealWasteLog({
        id: created.id,
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        leftoverFoodKg: 3.5,
        correctionReason: "",
      })
    ).rejects.toThrow();

    const updated = await updateMealWasteLog({
      id: created.id,
      actorId: "admin-2",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      leftoverFoodKg: 3.5,
      comparablePreparedKg: 35,
      correctionReason: "Weighed steel vessel tare weight accurately",
    });

    expect(updated.revisionCount).toBe(2);
    expect(updated.leftoverFoodKg).toBe(3.5);
    expect(auditCalls.map((a) => a.action)).toEqual([
      "MEAL_WASTE_RECORDED",
      "MEAL_WASTE_UPDATED",
    ]);
    expect((auditCalls[1]?.beforeJson as Record<string, unknown>).leftoverFoodKg).toBe(4.5);
    expect((auditCalls[1]?.afterJson as Record<string, unknown>).correctionReason).toBe(
      "Weighed steel vessel tare weight accurately"
    );
  });

  it("reports insufficient data honestly and calculates percentages & baseline deltas strictly from comparable measurements", async () => {
    expect(calculateWeightWastePercentage(4.5, 45)).toBe(10);
    expect(calculateWeightWastePercentage(4.5, null)).toBeNull();
    expect(calculateWeightWastePercentage(4.5, 0)).toBeNull();

    // Seed 2 logs only -> below MIN_WASTE_TREND_SAMPLES (3)
    await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-01",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 90,
      leftoverFoodKg: 5,
      comparablePreparedKg: null,
    });
    await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-02",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 100,
      leftoverFoodKg: 0,
      comparablePreparedKg: null,
    });

    const insufficient = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(insufficient.analytics.hasSufficientTrendData).toBe(false);
    expect(insufficient.analytics.statusMessage).toBe(INSUFFICIENT_WASTE_DATA_MESSAGE);
    expect(insufficient.analytics.totals.weightWastePercentage).toBeNull();
    expect(insufficient.analytics.range.zeroLeftoverSlots).toBe(1);
    expect(insufficient.analytics.range.unloggedMealSlots).toBe(13);

    const explainInsufficient = await explainWasteAnalyticsWithAi(
      {
        adminUserId: "admin-1",
        actorRole: Role.ADMIN,
        startDate: "2026-12-01",
        endDate: "2026-12-05",
      },
      { skipRateLimit: true }
    );
    expect(explainInsufficient.explanationAvailable).toBe(false);
    expect(explainInsufficient.message).toBe(INSUFFICIENT_WASTE_DATA_MESSAGE);

    // Clear and seed 4 comparable weight logs (2 baseline at 10%, 2 recent at 5%) -> exact -5.00 pp change
    wasteStore.clear();
    const entries = [
      { mealDate: "2026-12-01", leftoverFoodKg: 4, comparablePreparedKg: 40 },
      { mealDate: "2026-12-02", leftoverFoodKg: 6, comparablePreparedKg: 60 }, // baseline: 10 / 100 = 10%
      { mealDate: "2026-12-03", leftoverFoodKg: 2, comparablePreparedKg: 40 },
      { mealDate: "2026-12-04", leftoverFoodKg: 3, comparablePreparedKg: 60 }, // current: 5 / 100 = 5%
    ];
    for (const e of entries) {
      await recordMealWasteLog({
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: e.mealDate,
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 92,
        leftoverFoodKg: e.leftoverFoodKg,
        comparablePreparedKg: e.comparablePreparedKg,
        ingredientWastage: [{ ingredientName: "Rice", wastedQuantity: 500, unit: "g" }],
      });
    }

    const sufficient = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(sufficient.analytics.hasSufficientTrendData).toBe(true);
    expect(sufficient.analytics.totals.weightWastePercentage).toBe(7.5);
    expect(sufficient.analytics.historicalComparison.hasComparableBaseline).toBe(true);
    expect(sufficient.analytics.historicalComparison.baselineWastePercentage).toBe(10);
    expect(sufficient.analytics.historicalComparison.currentWastePercentage).toBe(5);
    expect(sufficient.analytics.historicalComparison.changePercentagePoints).toBe(-5);
    expect(sufficient.analytics.ingredientBreakdown[0]).toMatchObject({
      ingredientName: "Rice",
      totalQuantity: 2,
      unit: "kg",
      displayTotal: "2 kg",
    });

    // Reject invalid range
    await expect(
      getWasteAnalytics({ startDate: "2026-12-10", endDate: "2026-12-01" })
    ).rejects.toThrow(BadRequestError);
  });

  it("includes valid zero-leftover records with positive comparable prepared weight in percentage calculations", async () => {
    expect(calculateWeightWastePercentage(0, 10)).toBe(0);
    expect(calculateWeightWastePercentage(0, null)).toBeNull();
    expect(calculateWeightWastePercentage(0, 0)).toBeNull();

    // 1. Single zero-leftover record with positive comparable prepared weight
    await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-01",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 100,
      leftoverFoodKg: 0,
      comparablePreparedKg: 10,
    });

    const singleZero = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(singleZero.analytics.range.loggedMealSlots).toBe(1);
    expect(singleZero.analytics.range.unloggedMealSlots).toBe(14);
    expect(singleZero.analytics.range.zeroLeftoverSlots).toBe(1);
    expect(singleZero.analytics.totals.comparableWeightSampleCount).toBe(1);
    expect(singleZero.analytics.totals.comparableLeftoverFoodKg).toBe(0);
    expect(singleZero.analytics.totals.comparablePreparedFoodKg).toBe(10);
    expect(singleZero.analytics.totals.weightWastePercentage).toBe(0);
    expect(singleZero.analytics.totals.wastePercentageUnavailableReason).toBeNull();
    expect(
      singleZero.analytics.byMealType.find((m) => m.mealType === MealType.LUNCH)
        ?.weightWastePercentage
    ).toBe(0);

    // 2. Mixture of zero and non-zero leftover records (10 kg + 20 kg prepared, 0 kg + 2 kg leftover => 6.67%)
    await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-02",
      mealType: MealType.LUNCH,
      preparedServings: 100,
      servedServings: 90,
      leftoverFoodKg: 2,
      comparablePreparedKg: 20,
    });

    const mixed = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(mixed.analytics.range.zeroLeftoverSlots).toBe(1);
    expect(mixed.analytics.totals.comparableWeightSampleCount).toBe(2);
    expect(mixed.analytics.totals.comparableLeftoverFoodKg).toBe(2);
    expect(mixed.analytics.totals.comparablePreparedFoodKg).toBe(30);
    expect(mixed.analytics.totals.weightWastePercentage).toBe(6.67);
    expect(
      mixed.analytics.byMealType.find((m) => m.mealType === MealType.LUNCH)
        ?.weightWastePercentage
    ).toBe(6.67);

    // 3. Record with missing comparablePreparedKg is excluded from numerator and denominator
    await recordMealWasteLog({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      mealDate: "2026-12-03",
      mealType: MealType.LUNCH,
      preparedServings: 80,
      servedServings: 60,
      leftoverFoodKg: 5,
      comparablePreparedKg: null,
    });

    const mixedWithMissing = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(mixedWithMissing.analytics.range.loggedMealSlots).toBe(3);
    expect(mixedWithMissing.analytics.range.unloggedMealSlots).toBe(12);
    expect(mixedWithMissing.analytics.range.zeroLeftoverSlots).toBe(1);
    expect(mixedWithMissing.analytics.totals.totalLeftoverFoodKg).toBe(7);
    expect(mixedWithMissing.analytics.totals.comparableWeightSampleCount).toBe(2);
    expect(mixedWithMissing.analytics.totals.comparableLeftoverFoodKg).toBe(2);
    expect(mixedWithMissing.analytics.totals.comparablePreparedFoodKg).toBe(30);
    expect(mixedWithMissing.analytics.totals.weightWastePercentage).toBe(6.67);

    // 4. All records having zero leftover and positive prepared weight => 0% overall and in baseline comparison
    wasteStore.clear();
    for (const [date, prep] of [
      ["2026-12-01", 10],
      ["2026-12-02", 15],
      ["2026-12-03", 25],
      ["2026-12-04", 30],
    ] as const) {
      await recordMealWasteLog({
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: date,
        mealType: MealType.DINNER,
        preparedServings: 100,
        servedServings: 100,
        leftoverFoodKg: 0,
        comparablePreparedKg: prep,
      });
    }

    const allZero = await getWasteAnalytics({
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    });
    expect(allZero.analytics.hasSufficientTrendData).toBe(true);
    expect(allZero.analytics.range.zeroLeftoverSlots).toBe(4);
    expect(allZero.analytics.range.unloggedMealSlots).toBe(11);
    expect(allZero.analytics.totals.comparableWeightSampleCount).toBe(4);
    expect(allZero.analytics.totals.comparableLeftoverFoodKg).toBe(0);
    expect(allZero.analytics.totals.comparablePreparedFoodKg).toBe(80);
    expect(allZero.analytics.totals.weightWastePercentage).toBe(0);
    expect(allZero.analytics.totals.wastePercentageUnavailableReason).toBeNull();
    expect(allZero.analytics.historicalComparison.hasComparableBaseline).toBe(true);
    expect(allZero.analytics.historicalComparison.baselineWastePercentage).toBe(0);
    expect(allZero.analytics.historicalComparison.currentWastePercentage).toBe(0);
    expect(allZero.analytics.historicalComparison.changePercentagePoints).toBe(0);
  });

  it("falls back automatically to NVIDIA emergency provider when Gemini fails during waste explanation", async () => {
    for (const [date, leftover] of [
      ["2026-12-01", 2],
      ["2026-12-02", 3],
      ["2026-12-03", 1],
    ] as const) {
      await recordMealWasteLog({
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
        mealDate: date,
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 95,
        leftoverFoodKg: leftover,
        comparablePreparedKg: 40,
      });
    }

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Gemini quota exceeded", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: "Leftover weight across 3 comparable lunch logs totaled 6 kg.",
                    observations: ["Lunch leftovers averaged 2 kg per recorded slot."],
                    suggestions: ["Review batch sizing for days exceeding 2.5 kg leftover."],
                    caveats: "AI summary of deterministic metrics across 3 logged slots.",
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    try {
      const explained = await explainWasteAnalyticsWithAi(
        {
          adminUserId: "admin-1",
          actorRole: Role.ADMIN,
          startDate: "2026-12-01",
          endDate: "2026-12-05",
        },
        {
          skipRateLimit: true,
          env: {
            NODE_ENV: "test",
            GEMINI_API_KEY: "AIza-test-gemini-key-123456",
            GEMINI_MODEL: "gemini-3-flash-preview",
            NVIDIA_ENABLED: "true",
            NVIDIA_API_KEY: "nvapi-test-nvidia-key-123456",
            NVIDIA_MODEL: "qwen/qwen4-35b-a3b",
          },
        }
      );

      expect(explained.explanationAvailable).toBe(true);
      expect(explained.provider).toBe("NVIDIA");
      expect(explained.model).toBe("qwen/qwen4-35b-a3b");
      expect(explained.explanation?.summary).toContain("6 kg");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
