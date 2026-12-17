import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { cancelMealsSchema } from "@/lib/validation/phase2";
import { cancelMealSlotsForStudent, cancelMealsForStudent } from "@/services/cancellation.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = cancelMealsSchema.parse(body);

    if ("slots" in parsed) {
      const outcome = await cancelMealSlotsForStudent({
        userId: user.id,
        slots: parsed.slots,
        ipAddress: extractClientIp(req.headers),
      });

      if (
        outcome.cancelled.length === 0 &&
        outcome.alreadyCancelled.length === 0 &&
        outcome.failed.length > 0
      ) {
        return NextResponse.json(
          {
            error: {
              code: outcome.failed[0]!.code,
              message: outcome.failed[0]!.message,
            },
            ...outcome,
          },
          { status: 400 }
        );
      }

      return NextResponse.json(outcome);
    }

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
