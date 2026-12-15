import { MealType, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { getConfiguredGeminiModel } from "@/lib/ai/gemini-provider";
import { callNvidiaJsonCompletion, isNvidiaProviderConfigured } from "@/lib/ai/nvidia-provider";
import { extractJsonFromModelText, isValidConfiguredSecret } from "@/lib/ai/provider";
import { prisma } from "@/lib/db/prisma";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from "@/lib/errors";
import {
  RECIPE_ALLOWED_UNITS,
  type RecipeUnit,
  convertRecipeQuantity,
  normalizeRecipeKey,
} from "@/lib/recipes/validation";
import { enforceAdminAiRateLimit } from "@/lib/security/rate-limit";
import { addIstDays, diffIstDays, toIstDateString } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";

export const INSUFFICIENT_WASTE_DATA_MESSAGE = "Insufficient data for food-waste analysis.";
export const MIN_WASTE_TREND_SAMPLES = 3;
export const MIN_COMPARISON_PERIOD_SAMPLES = 2;

export const ingredientWastageItemSchema = z.object({
  ingredientName: z.string().trim().min(1).max(80),
  wastedQuantity: z
    .number({ invalid_type_error: "Wasted quantity must be a finite number." })
    .finite()
    .positive("Wasted quantity must be greater than zero.")
    .max(50000),
  unit: z.enum(RECIPE_ALLOWED_UNITS),
});

export type IngredientWastageItem = z.infer<typeof ingredientWastageItemSchema>;

const baseWasteSchema = z.object({
  mealDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "mealDate must be YYYY-MM-DD."),
  mealType: z.nativeEnum(MealType),
  preparedServings: z
    .number({ invalid_type_error: "Prepared servings must be an integer." })
    .int("Prepared servings must be an integer.")
    .min(0, "Prepared servings cannot be negative.")
    .max(50000),
  servedServings: z
    .number({ invalid_type_error: "Served servings must be an integer." })
    .int("Served servings must be an integer.")
    .min(0, "Served servings cannot be negative.")
    .max(50000),
  servedExceedsPreparedException: z.string().trim().max(300).optional().nullable(),
  leftoverFoodKg: z
    .number({ invalid_type_error: "Leftover food weight must be a finite number." })
    .finite("Leftover food weight must be finite.")
    .min(0, "Leftover food weight cannot be negative.")
    .max(10000),
  comparablePreparedKg: z
    .number({ invalid_type_error: "Comparable prepared weight must be a finite number." })
    .finite("Comparable prepared weight must be finite.")
    .positive("Comparable prepared weight must be greater than zero.")
    .max(20000)
    .optional()
    .nullable(),
  ingredientWastage: z.array(ingredientWastageItemSchema).max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

function validateCrossFieldWasteRules(
  data: {
    preparedServings?: number;
    servedServings?: number;
    servedExceedsPreparedException?: string | null;
    leftoverFoodKg?: number;
    comparablePreparedKg?: number | null;
    ingredientWastage?: IngredientWastageItem[] | null;
  },
  ctx: z.RefinementCtx
) {
  if (
    typeof data.servedServings === "number" &&
    typeof data.preparedServings === "number" &&
    data.servedServings > data.preparedServings
  ) {
    const exc = data.servedExceedsPreparedException?.trim() ?? "";
    if (exc.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["servedExceedsPreparedException"],
        message:
          "Served servings exceed prepared servings; provide a documented exception reason (minimum 5 characters).",
      });
    }
  }

  if (
    typeof data.comparablePreparedKg === "number" &&
    typeof data.leftoverFoodKg === "number" &&
    data.leftoverFoodKg > data.comparablePreparedKg
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["leftoverFoodKg"],
      message: "Leftover food weight cannot exceed comparable prepared food weight.",
    });
  }

  if (data.ingredientWastage && data.ingredientWastage.length > 0) {
    const seen = new Set<string>();
    data.ingredientWastage.forEach((item, index) => {
      const key = normalizeRecipeKey(item.ingredientName).normalized;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ingredientWastage", index, "ingredientName"],
          message: `Duplicate ingredient "${item.ingredientName}" in wastage list.`,
        });
      }
      seen.add(key);
    });
  }
}

