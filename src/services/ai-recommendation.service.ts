import {
  CancellationStatus,
  MealType,
  Prisma,
  RecipeStatus,
  RecommendationStatus,
  Role,
} from "@prisma/client";
import { z } from "zod";
import { geminiProvider } from "@/lib/ai/gemini-provider";
import {
  calculateRecipeIngredients,
  type RecipeCalculationResult,
} from "@/lib/ai/ingredient-calculator";
import { nvidiaProvider } from "@/lib/ai/nvidia-provider";
import {
  type AiMealRecommendationContext,
  type AiProvider,
  type AiRecommendationProviderResult,
  generateWithConfiguredProviders,
} from "@/lib/ai/provider";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { FINALIZED_14_DAY_CYCLE_ENTRIES } from "@/lib/menu/finalized-menu";
import { normalizeRecipeKey } from "@/lib/recipes/validation";
import { sha256Hex } from "@/lib/security/crypto";
import { enforceAdminAiRateLimit } from "@/lib/security/rate-limit";
import { addIstDays } from "@/lib/time/ist";
import { adminChannel, broadcastStudentsChannel } from "@/lib/realtime/types";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { getMealCountsAndEnsureSnapshot } from "@/services/counts.service";
import { getMealScheduleForDate } from "@/services/lifecycle.service";
import {
  EMERGENCY_MENU_WINDOW_MS,
  getResolvedMenuForRange,
  normalizeDishList,
} from "@/services/menu.service";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";

export const generateRecommendationRequestSchema = z.object({
  mealDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "mealDate must be YYYY-MM-DD."),
  mealType: z.nativeEnum(MealType),
  targetDishToReplace: z.string().trim().min(1).max(100).optional().nullable(),
  instructions: z
    .string()
    .trim()
    .max(400, "Instructions cannot exceed 400 characters.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const reviewRecommendationRequestSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  reviewNote: z.string().trim().max(300).optional(),
});

function assertAdminRole(role: Role) {
  if (role !== Role.ADMIN) {
    throw new ForbiddenError("Only administrators can manage AI meal recommendations.");
  }
}

export function computeRecommendationContextFingerprint(input: {
  mealDate: string;
  mealType: MealType;
  currentDishes: string[];
  isMealClosed: boolean;
  mealCountUsed: number;
  recipeId: string | null;
  recipeVersion: number | null;
}): string {
  const normalizedDishes = [...input.currentDishes]
    .map((d) => normalizeRecipeKey(d).normalized)
    .filter(Boolean);

  return sha256Hex(
    JSON.stringify({
      mealDate: input.mealDate,
      mealType: input.mealType,
      dishes: normalizedDishes,
      isMealClosed: input.isMealClosed,
      mealCountUsed: input.mealCountUsed,
      recipeId: input.recipeId,
      recipeVersion: input.recipeVersion,
    })
  );
}

/**
 * Computes proposed dish list while strictly enforcing Chapati retention for LUNCH.
 */
export function buildProposedDishesForSlot(input: {
  mealType: MealType;
  currentDishes: string[];
  targetDishToReplace?: string | null;
  suggestedDish: string;
}): string[] {
  const targetNorm = input.targetDishToReplace
    ? normalizeRecipeKey(input.targetDishToReplace).normalized
    : null;

  if (input.mealType === MealType.LUNCH && targetNorm === "chapati") {
    throw new BadRequestError(
      "Chapati cannot be removed or replaced in Lunch menus.",
      "LUNCH_CHAPATI_REQUIRED"
    );
  }

  const suggested = normalizeRecipeKey(input.suggestedDish);
  const nextList = [...input.currentDishes];

  if (targetNorm) {
    const idx = nextList.findIndex((d) => normalizeRecipeKey(d).normalized === targetNorm);
    if (idx >= 0) {
      nextList[idx] = suggested.display;
    } else {
      nextList.push(suggested.display);
    }
  } else {
    const alreadyExists = nextList.some(
      (d) => normalizeRecipeKey(d).normalized === suggested.normalized
    );
    if (!alreadyExists) {
      nextList.push(suggested.display);
    }
  }

  const { displayDishes, normalizedDishes } = normalizeDishList(nextList);

  if (input.mealType === MealType.LUNCH && !normalizedDishes.includes("chapati")) {
    displayDishes.push("Chapati");
  }

  return displayDishes;
}

