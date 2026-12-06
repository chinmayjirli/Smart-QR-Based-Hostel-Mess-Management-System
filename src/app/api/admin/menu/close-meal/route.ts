import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { closeMealSchema } from "@/lib/validation/phase2";
import { closeMealForAll } from "@/services/cancellation.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = closeMealSchema.parse(body);

    const res = await closeMealForAll({
      adminUserId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      reason: parsed.reason,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