export const wasteLogCreateSchema = baseWasteSchema.superRefine(validateCrossFieldWasteRules);

export const wasteLogUpdateSchema = z
  .object({
    preparedServings: baseWasteSchema.shape.preparedServings.optional(),
    servedServings: baseWasteSchema.shape.servedServings.optional(),
    servedExceedsPreparedException: baseWasteSchema.shape.servedExceedsPreparedException,
    leftoverFoodKg: baseWasteSchema.shape.leftoverFoodKg.optional(),
    comparablePreparedKg: baseWasteSchema.shape.comparablePreparedKg,
    ingredientWastage: baseWasteSchema.shape.ingredientWastage,
    notes: baseWasteSchema.shape.notes,
    correctionReason: z
      .string()
      .trim()
      .min(3, "Correction reason (minimum 3 characters) is required when updating historical records.")
      .max(300),
  })
  .superRefine(validateCrossFieldWasteRules);

function assertAdminRole(role: Role) {
  if (role !== Role.ADMIN) {
    throw new ForbiddenError("Only administrators can record or inspect food-waste analytics.");
  }
}

export function calculateWeightWastePercentage(
  leftoverFoodKg: number,
  comparablePreparedKg: number | null | undefined
): number | null {
  if (
    comparablePreparedKg === null ||
    comparablePreparedKg === undefined ||
    !Number.isFinite(comparablePreparedKg) ||
    comparablePreparedKg <= 0 ||
    !Number.isFinite(leftoverFoodKg) ||
    leftoverFoodKg < 0
  ) {
    return null;
  }
  return Number(((leftoverFoodKg / comparablePreparedKg) * 100).toFixed(2));
}

