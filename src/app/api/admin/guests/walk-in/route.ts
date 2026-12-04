import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { walkInGuestSchema } from "@/lib/validation/phase2";
import { recordWalkInGuest } from "@/services/guest.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = walkInGuestSchema.parse(body);

    const guest = await recordWalkInGuest({
      adminUserId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      guestCount: parsed.guestCount,
      paymentMode: parsed.paymentMode,
      hostMessId: parsed.hostMessId,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ guest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
