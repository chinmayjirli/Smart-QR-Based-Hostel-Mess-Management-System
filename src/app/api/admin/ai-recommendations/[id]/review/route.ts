import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import {
  reviewRecommendation,
  reviewRecommendationRequestSchema,
} from "@/services/ai-recommendation.service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = reviewRecommendationRequestSchema.parse(body);

    const updated = await reviewRecommendation({
      id,
      actorId: user.id,
      actorRole: user.role,
      decision: parsed.decision,
      reviewNote: parsed.reviewNote,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ recommendation: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
