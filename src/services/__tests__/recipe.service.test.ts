import { MealType, RecipeStatus, Role } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, ForbiddenError } from "@/lib/errors";

interface MockIngredientRow {
  id: string;
  recipeId: string;
  name: string;
  normalizedName: string;
  quantityPerServing: number;
  unit: string;
  sortOrder: number;
}

interface MockVersionRow {
  id: string;
  recipeId: string;
  version: number;
  status: RecipeStatus;
  displayName: string;
  ingredientsSnapshotJson: unknown;
  changedById: string | null;
  changeReason: string | null;
}

interface MockRecipeRow {
  id: string;
  normalizedDishName: string;
  displayName: string;
  mealCategory: MealType;
  isVegetarian: boolean;
  description: string | null;
  prepNotes: string | null;
  status: RecipeStatus;
  version: number;
  source: string;
  createdById: string | null;
  editedById: string | null;
  approvedById: string | null;
  approvedAt: Date | null;
}

const { recipeStore, ingredientStore, versionStore, auditCalls } = vi.hoisted(() => ({
  recipeStore: new Map<string, MockRecipeRow>(),
  ingredientStore: new Map<string, MockIngredientRow[]>(),
  versionStore: new Map<string, MockVersionRow[]>(),
  auditCalls: [] as Array<Record<string, unknown>>,
}));

let idSeq = 1;
const nextId = (prefix: string) => `${prefix}_${idSeq++}`;

