import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { reopenMealSchema } from "@/lib/validation/phase2";
import { reopenMealForAll } from "@/services/cancellation.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = reopenMealSchema.parse(body);

    const result = await reopenMealForAll({
      adminUserId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      reason: parsed.reason,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ result });
  } catch (err) {
    return handleApiError(err);
  }
}
