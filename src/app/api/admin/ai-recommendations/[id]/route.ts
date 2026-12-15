import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getRecommendationById } from "@/services/ai-recommendation.service";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const recommendation = await getRecommendationById(id);
    return NextResponse.json({ recommendation });
  } catch (err) {
    return handleApiError(err);
  }
}
