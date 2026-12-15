import { MealType, Prisma, RecipeStatus, RecommendationStatus, Role } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiProvider } from "@/lib/ai/provider";
import { BadRequestError, ConflictError, ForbiddenError } from "@/lib/errors";

interface MockRecommendationRow {
  id: string;
  mealDate: string;
  mealType: MealType;
  menuSource: string;
  currentDishes: string[];
  targetDishToReplace: string | null;
  proposedDishes: string[];
  suggestedDish: string;
  alternativeDishes: string[];
  repetitiveDishes: string[];
  varietySuggestions: string[];
  reasoning: string;
  dataConsideredJson: unknown;
  missingDataNotes: string | null;
  insufficientContext: boolean;
  recipeId: string | null;
  recipeVersion: number | null;
  recipeAvailability: string;
  mealCountUsed: number;
  mealCountLocked: boolean;
  isMealClosedSnapshot: boolean;
  contextFingerprint: string;
  ingredientSummaryJson: unknown;
  provider: string;
  model: string;
  status: RecommendationStatus;
  generatedById: string;
  reviewedById: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  appliedById: string | null;
  appliedAt: Date | null;
  createdAt: Date;
}

const { recStore, recipeList, mockCounts, mockMenu, auditCalls, menuUpserts, realtimeOutbox } =
  vi.hoisted(() => ({
    recStore: new Map<string, MockRecommendationRow>(),
    recipeList: [] as Array<{
      id: string;
      normalizedDishName: string;
      displayName: string;
      mealCategory: MealType;
      isVegetarian: boolean;
      description: string | null;
      status: RecipeStatus;
      version: number;
      ingredients: Array<{ name: string; normalizedName: string; quantityPerServing: number; unit: string }>;
    }>,
    mockCounts: vi.fn(),
    mockMenu: vi.fn(),
    auditCalls: [] as Array<Record<string, unknown>>,
    menuUpserts: [] as Array<Record<string, unknown>>,
    realtimeOutbox: [] as Array<Record<string, unknown>>,
  }));

let recSeq = 1;

vi.mock("@/services/counts.service", () => ({
  getMealCountsAndEnsureSnapshot: (...args: unknown[]) => mockCounts(...args),
}));

vi.mock("@/services/menu.service", async () => {
  const actual = await vi.importActual<typeof import("@/services/menu.service")>(
    "@/services/menu.service"
  );
  return {
    ...actual,
    getResolvedMenuForRange: (...args: unknown[]) => mockMenu(...args),
  };
});

vi.mock("@/services/lifecycle.service", () => ({
  getMealScheduleForDate: vi.fn(async () => ({
    cutoffUtc: new Date("2026-12-20T03:00:00.000Z"),
    windowStartUtc: new Date("2026-12-20T07:00:00.000Z"),
  })),
}));

vi.mock("@/services/realtime.service", () => ({
  recordRealtimeEventsInTx: vi.fn(async (_tx: unknown, items: Array<Record<string, unknown>>) => {
    realtimeOutbox.push(...items);
    return items;
  }),
  dispatchCommittedRealtimeEvents: vi.fn(),
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async (entry: Record<string, unknown>) => {
      auditCalls.push(entry);
      return { id: `audit_${auditCalls.length}` };
    }),
  },
}));

