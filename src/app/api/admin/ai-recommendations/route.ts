import { MealType, RecommendationStatus, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import {
  generateMealRecommendation,
  generateRecommendationRequestSchema,
  listRecommendations,
} from "@/services/ai-recommendation.service";

export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  status: z.nativeEnum(RecommendationStatus).optional(),
  mealDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  mealType: z.nativeEnum(MealType).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const { searchParams } = new URL(req.url);
    const parsed = listQuerySchema.parse({
      status: searchParams.get("status") ?? undefined,
      mealDate: searchParams.get("mealDate") ?? undefined,
      mealType: searchParams.get("mealType") ?? undefined,
    });

    const data = await listRecommendations(parsed);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = generateRecommendationRequestSchema.parse(body);

    const created = await generateMealRecommendation({
      adminUserId: user.id,
      actorRole: user.role,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      targetDishToReplace: parsed.targetDishToReplace,
      instructions: parsed.instructions,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ recommendation: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
