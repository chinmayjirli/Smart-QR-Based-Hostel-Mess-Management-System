import { MealType, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { istDateStringSchema } from "@/lib/validation/admin";
import { submitMealRating } from "@/services/rating.service";

const ratingSchema = z.object({
  mealDate: istDateStringSchema,
  mealType: z.nativeEnum(MealType),
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(400).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = ratingSchema.parse(body);

    const rating = await submitMealRating({
      userId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      score: parsed.score,
      comment: parsed.comment,
    });

    return NextResponse.json({ rating }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
