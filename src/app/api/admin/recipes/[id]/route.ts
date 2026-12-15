import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { recipeUpdateInputSchema } from "@/lib/recipes/validation";
import { extractClientIp } from "@/lib/security/rate-limit";
import { getRecipeById, updateRecipe } from "@/services/recipe.service";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const recipe = await getRecipeById(id);
    return NextResponse.json({ recipe });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = recipeUpdateInputSchema.parse(body);

    const updated = await updateRecipe({
      id,
      actorId: user.id,
      actorRole: user.role,
      ipAddress: extractClientIp(req.headers),
      ...parsed,
    });

    return NextResponse.json({ recipe: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