vi.mock("@/lib/db/prisma", () => {
  const txClient = {
    recipe: {
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; normalizedDishName?: string };
          include?: { ingredients?: unknown };
        }) => {
          const found = where.id
            ? recipeStore.get(where.id)
            : Array.from(recipeStore.values()).find(
                (r) => r.normalizedDishName === where.normalizedDishName
              );
          if (!found) return null;
          return include?.ingredients
            ? { ...found, ingredients: ingredientStore.get(found.id) ?? [] }
            : found;
        }
      ),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = recipeStore.get(where.id);
        if (!found) throw new Error("NotFound");
        return { ...found, ingredients: ingredientStore.get(found.id) ?? [] };
      }),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { normalizedDishName: string; status: RecipeStatus };
        }) => {
          const found = Array.from(recipeStore.values()).find(
            (r) =>
              r.normalizedDishName === where.normalizedDishName && r.status === where.status
          );
          if (!found) return null;
          return { ...found, ingredients: ingredientStore.get(found.id) ?? [] };
        }
      ),
      findMany: vi.fn(async () => Array.from(recipeStore.values())),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = nextId("rec");
        const row: MockRecipeRow = {
          id,
          normalizedDishName: data.normalizedDishName as string,
          displayName: data.displayName as string,
          mealCategory: data.mealCategory as MealType,
          isVegetarian: Boolean(data.isVegetarian ?? true),
          description: (data.description as string | null) ?? null,
          prepNotes: (data.prepNotes as string | null) ?? null,
          status: (data.status as RecipeStatus) ?? RecipeStatus.SAMPLE_UNVERIFIED,
          version: (data.version as number) ?? 1,
          source: (data.source as string) ?? "ADMIN_CUSTOM",
          createdById: (data.createdById as string | null) ?? null,
          editedById: (data.editedById as string | null) ?? null,
          approvedById: null,
          approvedAt: null,
        };
        recipeStore.set(id, row);

        const nestedIngs = (data.ingredients as { create?: Array<Record<string, unknown>> })
          ?.create ?? [];
        const ingRows = nestedIngs.map((ing, idx) => ({
          id: nextId("ing"),
          recipeId: id,
          name: ing.name as string,
          normalizedName: ing.normalizedName as string,
          quantityPerServing: ing.quantityPerServing as number,
          unit: ing.unit as string,
          sortOrder: (ing.sortOrder as number) ?? idx,
        }));
        ingredientStore.set(id, ingRows);

        const nestedVers = (data.versions as { create?: Record<string, unknown> })?.create;
        if (nestedVers) {
          versionStore.set(id, [
            {
              id: nextId("ver"),
              recipeId: id,
              version: nestedVers.version as number,
              status: nestedVers.status as RecipeStatus,
              displayName: nestedVers.displayName as string,
              ingredientsSnapshotJson: nestedVers.ingredientsSnapshotJson,
              changedById: (nestedVers.changedById as string | null) ?? null,
              changeReason: (nestedVers.changeReason as string | null) ?? null,
            },
          ]);
        }

        return { ...row, ingredients: ingRows };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const cur = recipeStore.get(where.id)!;
          const next: MockRecipeRow = {
            ...cur,
            ...(data.displayName !== undefined ? { displayName: data.displayName as string } : {}),
            ...(data.normalizedDishName !== undefined
              ? { normalizedDishName: data.normalizedDishName as string }
              : {}),
            ...(data.mealCategory !== undefined
              ? { mealCategory: data.mealCategory as MealType }
              : {}),
            ...(data.description !== undefined
              ? { description: data.description as string | null }
              : {}),
            ...(data.prepNotes !== undefined ? { prepNotes: data.prepNotes as string | null } : {}),
            ...(data.status !== undefined ? { status: data.status as RecipeStatus } : {}),
            ...(data.version !== undefined ? { version: data.version as number } : {}),
            ...(data.editedById !== undefined ? { editedById: data.editedById as string } : {}),
            ...(data.approvedById !== undefined
              ? { approvedById: data.approvedById as string | null }
              : {}),
            ...(data.approvedAt !== undefined
              ? { approvedAt: data.approvedAt as Date | null }
              : {}),
          };
          recipeStore.set(cur.id, next);

          const nestedIngs = (data.ingredients as { create?: Array<Record<string, unknown>> })
            ?.create;
          if (nestedIngs) {
            ingredientStore.set(
              cur.id,
              nestedIngs.map((ing, idx) => ({
                id: nextId("ing"),
                recipeId: cur.id,
                name: ing.name as string,
                normalizedName: ing.normalizedName as string,
                quantityPerServing: ing.quantityPerServing as number,
                unit: ing.unit as string,
                sortOrder: (ing.sortOrder as number) ?? idx,
              }))
            );
          }
          return { ...next, ingredients: ingredientStore.get(cur.id) ?? [] };
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; version: number; status: RecipeStatus };
          data: Record<string, unknown>;
        }) => {
          const cur = recipeStore.get(where.id);
          if (!cur || cur.version !== where.version || cur.status !== where.status) {
            return { count: 0 };
          }
          recipeStore.set(cur.id, {
            ...cur,
            status: data.status as RecipeStatus,
            version: data.version as number,
            approvedById: data.approvedById as string,
            approvedAt: data.approvedAt as Date,
          });
          return { count: 1 };
        }
      ),
    },
    recipeIngredient: {
      deleteMany: vi.fn(async ({ where }: { where: { recipeId: string } }) => {
        ingredientStore.set(where.recipeId, []);
        return { count: 1 };
      }),
    },
    recipeVersion: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const list = versionStore.get(data.recipeId as string) ?? [];
        const ver: MockVersionRow = {
          id: nextId("ver"),
          recipeId: data.recipeId as string,
          version: data.version as number,
          status: data.status as RecipeStatus,
          displayName: data.displayName as string,
          ingredientsSnapshotJson: data.ingredientsSnapshotJson,
          changedById: (data.changedById as string | null) ?? null,
          changeReason: (data.changeReason as string | null) ?? null,
        };
        list.unshift(ver);
        versionStore.set(data.recipeId as string, list);
        return ver;
      }),
    },
  };

  return {
    prisma: {
      ...txClient,
      $transaction: vi.fn(async (cb: (tx: typeof txClient) => Promise<unknown>) => cb(txClient)),
    },
  };
});

vi.mock("@/repositories/audit-log.repository", () => ({
  auditLogRepository: {
    insert: vi.fn(async (entry: Record<string, unknown>) => {
      auditCalls.push(entry);
      return { id: "audit_1" };
    }),
  },
}));

import {
  approveRecipe,
  createRecipe,
  getApprovedRecipeByDishName,
  seedSampleRecipes,
  updateRecipe,
} from "../recipe.service";