vi.mock("@/lib/db/prisma", () => {
  const tx = {
    aiRecommendation: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `airec_${recSeq++}`;
        const row: MockRecommendationRow = {
          id,
          ...(data as Omit<MockRecommendationRow, "id" | "createdAt" | "reviewedById" | "reviewedAt" | "reviewNote" | "appliedById" | "appliedAt">),
          ingredientSummaryJson:
            data.ingredientSummaryJson === Prisma.JsonNull ? null : data.ingredientSummaryJson,
          reviewedById: null,
          reviewedAt: null,
          reviewNote: null,
          appliedById: null,
          appliedAt: null,
          createdAt: new Date(),
        };
        recStore.set(id, row);
        return { ...row, recipe: null };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => recStore.get(where.id) ?? null),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = recStore.get(where.id);
        if (!found) throw new Error("Not found");
        return { ...found, recipe: null };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; status: RecommendationStatus };
          data: Partial<MockRecommendationRow>;
        }) => {
          const cur = recStore.get(where.id);
          if (!cur || cur.status !== where.status) return { count: 0 };
          recStore.set(cur.id, { ...cur, ...data });
          return { count: 1 };
        }
      ),
    },
    menuItem: {
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        menuUpserts.push(create);
        return { id: "mi_1", ...create };
      }),
    },
    menuHistory: {
      create: vi.fn(async () => ({ id: "mh_1" })),
    },
    cancellation: {
      count: vi.fn(async () => 0),
    },
    recipe: {
      findMany: vi.fn(async () => recipeList),
      findUnique: vi.fn(async ({ where }: { where: { id?: string; normalizedDishName?: string } }) => {
        return (
          recipeList.find((r) =>
            where.id ? r.id === where.id : r.normalizedDishName === where.normalizedDishName
          ) ?? null
        );
      }),
    },
    rating: {
      aggregate: vi.fn(async () => ({ _avg: { score: 4.3 }, _count: { _all: 10 } })),
    },
  };

  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    },
  };
});

import {
  applyApprovedRecommendation,
  generateMealRecommendation,
  reviewRecommendation,
} from "../ai-recommendation.service";

function makeMockProvider(suggestedDish: string): AiProvider {
  return {
    name: "GEMINI",
    isEnabledAndConfigured: () => true,
    getModelName: () => "gemini-2.0-flash",
    recommendMeal: vi.fn(async () => ({
      provider: "GEMINI" as const,
      model: "gemini-2.0-flash",
      recommendation: {
        suggestedDish,
        alternativeDishes: ["Dal Tadka", "Vegetable Pulao"],
        repetitiveDishes: ["Sambar"],
        varietySuggestions: ["Alternate curry choice while preserving Chapati at lunch."],
        reasoning: "Matches lunch dietary pattern and authoritative booking count.",
        dataConsidered: ["menu", "mealCount", "approvedRecipeCatalog"],
        missingDataNotes: null,
        insufficientContext: false,
      },
    })),
  };
}

