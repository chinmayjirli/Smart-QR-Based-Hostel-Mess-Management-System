import { MealType, Prisma, PrismaClient, RecipeStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { SAMPLE_14_DAY_VEG_RECIPES } from "@/lib/recipes/sample-recipes";
import {
  normalizeRecipeKey,
  recipeApproveInputSchema,
  recipeCreateInputSchema,
  recipeUpdateInputSchema,
} from "@/lib/recipes/validation";
import { auditLogRepository } from "@/repositories/audit-log.repository";

function assertAdminRole(actorRole: Role) {
  if (actorRole !== Role.ADMIN) {
    throw new ForbiddenError("Only administrators can create, modify, or approve recipes.");
  }
}

export async function listRecipes(filters?: {
  status?: RecipeStatus;
  mealCategory?: MealType;
  search?: string;
}) {
  const where: Prisma.RecipeWhereInput = {};
  if (filters?.status) where.status = filters.status;
  if (filters?.mealCategory) where.mealCategory = filters.mealCategory;
  if (filters?.search?.trim()) {
    where.displayName = { contains: filters.search.trim(), mode: "insensitive" };
  }

  const [recipes, groupedCounts] = await Promise.all([
    prisma.recipe.findMany({
      where,
      include: {
        ingredients: { orderBy: { sortOrder: "asc" } },
      },
      orderBy: [{ status: "asc" }, { displayName: "asc" }],
    }),
    prisma.recipe.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);

  const counts = {
    total: 0,
    approved: 0,
    sampleUnverified: 0,
    draft: 0,
    archived: 0,
  };
  for (const row of groupedCounts) {
    counts.total += row._count._all;
    if (row.status === RecipeStatus.APPROVED) counts.approved = row._count._all;
    else if (row.status === RecipeStatus.SAMPLE_UNVERIFIED) counts.sampleUnverified = row._count._all;
    else if (row.status === RecipeStatus.DRAFT) counts.draft = row._count._all;
    else if (row.status === RecipeStatus.ARCHIVED) counts.archived = row._count._all;
  }

  return { recipes, counts };
}

export async function getRecipeById(id: string) {
  const recipe = await prisma.recipe.findUnique({
    where: { id },
    include: {
      ingredients: { orderBy: { sortOrder: "asc" } },
      versions: { orderBy: { version: "desc" } },
    },
  });
  if (!recipe) {
    throw new NotFoundError("Recipe not found.");
  }
  return recipe;
}

export async function getApprovedRecipeByDishName(dishName: string) {
  const { normalized } = normalizeRecipeKey(dishName);
  return prisma.recipe.findFirst({
    where: {
      normalizedDishName: normalized,
      status: RecipeStatus.APPROVED,
    },
    include: {
      ingredients: { orderBy: { sortOrder: "asc" } },
    },
  });
}

export async function createRecipe(input: {
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  displayName: string;
  mealCategory: MealType;
  isVegetarian: boolean;
  description?: string | null;
  prepNotes?: string | null;
  ingredients: Array<{ name: string; quantityPerServing: number; unit: string }>;
}) {
  assertAdminRole(input.actorRole);

  const parsed = recipeCreateInputSchema.parse({
    displayName: input.displayName,
    mealCategory: input.mealCategory,
    isVegetarian: input.isVegetarian,
    description: input.description ?? null,
    prepNotes: input.prepNotes ?? null,
    ingredients: input.ingredients,
  });

  const { display, normalized } = normalizeRecipeKey(parsed.displayName);
  const existing = await prisma.recipe.findUnique({
    where: { normalizedDishName: normalized },
  });
  if (existing) {
    throw new ConflictError(`Recipe "${existing.displayName}" already exists.`);
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.recipe.create({
      data: {
        normalizedDishName: normalized,
        displayName: display,
        mealCategory: parsed.mealCategory,
        isVegetarian: true,
        description: parsed.description ?? null,
        prepNotes: parsed.prepNotes ?? null,
        status: RecipeStatus.DRAFT,
        version: 1,
        source: "ADMIN_CUSTOM",
        createdById: input.actorId,
        editedById: input.actorId,
        ingredients: {
          create: parsed.ingredients.map((item, idx) => {
            const normIng = normalizeRecipeKey(item.name);
            return {
              name: normIng.display,
              normalizedName: normIng.normalized,
              quantityPerServing: item.quantityPerServing,
              unit: item.unit,
              sortOrder: idx,
            };
          }),
        },
      },
      include: { ingredients: { orderBy: { sortOrder: "asc" } } },
    });

    await tx.recipeVersion.create({
      data: {
        recipeId: created.id,
        version: created.version,
        displayName: created.displayName,
        mealCategory: created.mealCategory,
        isVegetarian: created.isVegetarian,
        description: created.description,
        prepNotes: created.prepNotes,
        status: created.status,
        ingredientsSnapshotJson: created.ingredients.map((ing) => ({
          name: ing.name,
          quantityPerServing: ing.quantityPerServing,
          unit: ing.unit,
        })) as unknown as Prisma.InputJsonValue,
        changedById: input.actorId,
        changeReason: "Initial draft created",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "RECIPE_CREATED",
        targetType: "Recipe",
        targetId: created.id,
        afterJson: {
          displayName: created.displayName,
          status: created.status,
          version: created.version,
          ingredientCount: created.ingredients.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return created;
  });
}

export async function updateRecipe(input: {
  id: string;
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  displayName?: string;
  mealCategory?: MealType;
  isVegetarian?: boolean;
  description?: string | null;
  prepNotes?: string | null;
  changeReason?: string;
  ingredients?: Array<{ name: string; quantityPerServing: number; unit: string }>;
}) {
  assertAdminRole(input.actorRole);

  const parsed = recipeUpdateInputSchema.parse({
    displayName: input.displayName,
    mealCategory: input.mealCategory,
    isVegetarian: input.isVegetarian,
    description: input.description,
    prepNotes: input.prepNotes,
    changeReason: input.changeReason,
    ingredients: input.ingredients,
  });

  const existing = await prisma.recipe.findUnique({
    where: { id: input.id },
    include: { ingredients: { orderBy: { sortOrder: "asc" } } },
  });
  if (!existing) {
    throw new NotFoundError("Recipe not found.");
  }

  const nextName = parsed.displayName ? normalizeRecipeKey(parsed.displayName) : null;
  if (nextName && nextName.normalized !== existing.normalizedDishName) {
    const collision = await prisma.recipe.findUnique({
      where: { normalizedDishName: nextName.normalized },
    });
    if (collision) {
      throw new ConflictError(`Another recipe named "${collision.displayName}" already exists.`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const nextVersion = existing.version + 1;
    // Any edit to an APPROVED recipe moves the updated version back to DRAFT until explicitly re-approved.
    const nextStatus =
      existing.status === RecipeStatus.APPROVED ? RecipeStatus.DRAFT : existing.status;

    if (parsed.ingredients) {
      await tx.recipeIngredient.deleteMany({ where: { recipeId: existing.id } });
    }

    const updated = await tx.recipe.update({
      where: { id: existing.id },
      data: {
        ...(nextName
          ? { displayName: nextName.display, normalizedDishName: nextName.normalized }
          : {}),
        ...(parsed.mealCategory ? { mealCategory: parsed.mealCategory } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.prepNotes !== undefined ? { prepNotes: parsed.prepNotes } : {}),
        status: nextStatus,
        version: nextVersion,
        editedById: input.actorId,
        approvedById: null,
        approvedAt: null,
        ...(parsed.ingredients
          ? {
              ingredients: {
                create: parsed.ingredients.map((item, idx) => {
                  const normIng = normalizeRecipeKey(item.name);
                  return {
                    name: normIng.display,
                    normalizedName: normIng.normalized,
                    quantityPerServing: item.quantityPerServing,
                    unit: item.unit,
                    sortOrder: idx,
                  };
                }),
              },
            }
          : {}),
      },
      include: { ingredients: { orderBy: { sortOrder: "asc" } } },
    });

    await tx.recipeVersion.create({
      data: {
        recipeId: updated.id,
        version: updated.version,
        displayName: updated.displayName,
        mealCategory: updated.mealCategory,
        isVegetarian: updated.isVegetarian,
        description: updated.description,
        prepNotes: updated.prepNotes,
        status: updated.status,
        ingredientsSnapshotJson: updated.ingredients.map((ing) => ({
          name: ing.name,
          quantityPerServing: ing.quantityPerServing,
          unit: ing.unit,
        })) as unknown as Prisma.InputJsonValue,
        changedById: input.actorId,
        changeReason: parsed.changeReason ?? "Recipe updated by admin",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "RECIPE_UPDATED",
        targetType: "Recipe",
        targetId: updated.id,
        beforeJson: {
          displayName: existing.displayName,
          status: existing.status,
          version: existing.version,
          ingredientCount: existing.ingredients.length,
        },
        afterJson: {
          displayName: updated.displayName,
          status: updated.status,
          version: updated.version,
          ingredientCount: updated.ingredients.length,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return updated;
  });
}

export async function approveRecipe(input: {
  id: string;
  actorId: string;
  actorRole: Role;
  ipAddress: string;
  reviewNote?: string;
  now?: Date;
  dbClient?: PrismaClient;
}) {
  assertAdminRole(input.actorRole);
  const parsed = recipeApproveInputSchema.parse({ reviewNote: input.reviewNote });
  const now = input.now ?? new Date();
  const client = input.dbClient ?? prisma;

  return client.$transaction(async (tx) => {
    const existing = await tx.recipe.findUnique({
      where: { id: input.id },
      include: { ingredients: { orderBy: { sortOrder: "asc" } } },
    });
    if (!existing) {
      throw new NotFoundError("Recipe not found.");
    }
    if (existing.status === RecipeStatus.ARCHIVED) {
      throw new BadRequestError("Archived recipes cannot be approved.");
    }
    if (existing.status === RecipeStatus.APPROVED) {
      throw new ConflictError("Recipe is already approved at its current version.");
    }
    if (!existing.isVegetarian) {
      throw new BadRequestError("Only vegetarian recipes can be approved.");
    }
    if (existing.ingredients.length === 0) {
      throw new BadRequestError("Recipe must have at least one valid ingredient before approval.");
    }

    const nextVersion = existing.version + 1;
    const lockResult = await tx.recipe.updateMany({
      where: {
        id: existing.id,
        version: existing.version,
        status: existing.status,
      },
      data: {
        status: RecipeStatus.APPROVED,
        version: nextVersion,
        approvedById: input.actorId,
        approvedAt: now,
      },
    });

    if (lockResult.count === 0) {
      throw new ConflictError("Recipe was modified or approved concurrently. Refresh and retry.");
    }

    const approved = await tx.recipe.findUniqueOrThrow({
      where: { id: existing.id },
      include: { ingredients: { orderBy: { sortOrder: "asc" } } },
    });

    await tx.recipeVersion.create({
      data: {
        recipeId: approved.id,
        version: approved.version,
        displayName: approved.displayName,
        mealCategory: approved.mealCategory,
        isVegetarian: approved.isVegetarian,
        description: approved.description,
        prepNotes: approved.prepNotes,
        status: RecipeStatus.APPROVED,
        ingredientsSnapshotJson: approved.ingredients.map((ing) => ({
          name: ing.name,
          quantityPerServing: ing.quantityPerServing,
          unit: ing.unit,
        })) as unknown as Prisma.InputJsonValue,
        changedById: input.actorId,
        changeReason: parsed.reviewNote ?? "Approved by admin for kitchen calculations",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.actorId,
        actorRole: Role.ADMIN,
        action: "RECIPE_APPROVED",
        targetType: "Recipe",
        targetId: approved.id,
        beforeJson: { status: existing.status, version: existing.version },
        afterJson: {
          status: approved.status,
          version: approved.version,
          approvedAt: now.toISOString(),
          reviewNote: parsed.reviewNote ?? null,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    return approved;
  });
}

/**
 * Idempotent, non-destructive sample recipe seeder.
 * Inserts only missing dishes from SAMPLE_14_DAY_VEG_RECIPES, always tagged SAMPLE_UNVERIFIED.
 * Never deletes or overwrites existing/approved admin recipes.
 */
export async function seedSampleRecipes(
  client: Pick<Prisma.TransactionClient, "recipe"> = prisma
): Promise<{ inserted: number; skipped: number; totalCatalog: number }> {
  const existing = await client.recipe.findMany({
    select: { normalizedDishName: true },
  });
  const existingSet = new Set(existing.map((r) => r.normalizedDishName));

  let inserted = 0;
  let skipped = 0;

  for (const spec of SAMPLE_14_DAY_VEG_RECIPES) {
    const { display, normalized } = normalizeRecipeKey(spec.displayName);
    if (existingSet.has(normalized)) {
      skipped += 1;
      continue;
    }

    await client.recipe.create({
      data: {
        normalizedDishName: normalized,
        displayName: display,
        mealCategory: spec.mealCategory,
        isVegetarian: true,
        description: spec.description,
        prepNotes: spec.prepNotes,
        status: RecipeStatus.SAMPLE_UNVERIFIED,
        version: 1,
        source: "CURATED_SAMPLE",
        ingredients: {
          create: spec.ingredients.map((ing, idx) => {
            const normIng = normalizeRecipeKey(ing.name);
            return {
              name: normIng.display,
              normalizedName: normIng.normalized,
              quantityPerServing: ing.quantityPerServing,
              unit: ing.unit,
              sortOrder: idx,
            };
          }),
        },
        versions: {
          create: {
            version: 1,
            displayName: display,
            mealCategory: spec.mealCategory,
            isVegetarian: true,
            description: spec.description,
            prepNotes: spec.prepNotes,
            status: RecipeStatus.SAMPLE_UNVERIFIED,
            ingredientsSnapshotJson: spec.ingredients.map((ing) => ({
              name: ing.name,
              quantityPerServing: ing.quantityPerServing,
              unit: ing.unit,
            })) as unknown as Prisma.InputJsonValue,
            changeReason: "Seeded unverified 14-day sample baseline",
          },
        },
      },
    });
    existingSet.add(normalized);
    inserted += 1;
  }

  return {
    inserted,
    skipped,
    totalCatalog: SAMPLE_14_DAY_VEG_RECIPES.length,
  };
}