describe("recipe.service (Phase 2 recipe governance & approval)", () => {
  beforeEach(() => {
    recipeStore.clear();
    ingredientStore.clear();
    versionStore.clear();
    auditCalls.length = 0;
  });

  it("restricts recipe creation and approval strictly to Role.ADMIN", async () => {
    await expect(
      createRecipe({
        actorId: "stu-1",
        actorRole: Role.STUDENT,
        ipAddress: "127.0.0.1",
        displayName: "Idli",
        mealCategory: MealType.BREAKFAST,
        isVegetarian: true,
        ingredients: [{ name: "Idli Rice", quantityPerServing: 75, unit: "g" }],
      })
    ).rejects.toThrow(ForbiddenError);

    const created = await createRecipe({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      displayName: "Veg Upma",
      mealCategory: MealType.BREAKFAST,
      isVegetarian: true,
      ingredients: [{ name: "Rava", quantityPerServing: 75, unit: "g" }],
    });

    expect(created.status).toBe(RecipeStatus.DRAFT);
    expect(created.version).toBe(1);

    await expect(
      approveRecipe({
        id: created.id,
        actorId: "stu-1",
        actorRole: Role.STUDENT,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(ForbiddenError);
  });

  it("seeds sample recipes idempotently as SAMPLE_UNVERIFIED and excludes them until admin approves", async () => {
    const firstSeed = await seedSampleRecipes();
    expect(firstSeed.inserted).toBe(63);
    expect(firstSeed.skipped).toBe(0);

    // Unapproved sample recipes must NOT be returned as approved recipes
    const beforeApproval = await getApprovedRecipeByDishName("Chapati");
    expect(beforeApproval).toBeNull();

    const chapati = Array.from(recipeStore.values()).find(
      (r) => r.normalizedDishName === "chapati"
    )!;
    expect(chapati.status).toBe(RecipeStatus.SAMPLE_UNVERIFIED);

    const approved = await approveRecipe({
      id: chapati.id,
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      reviewNote: "Verified kitchen yield",
    });

    expect(approved.status).toBe(RecipeStatus.APPROVED);
    expect(approved.version).toBe(2);
    expect(approved.approvedById).toBe("admin-1");

    const afterApproval = await getApprovedRecipeByDishName("  Chapati ");
    expect(afterApproval?.id).toBe(chapati.id);

    // Duplicate approval must fail with ConflictError
    await expect(
      approveRecipe({
        id: chapati.id,
        actorId: "admin-1",
        actorRole: Role.ADMIN,
        ipAddress: "127.0.0.1",
      })
    ).rejects.toThrow(ConflictError);

    // Re-running sample seed preserves the admin-approved recipe untouched
    const secondSeed = await seedSampleRecipes();
    expect(secondSeed.inserted).toBe(0);
    expect(secondSeed.skipped).toBe(63);
    expect(recipeStore.get(chapati.id)?.status).toBe(RecipeStatus.APPROVED);
  });

  it("increments version, reverts APPROVED edits back to DRAFT, and preserves full version & audit history", async () => {
    const created = await createRecipe({
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      displayName: "Pongal",
      mealCategory: MealType.BREAKFAST,
      isVegetarian: true,
      ingredients: [{ name: "Raw Rice", quantityPerServing: 65, unit: "g" }],
    });

    const approved = await approveRecipe({
      id: created.id,
      actorId: "admin-1",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
    });
    expect(approved.status).toBe(RecipeStatus.APPROVED);
    expect(approved.version).toBe(2);

    const edited = await updateRecipe({
      id: created.id,
      actorId: "admin-2",
      actorRole: Role.ADMIN,
      ipAddress: "127.0.0.1",
      changeReason: "Adjusted rice portion after trial batch",
      ingredients: [
        { name: "Raw Rice", quantityPerServing: 70, unit: "g" },
        { name: "Moong Dal", quantityPerServing: 25, unit: "g" },
      ],
    });

    expect(edited.version).toBe(3);
    expect(edited.status).toBe(RecipeStatus.DRAFT);
    expect(edited.approvedById).toBeNull();
    expect(versionStore.get(created.id)?.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(auditCalls.map((a) => a.action)).toEqual([
      "RECIPE_CREATED",
      "RECIPE_APPROVED",
      "RECIPE_UPDATED",
    ]);
  });
});
