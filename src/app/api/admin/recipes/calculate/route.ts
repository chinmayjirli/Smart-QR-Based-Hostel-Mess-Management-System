import { MealType, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { calculateAuthoritativeMealIngredients } from "@/lib/ai/ingredient-calculator";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  mealDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "mealDate must be YYYY-MM-DD.")
    .optional(),
  mealType: z.nativeEnum(MealType),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const { searchParams } = new URL(req.url);
    const parsed = querySchema.parse({
      mealDate: searchParams.get("mealDate") ?? undefined,
      mealType: searchParams.get("mealType") ?? undefined,
    });

    const result = await calculateAuthoritativeMealIngredients({
      mealDate: parsed.mealDate ?? toIstDateString(),
      mealType: parsed.mealType,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
