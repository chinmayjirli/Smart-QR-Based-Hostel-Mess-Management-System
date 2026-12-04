import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { dailyMenuSchema } from "@/lib/validation/phase2";
import { upsertDailyMenu } from "@/services/menu.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = dailyMenuSchema.parse(body);

    const res = await upsertDailyMenu({
      adminUserId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      dishes: parsed.dishes,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