describe("ai-recommendation.service (Phase 4 workflow)", () => {
  beforeEach(() => {
    recStore.clear();
    recipeList.length = 0;
    auditCalls.length = 0;
    menuUpserts.length = 0;
    realtimeOutbox.length = 0;
    mockCounts.mockResolvedValue({
      mealDate: "2026-12-20",
      mealType: MealType.LUNCH,
      isLocked: true,
      prepCount: 100,
    });
    mockMenu.mockResolvedValue({
      days: [
        {
          mealDate: "2026-12-20",
          meals: [
            {
              mealType: MealType.LUNCH,
              source: "CYCLE",
              dishes: ["Rice", "Chapati", "Sambar", "Potato Fry"],
              isMealClosed: false,
            },
          ],
        },
      ],
    });
  });

  it("enforces admin-only RBAC and computes deterministic ingredients for APPROVED recipes", async () => {
    recipeList.push({
      id: "rec_pbm",
      normalizedDishName: "paneer butter masala",
      displayName: "Paneer Butter Masala",
      mealCategory: MealType.LUNCH,
      isVegetarian: true,
      description: "Rich tomato paneer gravy",
      status: RecipeStatus.APPROVED,
      version: 2,
      ingredients: [
        { name: "Fresh Paneer", normalizedName: "fresh paneer", quantityPerServing: 65, unit: "g" },
      ],
    });

    await expect(
      generateMealRecommendation(
        {
          adminUserId: "stu-1",
          actorRole: Role.STUDENT,
          mealDate: "2026-12-20",
          mealType: MealType.LUNCH,
          ipAddress: "127.0.0.1",
        },
        { primaryProvider: makeMockProvider("Paneer Butter Masala"), skipRateLimit: true }
      )
    ).rejects.toThrow(ForbiddenError);

    const created = await generateMealRecommendation(
      {
        adminUserId: "admin-1",
        actorRole: Role.ADMIN,
        mealDate: "2026-12-20",
        mealType: MealType.LUNCH,
        targetDishToReplace: "Potato Fry",
        ipAddress: "127.0.0.1",
      },
      { primaryProvider: makeMockProvider("Paneer Butter Masala"), skipRateLimit: true }
    );

    expect(created.status).toBe(RecommendationStatus.PENDING);
    expect(created.provider).toBe("GEMINI");
    expect(created.model).toBe("gemini-2.0-flash");
    expect(created.recipeAvailability).toBe("APPROVED");
    expect(created.recipeVersion).toBe(2);
    expect(created.mealCountUsed).toBe(100);
    expect(created.proposedDishes).toContain("Chapati");
    expect(created.proposedDishes).toContain("Paneer Butter Masala");
    expect(created.proposedDishes).not.toContain("Potato Fry");
    expect(
      (created.ingredientSummaryJson as { ingredients: Array<{ displayTotal: string }> }).ingredients[0]
        ?.displayTotal
    ).toBe("6.5 kg");
    expect(menuUpserts).toHaveLength(0);
    expect(auditCalls.map((a) => a.action)).toContain("AI_RECOMMENDATION_GENERATED");
  });

  it("marks unapproved or missing recipes as unavailable and blocks replacing Chapati in Lunch", async () => {
    recipeList.push({
      id: "rec_unverified",
      normalizedDishName: "aloo matar masala",
      displayName: "Aloo Matar Masala",
      mealCategory: MealType.DINNER,
      isVegetarian: true,
      description: null,
      status: RecipeStatus.SAMPLE_UNVERIFIED,
      version: 1,
      ingredients: [
        { name: "Potato", normalizedName: "potato", quantityPerServing: 50, unit: "g" },
      ],
    });

    const unverifiedRec = await generateMealRecommendation(
      {
        adminUserId: "admin-1",
        actorRole: Role.ADMIN,
        mealDate: "2026-12-20",
        mealType: MealType.LUNCH,
        ipAddress: "127.0.0.1",
      },
      { primaryProvider: makeMockProvider("Aloo Matar Masala"), skipRateLimit: true }
    );
    expect(unverifiedRec.recipeAvailability).toBe("SAMPLE_UNVERIFIED");
    expect(unverifiedRec.ingredientSummaryJson).toBeNull();
    expect(unverifiedRec.missingDataNotes).toContain("SAMPLE_UNVERIFIED");

    await expect(
      generateMealRecommendation(
        {
          adminUserId: "admin-1",
          actorRole: Role.ADMIN,
          mealDate: "2026-12-20",
          mealType: MealType.LUNCH,
          targetDishToReplace: "Chapati",
          ipAddress: "127.0.0.1",
        },
        { primaryProvider: makeMockProvider("Aloo Matar Masala"), skipRateLimit: true }
      )
    ).rejects.toThrow(BadRequestError);
  });

  it("requires explicit approval, prevents duplicate review/apply, and marks stale when context changes", async () => {
    const rec = await generateMealRecommendation(
      {
        adminUserId: "admin-1",
        actorRole: Role.ADMIN,
        mealDate: "2026-12-20",
        mealType: MealType.LUNCH,
        ipAddress: "127.0.0.1",
      },
      { primaryProvider: makeMockProvider("Mixed Veg Curry"), skipRateLimit: true }
    );

    // Approve without changing menu yet
    const approved = await reviewRecommendation({
      id: rec.id,
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      decision: "APPROVE",
      reviewNote: "Looks good",
      ipAddress: "127.0.0.1",
    });
    expect(approved.status).toBe(RecommendationStatus.APPROVED);
    expect(menuUpserts).toHaveLength(0);

    // Duplicate review fails
    await expect(
      reviewRecommendation({
        id: rec.id,
        actorId: "admin-2",
        actorRole: Role.ADMIN,
        decision: "REJECT",
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(ConflictError);

    // Student count changes before application -> marks STALE and refuses to touch menu
    mockCounts.mockResolvedValueOnce({
      mealDate: "2026-12-20",
      mealType: MealType.LUNCH,
      isLocked: true,
      prepCount: 112,
    });

    await expect(
      applyApprovedRecommendation({
        id: rec.id,
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(/stale/i);

    expect(recStore.get(rec.id)?.status).toBe(RecommendationStatus.STALE);
    expect(menuUpserts).toHaveLength(0);
    expect(auditCalls.map((a) => a.action)).toContain("AI_RECOMMENDATION_MARKED_STALE");
  });
});
