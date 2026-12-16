import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { qrAvailabilityQuerySchema, qrPassRequestSchema } from "@/lib/validation/phase2";
import { getStudentDailyQrAvailability, issueOrGetStudentQrPass } from "@/services/qr.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const dateParam = req.nextUrl.searchParams.get("date") ?? undefined;
    const parsed = qrAvailabilityQuerySchema.parse({ date: dateParam });

    const availability = await getStudentDailyQrAvailability({
      userId: user.id,
      mealDate: parsed.date,
    });

    return NextResponse.json(availability);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = qrPassRequestSchema.parse(body);

    const pass = await issueOrGetStudentQrPass({
      userId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
    });

    return NextResponse.json(pass);
  } catch (err) {
    return handleApiError(err);
  }
}
