import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { cancelMealsSchema } from "@/lib/validation/phase2";
import { cancelMealsForStudent } from "@/services/cancellation.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = cancelMealsSchema.parse(body);

    const results = await cancelMealsForStudent({
      userId: user.id,
      dates: parsed.dates,
      meals: parsed.meals,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ cancelled: results });
  } catch (err) {
    return handleApiError(err);
  }
}
