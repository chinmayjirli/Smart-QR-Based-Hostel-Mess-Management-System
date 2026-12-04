import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { templateMenuSchema } from "@/lib/validation/phase2";
import { upsertWeeklyTemplate } from "@/services/menu.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = templateMenuSchema.parse(body);

    const template = await upsertWeeklyTemplate({
      adminUserId: user.id,
      dayOfWeek: parsed.dayOfWeek,
      mealType: parsed.mealType,
      dishes: parsed.dishes,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ template });
  } catch (err) {
    return handleApiError(err);
  }
}