export async function recordMealWasteLog(input: {
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  mealDate: string;
  mealType: MealType;
  preparedServings: number;
  servedServings: number;
  servedExceedsPreparedException?: string | null;
  leftoverFoodKg: number;
  comparablePreparedKg?: number | null;
  ingredientWastage?: IngredientWastageItem[] | null;
  notes?: string | null;
}) {
  assertAdminRole(input.actorRole);
  const parsed = wasteLogCreateSchema.parse({
    mealDate: input.mealDate,
    mealType: input.mealType,
    preparedServings: input.preparedServings,
    servedServings: input.servedServings,
    servedExceedsPreparedException: input.servedExceedsPreparedException ?? null,
    leftoverFoodKg: input.leftoverFoodKg,
    comparablePreparedKg: input.comparablePreparedKg ?? null,
    ingredientWastage: input.ingredientWastage ?? null,
    notes: input.notes ?? null,
  });

  const existing = await prisma.mealWasteLog.findUnique({
    where: { mealDate_mealType: { mealDate: parsed.mealDate, mealType: parsed.mealType } },
  });
  if (existing) {
    throw new ConflictError(
      `A food-waste record already exists for ${parsed.mealDate} (${parsed.mealType}). Update the existing record to preserve correction history.`,
      "DUPLICATE_WASTE_RECORD"
    );
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.mealWasteLog.create({
      data: {
        mealDate: parsed.mealDate,
        mealType: parsed.mealType,
        preparedServings: parsed.preparedServings,
        servedServings: parsed.servedServings,
        servedExceedsPreparedException:
          parsed.servedServings > parsed.preparedServings
            ? (parsed.servedExceedsPreparedException?.trim() ?? null)
            : null,
        leftoverFoodKg: Number(parsed.leftoverFoodKg.toFixed(3)),
        comparablePreparedKg:
          parsed.comparablePreparedKg !== null && parsed.comparablePreparedKg !== undefined
            ? Number(parsed.comparablePreparedKg.toFixed(3))
            : null,
        ingredientWastageJson:
          parsed.ingredientWastage && parsed.ingredientWastage.length > 0
            ? (parsed.ingredientWastage as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        notes: parsed.notes ?? null,
        revisionCount: 1,
        recordedById: input.actorId,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "MEAL_WASTE_RECORDED",
        targetType: "MealWasteLog",
        targetId: created.id,
        afterJson: {
          mealDate: created.mealDate,
          mealType: created.mealType,
          preparedServings: created.preparedServings,
          servedServings: created.servedServings,
          servedExceedsPreparedException: created.servedExceedsPreparedException,
          leftoverFoodKg: created.leftoverFoodKg,
          comparablePreparedKg: created.comparablePreparedKg,
          revisionCount: created.revisionCount,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return created;
  });
}

export async function updateMealWasteLog(input: {
  id: string;
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  preparedServings?: number;
  servedServings?: number;
  servedExceedsPreparedException?: string | null;
  leftoverFoodKg?: number;
  comparablePreparedKg?: number | null;
  ingredientWastage?: IngredientWastageItem[] | null;
  notes?: string | null;
  correctionReason: string;
}) {
  assertAdminRole(input.actorRole);

  const existing = await prisma.mealWasteLog.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new NotFoundError("Food-waste record not found.");
  }

  const mergedPrepared = input.preparedServings ?? existing.preparedServings;
  const mergedServed = input.servedServings ?? existing.servedServings;
  const mergedException =
    input.servedExceedsPreparedException !== undefined
      ? input.servedExceedsPreparedException
      : existing.servedExceedsPreparedException;
  const mergedLeftover = input.leftoverFoodKg ?? existing.leftoverFoodKg;
  const mergedComparable =
    input.comparablePreparedKg !== undefined
      ? input.comparablePreparedKg
      : existing.comparablePreparedKg;

  const parsed = wasteLogUpdateSchema.parse({
    preparedServings: mergedPrepared,
    servedServings: mergedServed,
    servedExceedsPreparedException: mergedException,
    leftoverFoodKg: mergedLeftover,
    comparablePreparedKg: mergedComparable,
    ingredientWastage: input.ingredientWastage,
    notes: input.notes,
    correctionReason: input.correctionReason,
  });

  return prisma.$transaction(async (tx) => {
    const nextRevision = existing.revisionCount + 1;
    const updated = await tx.mealWasteLog.update({
      where: { id: existing.id },
      data: {
        preparedServings: mergedPrepared,
        servedServings: mergedServed,
        servedExceedsPreparedException:
          mergedServed > mergedPrepared ? (mergedException?.trim() ?? null) : null,
        leftoverFoodKg: Number(mergedLeftover.toFixed(3)),
        comparablePreparedKg:
          mergedComparable !== null && mergedComparable !== undefined
            ? Number(mergedComparable.toFixed(3))
            : null,
        ...(parsed.ingredientWastage !== undefined
          ? {
              ingredientWastageJson:
                parsed.ingredientWastage && parsed.ingredientWastage.length > 0
                  ? (parsed.ingredientWastage as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
            }
          : {}),
        ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
        revisionCount: nextRevision,
        updatedById: input.actorId,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "MEAL_WASTE_UPDATED",
        targetType: "MealWasteLog",
        targetId: updated.id,
        beforeJson: {
          preparedServings: existing.preparedServings,
          servedServings: existing.servedServings,
          leftoverFoodKg: existing.leftoverFoodKg,
          comparablePreparedKg: existing.comparablePreparedKg,
          notes: existing.notes,
          revisionCount: existing.revisionCount,
        },
        afterJson: {
          preparedServings: updated.preparedServings,
          servedServings: updated.servedServings,
          leftoverFoodKg: updated.leftoverFoodKg,
          comparablePreparedKg: updated.comparablePreparedKg,
          notes: updated.notes,
          revisionCount: updated.revisionCount,
          correctionReason: parsed.correctionReason,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return updated;
  });
}

function unitAggregationGroup(unit: RecipeUnit): { group: string; baseUnit: RecipeUnit } {
  if (unit === "g" || unit === "kg") return { group: "mass", baseUnit: "g" };
  if (unit === "ml" || unit === "l") return { group: "volume", baseUnit: "ml" };
  return { group: unit, baseUnit: unit };
}

function formatAggregatedWaste(baseQuantity: number, baseUnit: RecipeUnit) {
  let outQty = Number(baseQuantity.toFixed(4));
  let outUnit: RecipeUnit = baseUnit;
  if (baseUnit === "g" && baseQuantity >= 1000) {
    outQty = convertRecipeQuantity(baseQuantity, "g", "kg");
    outUnit = "kg";
  } else if (baseUnit === "ml" && baseQuantity >= 1000) {
    outQty = convertRecipeQuantity(baseQuantity, "ml", "l");
    outUnit = "l";
  }
  return { totalQuantity: outQty, unit: outUnit, displayTotal: `${outQty} ${outUnit}` };
}

export interface WasteAnalyticsResult {
  range: {
    startDate: string;
    endDate: string;
    totalDays: number;
    totalMealSlotsInRange: number;
    loggedMealSlots: number;
    unloggedMealSlots: number;
    zeroLeftoverSlots: number;
  };
  hasSufficientTrendData: boolean;
  statusMessage: string | null;
  totals: {
    totalPreparedServings: number;
    totalServedServings: number;
    totalLeftoverFoodKg: number;
    comparableWeightSampleCount: number;
    comparableLeftoverFoodKg: number;
    comparablePreparedFoodKg: number;
    weightWastePercentage: number | null;
    wastePercentageUnavailableReason: string | null;
  };
  byMealType: Array<{
    mealType: MealType;
    loggedCount: number;
    preparedServings: number;
    servedServings: number;
    leftoverFoodKg: number;
    comparableWeightSampleCount: number;
    weightWastePercentage: number | null;
  }>;
  trendSeries: Array<{
    id: string;
    mealDate: string;
    mealType: MealType;
    preparedServings: number;
    servedServings: number;
    leftoverFoodKg: number;
    comparablePreparedKg: number | null;
    weightWastePercentage: number | null;
  }>;
  ingredientBreakdown: Array<{
    ingredientName: string;
    totalQuantity: number;
    unit: RecipeUnit;
    displayTotal: string;
    occurrences: number;
  }>;
  historicalComparison: {
    hasComparableBaseline: boolean;
    message: string;
    baselinePeriod: string | null;
    currentPeriod: string | null;
    baselineSampleSize: number;
    currentSampleSize: number;
    baselineWastePercentage: number | null;
    currentWastePercentage: number | null;
    changePercentagePoints: number | null;
  };
}

export async function getWasteAnalytics(input?: {
  startDate?: string;
  endDate?: string;
  now?: Date;
}) {
  const now = input?.now ?? new Date();
  const endDate = input?.endDate ?? toIstDateString(now);
  const startDate = input?.startDate ?? addIstDays(endDate, -29);

  if (diffIstDays(startDate, endDate) < 0) {
    throw new BadRequestError("endDate must be on or after startDate.");
  }

  const [logs, recentAuditCorrections] = await Promise.all([
    prisma.mealWasteLog.findMany({
      where: {
        mealDate: { gte: startDate, lte: endDate },
      },
      orderBy: [{ mealDate: "asc" }, { mealType: "asc" }],
    }),
    prisma.auditLog.findMany({
      where: {
        targetType: "MealWasteLog",
        action: { in: ["MEAL_WASTE_RECORDED", "MEAL_WASTE_UPDATED"] },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  const totalDays = diffIstDays(startDate, endDate) + 1;
  const totalMealSlotsInRange = totalDays * 3;
  const loggedMealSlots = logs.length;
  const unloggedMealSlots = Math.max(0, totalMealSlotsInRange - loggedMealSlots);
  const zeroLeftoverSlots = logs.filter((l) => l.leftoverFoodKg === 0).length;

  let totalPreparedServings = 0;
  let totalServedServings = 0;
  let totalLeftoverFoodKg = 0;
  let comparableWeightSampleCount = 0;
  let comparableLeftoverFoodKg = 0;
  let comparablePreparedFoodKg = 0;

  const mealBuckets = new Map<
    MealType,
    {
      loggedCount: number;
      preparedServings: number;
      servedServings: number;
      leftoverFoodKg: number;
      comparableSampleCount: number;
      comparableLeftoverKg: number;
      comparablePreparedKg: number;
    }
  >(
    [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => [
      m,
      {
        loggedCount: 0,
        preparedServings: 0,
        servedServings: 0,
        leftoverFoodKg: 0,
        comparableSampleCount: 0,
        comparableLeftoverKg: 0,
        comparablePreparedKg: 0,
      },
    ])
  );

  const ingredientBuckets = new Map<
    string,
    {
      ingredientName: string;
      baseQuantity: number;
      baseUnit: RecipeUnit;
      occurrences: number;
    }
  >();

  for (const log of logs) {
    totalPreparedServings += log.preparedServings;
    totalServedServings += log.servedServings;
    totalLeftoverFoodKg += log.leftoverFoodKg;

    const mBucket = mealBuckets.get(log.mealType)!;
    mBucket.loggedCount += 1;
    mBucket.preparedServings += log.preparedServings;
    mBucket.servedServings += log.servedServings;
    mBucket.leftoverFoodKg = Number((mBucket.leftoverFoodKg + log.leftoverFoodKg).toFixed(3));

    if (log.comparablePreparedKg !== null && log.comparablePreparedKg > 0) {
      comparableWeightSampleCount += 1;
      comparableLeftoverFoodKg += log.leftoverFoodKg;
      comparablePreparedFoodKg += log.comparablePreparedKg;

      mBucket.comparableSampleCount += 1;
      mBucket.comparableLeftoverKg += log.leftoverFoodKg;
      mBucket.comparablePreparedKg += log.comparablePreparedKg;
    }

    if (Array.isArray(log.ingredientWastageJson)) {
      for (const rawItem of log.ingredientWastageJson) {
        const parsedItem = ingredientWastageItemSchema.safeParse(rawItem);
        if (!parsedItem.success) continue;
        const norm = normalizeRecipeKey(parsedItem.data.ingredientName);
        const { group, baseUnit } = unitAggregationGroup(parsedItem.data.unit);
        const key = `${norm.normalized}::${group}`;
        const baseQty = convertRecipeQuantity(
          parsedItem.data.wastedQuantity,
          parsedItem.data.unit,
          baseUnit
        );
        const existingIng = ingredientBuckets.get(key);
        if (existingIng) {
          existingIng.baseQuantity = Number((existingIng.baseQuantity + baseQty).toFixed(4));
          existingIng.occurrences += 1;
        } else {
          ingredientBuckets.set(key, {
            ingredientName: norm.display,
            baseQuantity: baseQty,
            baseUnit,
            occurrences: 1,
          });
        }
      }
    }
  }

  const weightWastePercentage = calculateWeightWastePercentage(
    comparableLeftoverFoodKg,
    comparablePreparedFoodKg
  );

  const hasSufficientTrendData = logs.length >= MIN_WASTE_TREND_SAMPLES;
  const statusMessage = hasSufficientTrendData ? null : INSUFFICIENT_WASTE_DATA_MESSAGE;

  // Historical comparison requires >= 2 comparable weight samples in BOTH baseline (first half) and current (second half)
  const comparableLogs = logs.filter(
    (l) => l.comparablePreparedKg !== null && l.comparablePreparedKg > 0
  );
  let historicalComparison: WasteAnalyticsResult["historicalComparison"] = {
    hasComparableBaseline: false,
    message: INSUFFICIENT_WASTE_DATA_MESSAGE,
    baselinePeriod: null,
    currentPeriod: null,
    baselineSampleSize: 0,
    currentSampleSize: 0,
    baselineWastePercentage: null,
    currentWastePercentage: null,
    changePercentagePoints: null,
  };

  if (comparableLogs.length >= MIN_COMPARISON_PERIOD_SAMPLES * 2) {
    const midIndex = Math.floor(comparableLogs.length / 2);
    const baselineSlice = comparableLogs.slice(0, midIndex);
    const currentSlice = comparableLogs.slice(midIndex);

    if (
      baselineSlice.length >= MIN_COMPARISON_PERIOD_SAMPLES &&
      currentSlice.length >= MIN_COMPARISON_PERIOD_SAMPLES
    ) {
      const baseLeftover = baselineSlice.reduce((s, r) => s + r.leftoverFoodKg, 0);
      const basePrepared = baselineSlice.reduce((s, r) => s + (r.comparablePreparedKg ?? 0), 0);
      const curLeftover = currentSlice.reduce((s, r) => s + r.leftoverFoodKg, 0);
      const curPrepared = currentSlice.reduce((s, r) => s + (r.comparablePreparedKg ?? 0), 0);

      const basePct = calculateWeightWastePercentage(baseLeftover, basePrepared);
      const curPct = calculateWeightWastePercentage(curLeftover, curPrepared);

      if (basePct !== null && curPct !== null) {
        historicalComparison = {
          hasComparableBaseline: true,
          message: `Comparing ${baselineSlice.length} earlier comparable meal logs against ${currentSlice.length} later logs.`,
          baselinePeriod: `${baselineSlice[0]!.mealDate} to ${baselineSlice[baselineSlice.length - 1]!.mealDate}`,
          currentPeriod: `${currentSlice[0]!.mealDate} to ${currentSlice[currentSlice.length - 1]!.mealDate}`,
          baselineSampleSize: baselineSlice.length,
          currentSampleSize: currentSlice.length,
          baselineWastePercentage: basePct,
          currentWastePercentage: curPct,
          changePercentagePoints: Number((curPct - basePct).toFixed(2)),
        };
      }
    }
  } else if (logs.length >= MIN_WASTE_TREND_SAMPLES) {
    historicalComparison = {
      ...historicalComparison,
      message:
        "Comparable prepared food weights are needed across both an earlier baseline and later period to calculate percentage change.",
    };
  }

  const analytics: WasteAnalyticsResult = {
    range: {
      startDate,
      endDate,
      totalDays,
      totalMealSlotsInRange,
      loggedMealSlots,
      unloggedMealSlots,
      zeroLeftoverSlots,
    },
    hasSufficientTrendData,
    statusMessage,
    totals: {
      totalPreparedServings,
      totalServedServings,
      totalLeftoverFoodKg: Number(totalLeftoverFoodKg.toFixed(3)),
      comparableWeightSampleCount,
      comparableLeftoverFoodKg: Number(comparableLeftoverFoodKg.toFixed(3)),
      comparablePreparedFoodKg: Number(comparablePreparedFoodKg.toFixed(3)),
      weightWastePercentage,
      wastePercentageUnavailableReason:
        weightWastePercentage === null
          ? "Comparable prepared food weight (kg) has not been recorded for these meals."
          : null,
    },
    byMealType: [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((mealType) => {
      const b = mealBuckets.get(mealType)!;
      return {
        mealType,
        loggedCount: b.loggedCount,
        preparedServings: b.preparedServings,
        servedServings: b.servedServings,
        leftoverFoodKg: b.leftoverFoodKg,
        comparableWeightSampleCount: b.comparableSampleCount,
        weightWastePercentage: calculateWeightWastePercentage(
          b.comparableLeftoverKg,
          b.comparablePreparedKg
        ),
      };
    }),
    trendSeries: logs.map((l) => ({
      id: l.id,
      mealDate: l.mealDate,
      mealType: l.mealType,
      preparedServings: l.preparedServings,
      servedServings: l.servedServings,
      leftoverFoodKg: l.leftoverFoodKg,
      comparablePreparedKg: l.comparablePreparedKg,
      weightWastePercentage: calculateWeightWastePercentage(
        l.leftoverFoodKg,
        l.comparablePreparedKg
      ),
    })),
    ingredientBreakdown: Array.from(ingredientBuckets.values())
      .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName))
      .map((b) => {
        const formatted = formatAggregatedWaste(b.baseQuantity, b.baseUnit);
        return {
          ingredientName: b.ingredientName,
          totalQuantity: formatted.totalQuantity,
          unit: formatted.unit,
          displayTotal: formatted.displayTotal,
          occurrences: b.occurrences,
        };
      }),
    historicalComparison,
  };

  return {
    analytics,
    logs: [...logs].reverse(),
    correctionHistory: recentAuditCorrections,
  };
}

const aiWasteExplanationSchema = z
  .object({
    summary: z.string().trim().min(10).max(500),
    observations: z.array(z.string().trim().min(5).max(240)).min(1).max(5),
    suggestions: z.array(z.string().trim().min(5).max(240)).min(1).max(5),
    caveats: z.string().trim().min(5).max(300),
  })
  .strict();

export async function explainWasteAnalyticsWithAi(
  input: {
    adminUserId: string;
    actorRole: Role;
    startDate?: string;
    endDate?: string;
    now?: Date;
  },
  deps?: {
    skipRateLimit?: boolean;
    env?: NodeJS.ProcessEnv;
  }
) {
  assertAdminRole(input.actorRole);
  const now = input.now ?? new Date();
  if (!deps?.skipRateLimit) {
    await enforceAdminAiRateLimit(input.adminUserId, now);
  }

  const { analytics } = await getWasteAnalytics({
    startDate: input.startDate,
    endDate: input.endDate,
    now,
  });

  if (!analytics.hasSufficientTrendData) {
    return {
      explanationAvailable: false,
      message: INSUFFICIENT_WASTE_DATA_MESSAGE,
      explanation: null,
      analytics,
    };
  }

  const env = deps?.env ?? process.env;
  const prompt = [
    "You are an analytical assistant summarizing verified hostel mess food-waste metrics.",
    "STRICT RULES:",
    "1. Cite ONLY numbers present in VERIFIED_WASTE_ANALYTICS. Never invent measurements, percentages, or savings.",
    "2. If weightWastePercentage or historicalComparison.hasComparableBaseline is null/false, explicitly acknowledge missing baseline/comparable weight data.",
    "3. Output ONLY valid JSON matching {\"summary\":string,\"observations\":string[],\"suggestions\":string[],\"caveats\":string}.",
    "",
    `VERIFIED_WASTE_ANALYTICS=${JSON.stringify({
      range: analytics.range,
      totals: analytics.totals,
      byMealType: analytics.byMealType,
      ingredientBreakdown: analytics.ingredientBreakdown.slice(0, 12),
      historicalComparison: analytics.historicalComparison,
    })}`,
  ].join("\n");

  const runGeminiExplain = async (): Promise<{
    provider: "GEMINI";
    model: string;
    explanation: z.infer<typeof aiWasteExplanationSchema>;
  }> => {
    const apiKey = env.GEMINI_API_KEY;
    if (!isValidConfiguredSecret(apiKey)) {
      throw new ServiceUnavailableError(
        "GEMINI_API_KEY is missing or still set to a placeholder.",
        "PROVIDER_NOT_CONFIGURED"
      );
    }

    const model = getConfiguredGeminiModel(env);
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey.trim(),
          },
          signal: AbortSignal.timeout(12_000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
              maxOutputTokens: 768,
            },
          }),
        }
      );
    } catch {
      throw new ServiceUnavailableError(
        "Gemini food-waste explanation request failed or timed out.",
        "PROVIDER_UNAVAILABLE"
      );
    }

    if (!res.ok) {
      throw new ServiceUnavailableError(
        `Gemini returned HTTP ${res.status} while explaining waste metrics.`,
        "PROVIDER_UNAVAILABLE"
      );
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new ServiceUnavailableError("Gemini returned empty response.", "PROVIDER_INVALID_RESPONSE");
    }

    let parsedJson: unknown;
    try {
      parsedJson = extractJsonFromModelText(rawText);
    } catch {
      throw new BadRequestError("Gemini returned malformed JSON.", "PROVIDER_INVALID_RESPONSE");
    }

    return {
      provider: "GEMINI",
      model,
      explanation: aiWasteExplanationSchema.parse(parsedJson),
    };
  };

  try {
    const primary = await runGeminiExplain();
    return {
      explanationAvailable: true,
      label: "AI Explanation Only — Verified Metrics Remain Deterministic",
      provider: primary.provider,
      model: primary.model,
      explanation: primary.explanation,
      analytics,
    };
  } catch (primaryErr) {
    if (!isNvidiaProviderConfigured(env)) {
      throw primaryErr;
    }

    try {
      const fallback = await callNvidiaJsonCompletion(prompt, {
        maxTokens: 768,
        temperature: 0.2,
        env,
      });
      const parsedFallback = extractJsonFromModelText(fallback.rawText);
      return {
        explanationAvailable: true,
        label: "AI Explanation Only — Verified Metrics Remain Deterministic",
        provider: "NVIDIA" as const,
        model: fallback.model,
        explanation: aiWasteExplanationSchema.parse(parsedFallback),
        analytics,
      };
    } catch {
      throw new ServiceUnavailableError(
        "Both Gemini primary and NVIDIA emergency AI providers failed while explaining waste metrics.",
        "ALL_AI_PROVIDERS_UNAVAILABLE"
      );
    }
  }
}
