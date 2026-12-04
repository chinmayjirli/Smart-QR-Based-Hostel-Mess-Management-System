import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { adminMealToggleSchema } from "@/lib/validation/phase2";
import { adminToggleStudentMeal } from "@/services/cancellation.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = adminMealToggleSchema.parse(body);

    const res = await adminToggleStudentMeal({
      adminUserId: user.id,
      studentProfileId: id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      action: parsed.action,
      reason: parsed.reason,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
