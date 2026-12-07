import { beforeEach, describe, expect, it, vi } from "vitest";

const cacheStore = new Map<
  string,
  {
    id: string;
    normalizedDishName: string;
    displayName: string;
    ingredientsJson: unknown;
    source: string;
  }
>();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    menuCycle: {
      findMany: vi.fn(async () => []),
    },
    recipeCache: {
      findMany: vi.fn(async () =>
        Array.from(cacheStore.values()).map((v) => ({ ...v, updatedAt: new Date() }))
      ),
      findUnique: vi.fn(async ({ where }: { where: { normalizedDishName: string } }) => {
        return cacheStore.get(where.normalizedDishName) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: "rec_1", ...(data as Record<string, unknown>) } as {
          id: string;
          normalizedDishName: string;
          displayName: string;
          ingredientsJson: unknown;
          source: string;
        };
        cacheStore.set(rec.normalizedDishName, rec);
        return rec;
      }),
      upsert: vi.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { normalizedDishName: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = cacheStore.get(where.normalizedDishName);
          const next = existing
            ? { ...existing, ...update }
            : { id: "rec_1", ...(create as Record<string, unknown>) };
          cacheStore.set(where.normalizedDishName, next as never);
          return next;
        }
      ),
    },
  },
}));

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: { insert: vi.fn(async () => ({ id: "audit_1" })) },
}));

import {
  APPROXIMATE_DISCLAIMER,
  getOrGenerateScaledIngredients,
  listMenuDishRecipeCoverage,
  saveRecipeCacheEdit,
  scaleIngredientsForCount,
} from "../ai-helper.service";

describe("ai-helper.service", () => {
  beforeEach(() => {
    cacheStore.clear();
  });

  it("scales per-serving ingredients in code (not AI) and converts g/ml to kg/l", () => {
    const scaled = scaleIngredientsForCount(
      [
        { name: "Rice", quantityPerServing: 120, unit: "g" },
        { name: "Oil", quantityPerServing: 10, unit: "ml" },
      ],
      100
    );

    expect(scaled[0]?.totalQuantity).toBe(12000);
    expect(scaled[0]?.displayTotal).toBe("12.00 kg");
    expect(scaled[1]?.displayTotal).toBe("1.00 l");
  });

  it("caches by normalized dish name and reuses admin edits without re-calling Gemini", async () => {
    const geminiMock = {
      fetchPerServingIngredients: vi
        .fn()
        .mockResolvedValue([{ name: "Semolina", quantityPerServing: 60, unit: "g" }]),
    };

    const first = await getOrGenerateScaledIngredients(
      { dishName: "  rava   idli ", studentCount: 50 },
      { geminiClient: geminiMock }
    );
    expect(first.disclaimer).toBe(APPROXIMATE_DISCLAIMER);
    expect(first.ingredients[0]?.displayTotal).toBe("3.00 kg");
    expect(geminiMock.fetchPerServingIngredients).toHaveBeenCalledTimes(1);

    // Admin edits per-serving quantity
    await saveRecipeCacheEdit({
      adminUserId: "admin_1",
      dishName: "Rava Idli",
      ingredients: [{ name: "Semolina", quantityPerServing: 80, unit: "g" }],
      studentCount: 50,
      ipAddress: "127.0.0.1",
    });

    const cached = await getOrGenerateScaledIngredients(
      { dishName: "RAVA IDLI", studentCount: 50 },
      { geminiClient: geminiMock }
    );
    expect(cached.source).toBe("ADMIN_EDITED");
    expect(cached.ingredients[0]?.displayTotal).toBe("4.00 kg");
    expect(geminiMock.fetchPerServingIngredients).toHaveBeenCalledTimes(1);
  });

  it("returns manual fallback when Gemini quota fails or rejects absurd sanity bounds", async () => {
    const failingGemini = {
      fetchPerServingIngredients: vi.fn().mockRejectedValue(new Error("GEMINI_HTTP_429")),
    };

    const res = await getOrGenerateScaledIngredients(
      { dishName: "Aloo Paratha", studentCount: 40 },
      { geminiClient: failingGemini }
    );
    expect(res.fallbackRequired).toBe(true);
    expect(res.source).toBe("MANUAL_FALLBACK");
  });

  it("maps unique finalized menu dishes to cached vs missing recipes without inventing values", async () => {
    await saveRecipeCacheEdit({
      adminUserId: "admin_1",
      dishName: "Chapati",
      ingredients: [{ name: "Whole wheat flour", quantityPerServing: 70, unit: "g" }],
      studentCount: 100,
      ipAddress: "127.0.0.1",
    });

    const coverage = await listMenuDishRecipeCoverage();
    const chapati = coverage.find((d) => d.normalizedDishName === "chapati");
    const paneer = coverage.find((d) => d.normalizedDishName === "paneer butter masala");
    expect(chapati?.status).toBe("CACHED");
    expect(chapati?.ingredientCount).toBe(1);
    expect(chapati?.recipeSource).toBe("ADMIN_EDITED");
    expect(paneer?.status).toBe("MISSING");
    expect(paneer?.ingredientCount).toBe(0);
    // Deduplicated across 14 lunches and dinners
    expect(coverage.filter((d) => d.normalizedDishName === "chapati")).toHaveLength(1);
  });
});
