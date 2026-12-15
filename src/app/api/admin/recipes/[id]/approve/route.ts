import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { recipeApproveInputSchema } from "@/lib/recipes/validation";
import { extractClientIp } from "@/lib/security/rate-limit";
import { approveRecipe } from "@/services/recipe.service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = recipeApproveInputSchema.parse(body);

    const approved = await approveRecipe({
      id,
      actorId: user.id,
      actorRole: user.role,
      ipAddress: extractClientIp(req.headers),
      reviewNote: parsed.reviewNote,
    });

    return NextResponse.json({ recipe: approved });
  } catch (err) {
    return handleApiError(err);
  }
}
