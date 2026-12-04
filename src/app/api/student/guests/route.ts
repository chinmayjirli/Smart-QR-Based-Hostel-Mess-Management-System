import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { prebookGuestsSchema } from "@/lib/validation/phase2";
import { listStudentGuestBookings, prebookGuestsForStudent } from "@/services/guest.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const bookings = await listStudentGuestBookings(user.id);
    return NextResponse.json({ bookings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = prebookGuestsSchema.parse(body);

    const created = await prebookGuestsForStudent({
      userId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      guestCount: parsed.guestCount,
      paymentMode: parsed.paymentMode,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ booking: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
