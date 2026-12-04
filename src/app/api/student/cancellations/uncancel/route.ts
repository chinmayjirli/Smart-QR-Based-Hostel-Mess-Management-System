import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { uncancelMealSchema } from "@/lib/validation/phase2";
import { uncancelMealForStudent } from "@/services/cancellation.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = uncancelMealSchema.parse(body);

    const updated = await uncancelMealForStudent({
      userId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
    });

    return NextResponse.json({ uncancelled: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
