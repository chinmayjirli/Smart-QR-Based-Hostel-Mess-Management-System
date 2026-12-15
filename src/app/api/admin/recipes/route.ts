import { MealType, RecipeStatus, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { recipeCreateInputSchema } from "@/lib/recipes/validation";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createRecipe, listRecipes } from "@/services/recipe.service";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.nativeEnum(RecipeStatus).optional(),
  mealCategory: z.nativeEnum(MealType).optional(),
  search: z.string().trim().max(80).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const { searchParams } = new URL(req.url);
    const parsed = querySchema.parse({
      status: searchParams.get("status") ?? undefined,
      mealCategory: searchParams.get("mealCategory") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });
    const result = await listRecipes(parsed);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = recipeCreateInputSchema.parse(body);

    const created = await createRecipe({
      actorId: user.id,
      actorRole: user.role,
      ipAddress: extractClientIp(req.headers),
      displayName: parsed.displayName,
      mealCategory: parsed.mealCategory,
      isVegetarian: parsed.isVegetarian,
      description: parsed.description,
      prepNotes: parsed.prepNotes,
      ingredients: parsed.ingredients,
    });

    return NextResponse.json({ recipe: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