async function resolveCurrentSlotSnapshot(mealDate: string, mealType: MealType, now: Date) {
  const [countSummary, resolvedRange, recipes, ratingAgg] = await Promise.all([
    getMealCountsAndEnsureSnapshot(mealDate, mealType, now),
    getResolvedMenuForRange(addIstDays(mealDate, -6), 7),
    prisma.recipe.findMany({
      include: { ingredients: { orderBy: { sortOrder: "asc" } } },
      orderBy: { displayName: "asc" },
    }),
    prisma.rating.aggregate({
      where: { mealDate: { gte: addIstDays(mealDate, -14), lte: mealDate } },
      _avg: { score: true },
      _count: { _all: true },
    }),
  ]);

  const targetDay = resolvedRange.days.find((d) => d.mealDate === mealDate);
  const targetMeal = targetDay?.meals.find((m) => m.mealType === mealType);
  const currentDishes = targetMeal?.dishes ?? [];
  const isMealClosed = targetMeal?.isMealClosed ?? false;
  const mealCountUsed = isMealClosed ? 0 : countSummary.prepCount;

  const recentMenuWindow = resolvedRange.days.flatMap((d) =>
    d.meals
      .filter((m) => m.mealType === mealType && m.dishes.length > 0)
      .map((m) => ({
        mealDate: d.mealDate,
        mealType: m.mealType,
        dishes: m.dishes,
      }))
  );

  return {
    countSummary,
    menuSource: targetMeal?.source ?? "UNPUBLISHED",
    currentDishes,
    isMealClosed,
    mealCountUsed,
    recentMenuWindow,
    recipes,
    recentRatingSummary:
      ratingAgg._count._all > 0
        ? {
            count: ratingAgg._count._all,
            averageScore:
              ratingAgg._avg.score !== null ? Number(ratingAgg._avg.score.toFixed(2)) : null,
          }
        : null,
  };
}

