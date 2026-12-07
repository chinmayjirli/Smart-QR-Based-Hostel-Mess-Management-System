import { MealType, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/env";
import { ForbiddenError, handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { demoResetTodayScans } from "@/services/qr.service";

const demoResetSchema = z.object({
  mealType: z.nativeEnum(MealType),
});

export async function POST(req: NextRequest) {
  try {
    if (!isDemoMode()) {
      throw new ForbiddenError("Demo scan reset is unavailable outside non-production DEMO_MODE.");
    }
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = demoResetSchema.parse(body);

    const res = await demoResetTodayScans({
      adminUserId: user.id,
      mealType: parsed.mealType,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