export async function generateMealRecommendation(
  input: {
    adminUserId: string;
    actorRole: Role;
    mealDate: string;
    mealType: MealType;
    targetDishToReplace?: string | null;
    instructions?: string | null;
    ipAddress: string;
    now?: Date;
  },
  deps?: {
    primaryProvider?: AiProvider;
    secondaryProvider?: AiProvider;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    skipRateLimit?: boolean;
  }
) {
  assertAdminRole(input.actorRole);
  const parsedReq = generateRecommendationRequestSchema.parse({
    mealDate: input.mealDate,
    mealType: input.mealType,
    targetDishToReplace: input.targetDishToReplace ?? null,
    instructions: input.instructions ?? null,
  });

  const now = input.now ?? new Date();
  if (!deps?.skipRateLimit) {
    await enforceAdminAiRateLimit(input.adminUserId, now);
  }

  const slot = await resolveCurrentSlotSnapshot(parsedReq.mealDate, parsedReq.mealType, now);

  const approvedRecipes = slot.recipes.filter((r) => r.status === RecipeStatus.APPROVED);
  const unapprovedOrMissing = slot.recipes
    .filter((r) => r.status !== RecipeStatus.APPROVED)
    .map((r) => r.displayName);

  const aiContext: AiMealRecommendationContext = {
    mealDate: parsedReq.mealDate,
    mealType: parsedReq.mealType,
    menuSource: slot.menuSource,
    currentDishes: slot.currentDishes,
    targetDishToReplace: parsedReq.targetDishToReplace ?? null,
    instructions: parsedReq.instructions ?? null,
    isMealClosed: slot.isMealClosed,
    authoritativeMealCount: slot.mealCountUsed,
    recentMenuWindow: slot.recentMenuWindow,
    finalizedCycleSummary: FINALIZED_14_DAY_CYCLE_ENTRIES.map((e) => ({
      week: e.week,
      dayName: e.dayName,
      mealType: e.mealType,
      dishes: e.dishes,
    })),
    approvedRecipeCatalog: approvedRecipes.map((r) => ({
      displayName: r.displayName,
      mealCategory: r.mealCategory,
      description: r.description,
    })),
    unapprovedOrMissingDishes: unapprovedOrMissing,
    recentRatingSummary: slot.recentRatingSummary,
  };

  const aiResult: AiRecommendationProviderResult = await generateWithConfiguredProviders(
    aiContext,
    {
      primaryProvider: deps?.primaryProvider ?? geminiProvider,
      secondaryProvider: deps?.secondaryProvider ?? nvidiaProvider,
      env: deps?.env,
      timeoutMs: deps?.timeoutMs,
    }
  );

  const recOut = aiResult.recommendation;
  const proposedDishes = buildProposedDishesForSlot({
    mealType: parsedReq.mealType,
    currentDishes: slot.currentDishes,
    targetDishToReplace: parsedReq.targetDishToReplace,
    suggestedDish: recOut.suggestedDish,
  });

  const suggestedKey = normalizeRecipeKey(recOut.suggestedDish).normalized;
  const matchedRecipe = slot.recipes.find((r) => r.normalizedDishName === suggestedKey) ?? null;

  let recipeAvailability: string;
  let ingredientSummary: RecipeCalculationResult | null = null;
  let missingNote = recOut.missingDataNotes ?? null;

  if (!matchedRecipe) {
    recipeAvailability = "MISSING";
    const suffix = `Recipe "${recOut.suggestedDish}" is not yet in the structured recipe catalog; ingredient calculations are unavailable.`;
    missingNote = missingNote ? `${missingNote} ${suffix}` : suffix;
  } else if (matchedRecipe.status !== RecipeStatus.APPROVED) {
    recipeAvailability = matchedRecipe.status;
    const suffix = `Recipe "${matchedRecipe.displayName}" has status ${matchedRecipe.status}; ingredient quantities cannot be treated as validated until admin approves it.`;
    missingNote = missingNote ? `${missingNote} ${suffix}` : suffix;
  } else {
    recipeAvailability = "APPROVED";
    ingredientSummary = calculateRecipeIngredients(matchedRecipe, slot.mealCountUsed, { now });
  }

  const fingerprint = computeRecommendationContextFingerprint({
    mealDate: parsedReq.mealDate,
    mealType: parsedReq.mealType,
    currentDishes: slot.currentDishes,
    isMealClosed: slot.isMealClosed,
    mealCountUsed: slot.mealCountUsed,
    recipeId: matchedRecipe?.id ?? null,
    recipeVersion: matchedRecipe?.version ?? null,
  });

  return prisma.$transaction(async (tx) => {
    const created = await tx.aiRecommendation.create({
      data: {
        mealDate: parsedReq.mealDate,
        mealType: parsedReq.mealType,
        menuSource: slot.menuSource,
        currentDishes: slot.currentDishes,
        targetDishToReplace: parsedReq.targetDishToReplace ?? null,
        proposedDishes,
        suggestedDish: normalizeRecipeKey(recOut.suggestedDish).display,
        alternativeDishes: recOut.alternativeDishes,
        repetitiveDishes: recOut.repetitiveDishes,
        varietySuggestions: recOut.varietySuggestions,
        reasoning: recOut.reasoning,
        dataConsideredJson: recOut.dataConsidered as unknown as Prisma.InputJsonValue,
        missingDataNotes: missingNote,
        insufficientContext: recOut.insufficientContext || slot.isMealClosed,
        recipeId: matchedRecipe?.id ?? null,
        recipeVersion: matchedRecipe?.version ?? null,
        recipeAvailability,
        mealCountUsed: slot.mealCountUsed,
        mealCountLocked: slot.countSummary.isLocked,
        isMealClosedSnapshot: slot.isMealClosed,
        contextFingerprint: fingerprint,
        ingredientSummaryJson: ingredientSummary
          ? (ingredientSummary as unknown as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        provider: aiResult.provider,
        model: aiResult.model,
        status: RecommendationStatus.PENDING,
        generatedById: input.adminUserId,
      },
      include: {
        recipe: {
          include: { ingredients: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "AI_RECOMMENDATION_GENERATED",
        targetType: "AiRecommendation",
        targetId: created.id,
        afterJson: {
          mealDate: created.mealDate,
          mealType: created.mealType,
          suggestedDish: created.suggestedDish,
          provider: created.provider,
          model: created.model,
          mealCountUsed: created.mealCountUsed,
          recipeAvailability: created.recipeAvailability,
          status: created.status,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return created;
  });
}

export async function checkRecommendationFreshness(
  rec: {
    mealDate: string;
    mealType: MealType;
    contextFingerprint: string;
    recipeId: string | null;
    suggestedDish: string;
  },
  now: Date = new Date()
): Promise<{ isStale: boolean; reason: string | null; currentFingerprint: string }> {
  const [countSummary, resolvedRange, matchedRecipe] = await Promise.all([
    getMealCountsAndEnsureSnapshot(rec.mealDate, rec.mealType, now),
    getResolvedMenuForRange(rec.mealDate, 1),
    rec.recipeId
      ? prisma.recipe.findUnique({ where: { id: rec.recipeId } })
      : prisma.recipe.findUnique({
          where: { normalizedDishName: normalizeRecipeKey(rec.suggestedDish).normalized },
        }),
  ]);

  const resolvedMeal = resolvedRange.days[0]?.meals.find((m) => m.mealType === rec.mealType);
  const currentDishes = resolvedMeal?.dishes ?? [];
  const isMealClosed = resolvedMeal?.isMealClosed ?? false;
  const mealCountUsed = isMealClosed ? 0 : countSummary.prepCount;

  const currentFingerprint = computeRecommendationContextFingerprint({
    mealDate: rec.mealDate,
    mealType: rec.mealType,
    currentDishes,
    isMealClosed,
    mealCountUsed,
    recipeId: matchedRecipe?.id ?? null,
    recipeVersion: matchedRecipe?.version ?? null,
  });

  if (currentFingerprint !== rec.contextFingerprint) {
    return {
      isStale: true,
      reason:
        "Underlying menu dishes, meal-closure state, authoritative count, or recipe version changed since generation.",
      currentFingerprint,
    };
  }

  return {
    isStale: false,
    reason: null,
    currentFingerprint,
  };
}

export async function listRecommendations(filters?: {
  status?: RecommendationStatus;
  mealDate?: string;
  mealType?: MealType;
}) {
  const where: Prisma.AiRecommendationWhereInput = {};
  if (filters?.status) where.status = filters.status;
  if (filters?.mealDate) where.mealDate = filters.mealDate;
  if (filters?.mealType) where.mealType = filters.mealType;

  const [items, grouped] = await Promise.all([
    prisma.aiRecommendation.findMany({
      where,
      include: {
        recipe: {
          include: { ingredients: { orderBy: { sortOrder: "asc" } } },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.aiRecommendation.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);

  const counts = {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    applied: 0,
    stale: 0,
  };

  for (const row of grouped) {
    counts.total += row._count._all;
    if (row.status === RecommendationStatus.PENDING) counts.pending = row._count._all;
    else if (row.status === RecommendationStatus.APPROVED) counts.approved = row._count._all;
    else if (row.status === RecommendationStatus.REJECTED) counts.rejected = row._count._all;
    else if (row.status === RecommendationStatus.APPLIED) counts.applied = row._count._all;
    else if (row.status === RecommendationStatus.STALE) counts.stale = row._count._all;
  }

  return { recommendations: items, counts };
}

export async function getRecommendationById(id: string, now: Date = new Date()) {
  const rec = await prisma.aiRecommendation.findUnique({
    where: { id },
    include: {
      recipe: {
        include: { ingredients: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  if (!rec) {
    throw new NotFoundError("AI recommendation not found.");
  }

  const freshness =
    rec.status === RecommendationStatus.PENDING || rec.status === RecommendationStatus.APPROVED
      ? await checkRecommendationFreshness(rec, now)
      : { isStale: rec.status === RecommendationStatus.STALE, reason: null, currentFingerprint: rec.contextFingerprint };

  return {
    ...rec,
    isCurrentlyStale: freshness.isStale,
    staleReason: freshness.reason,
  };
}

export async function reviewRecommendation(input: {
  id: string;
  actorId: string;
  actorRole: Role;
  decision: "APPROVE" | "REJECT";
  reviewNote?: string;
  ipAddress: string;
  now?: Date;
}) {
  assertAdminRole(input.actorRole);
  const parsed = reviewRecommendationRequestSchema.parse({
    decision: input.decision,
    reviewNote: input.reviewNote,
  });
  const now = input.now ?? new Date();

  const existing = await prisma.aiRecommendation.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new NotFoundError("AI recommendation not found.");
  }
  if (existing.status !== RecommendationStatus.PENDING) {
    throw new ConflictError(
      `Recommendation cannot be reviewed because its current status is ${existing.status}.`
    );
  }

  if (parsed.decision === "APPROVE") {
    const freshness = await checkRecommendationFreshness(existing, now);
    if (freshness.isStale) {
      await prisma.$transaction(async (tx) => {
        const res = await tx.aiRecommendation.updateMany({
          where: { id: existing.id, status: RecommendationStatus.PENDING },
          data: { status: RecommendationStatus.STALE },
        });
        if (res.count > 0) {
          await auditLogRepository.insert(
            {
              actorId: input.actorId,
              actorRole: Role.ADMIN,
              action: "AI_RECOMMENDATION_MARKED_STALE",
              targetType: "AiRecommendation",
              targetId: existing.id,
              beforeJson: { status: RecommendationStatus.PENDING },
              afterJson: { status: RecommendationStatus.STALE, reason: freshness.reason },
              ipAddress: input.ipAddress,
            },
            tx
          );
        }
      });

      throw new ConflictError(
        "Recommendation is stale because the menu, meal count, or recipe changed. Generate a fresh recommendation before approving.",
        "RECOMMENDATION_STALE"
      );
    }
  }

  const nextStatus =
    parsed.decision === "APPROVE" ? RecommendationStatus.APPROVED : RecommendationStatus.REJECTED;

  return prisma.$transaction(async (tx) => {
    const updatedCount = await tx.aiRecommendation.updateMany({
      where: {
        id: existing.id,
        status: RecommendationStatus.PENDING,
      },
      data: {
        status: nextStatus,
        reviewedById: input.actorId,
        reviewedAt: now,
        reviewNote: parsed.reviewNote ?? null,
      },
    });

    if (updatedCount.count === 0) {
      throw new ConflictError("Recommendation was already reviewed by another admin.");
    }

    const updated = await tx.aiRecommendation.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        recipe: {
          include: { ingredients: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action:
          nextStatus === RecommendationStatus.APPROVED
            ? "AI_RECOMMENDATION_APPROVED"
            : "AI_RECOMMENDATION_REJECTED",
        targetType: "AiRecommendation",
        targetId: updated.id,
        beforeJson: { status: RecommendationStatus.PENDING },
        afterJson: {
          status: updated.status,
          reviewNote: updated.reviewNote,
          reviewedAt: now.toISOString(),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return updated;
  });
}

/**
 * Applies an explicitly APPROVED recommendation to a daily MenuItem override,
 * preserving the finalized 14-day MenuCycle intact and enforcing Lunch Chapati invariant.
 */
export async function applyApprovedRecommendation(input: {
  id: string;
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  now?: Date;
}) {
  assertAdminRole(input.actorRole);
  const now = input.now ?? new Date();

  const existing = await prisma.aiRecommendation.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new NotFoundError("AI recommendation not found.");
  }
  if (existing.status !== RecommendationStatus.APPROVED) {
    throw new ConflictError(
      `Only APPROVED recommendations can be applied (current status: ${existing.status}).`
    );
  }

  const freshness = await checkRecommendationFreshness(existing, now);
  if (freshness.isStale) {
    await prisma.$transaction(async (tx) => {
      const res = await tx.aiRecommendation.updateMany({
        where: { id: existing.id, status: RecommendationStatus.APPROVED },
        data: { status: RecommendationStatus.STALE },
      });
      if (res.count > 0) {
        await auditLogRepository.insert(
          {
            actorId: input.actorId,
            actorRole: Role.ADMIN,
            action: "AI_RECOMMENDATION_MARKED_STALE",
            targetType: "AiRecommendation",
            targetId: existing.id,
            beforeJson: { status: RecommendationStatus.APPROVED },
            afterJson: { status: RecommendationStatus.STALE, reason: freshness.reason },
            ipAddress: input.ipAddress,
          },
          tx
        );
      }
    });

    throw new ConflictError(
      "Recommendation became stale before application because the menu, meal count, or recipe changed.",
      "RECOMMENDATION_STALE"
    );
  }

  const { displayDishes, normalizedDishes } = normalizeDishList(existing.proposedDishes);
  if (existing.mealType === MealType.LUNCH && !normalizedDishes.includes("chapati")) {
    throw new BadRequestError(
      "Cannot apply Lunch recommendation because Chapati is missing.",
      "LUNCH_CHAPATI_REQUIRED"
    );
  }

  const [existingMenuItem, alreadyCancelledCount, schedule] = await Promise.all([
    prisma.menuItem.findUnique({
      where: {
        mealDate_mealType: { mealDate: existing.mealDate, mealType: existing.mealType },
      },
    }),
    prisma.cancellation.count({
      where: {
        mealDate: existing.mealDate,
        mealType: existing.mealType,
        status: CancellationStatus.CANCELLED,
      },
    }),
    getMealScheduleForDate(existing.mealDate, existing.mealType),
  ]);

  const emergencyUntil =
    alreadyCancelledCount > 0 || now.getTime() >= schedule.cutoffUtc.getTime()
      ? new Date(
          Math.min(now.getTime() + EMERGENCY_MENU_WINDOW_MS, schedule.windowStartUtc.getTime())
        )
      : null;

  const { applied, menuItem, events } = await prisma.$transaction(async (tx) => {
    const lockRes = await tx.aiRecommendation.updateMany({
      where: { id: existing.id, status: RecommendationStatus.APPROVED },
      data: {
        status: RecommendationStatus.APPLIED,
        appliedById: input.actorId,
        appliedAt: now,
      },
    });
    if (lockRes.count === 0) {
      throw new ConflictError("Recommendation was already applied or modified concurrently.");
    }

    const savedMenu = await tx.menuItem.upsert({
      where: {
        mealDate_mealType: { mealDate: existing.mealDate, mealType: existing.mealType },
      },
      update: {
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.actorId,
        ...(emergencyUntil && emergencyUntil.getTime() > now.getTime()
          ? { emergencyWindowUntil: emergencyUntil }
          : {}),
      },
      create: {
        mealDate: existing.mealDate,
        mealType: existing.mealType,
        dishes: displayDishes,
        normalizedDishes,
        updatedById: input.actorId,
        ...(emergencyUntil && emergencyUntil.getTime() > now.getTime()
          ? { emergencyWindowUntil: emergencyUntil }
          : {}),
      },
    });

    await tx.menuHistory.create({
      data: {
        sourceType: "AI_RECOMMENDATION_DAILY_OVERRIDE",
        targetKey: existing.mealDate,
        mealType: existing.mealType,
        beforeJson: existingMenuItem
          ? { dishes: existingMenuItem.dishes, isMealClosed: existingMenuItem.isMealClosed }
          : { dishes: existing.currentDishes, menuSource: existing.menuSource },
        afterJson: {
          dishes: savedMenu.dishes,
          recommendationId: existing.id,
        },
        changedById: input.actorId,
      },
    });

    const appliedRec = await tx.aiRecommendation.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        recipe: {
          include: { ingredients: { orderBy: { sortOrder: "asc" } } },
        },
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "AI_RECOMMENDATION_APPLIED",
        targetType: "AiRecommendation",
        targetId: appliedRec.id,
        beforeJson: {
          status: RecommendationStatus.APPROVED,
          dishes: existing.currentDishes,
        },
        afterJson: {
          status: RecommendationStatus.APPLIED,
          mealDate: existing.mealDate,
          mealType: existing.mealType,
          dishes: savedMenu.dishes,
          appliedAt: now.toISOString(),
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "menu.daily_updated",
        entityType: "MenuItem",
        entityId: `${existing.mealDate}:${existing.mealType}`,
        payload: {
          mealDate: existing.mealDate,
          mealType: existing.mealType,
          dishes: savedMenu.dishes,
        },
      },
      {
        channel: adminChannel(),
        eventType: "menu.daily_updated",
        entityType: "MenuItem",
        entityId: `${existing.mealDate}:${existing.mealType}`,
        payload: {
          mealDate: existing.mealDate,
          mealType: existing.mealType,
          dishes: savedMenu.dishes,
        },
      },
    ]);

    return { applied: appliedRec, menuItem: savedMenu, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return { recommendation: applied, menuItem };
}
