import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { renewSubscriptionSchema } from "@/lib/validation/phase2";
import { renewStudentSubscription } from "@/services/lifecycle.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = renewSubscriptionSchema.parse(body);

    const subscription = await renewStudentSubscription({
      studentProfileId: id,
      adminUserId: user.id,
      planType: parsed.planType,
      amountPaidPaise: parsed.amountPaidRupees,
      paymentMode: parsed.paymentMode,
      referenceNote: parsed.referenceNote,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ subscription });
  } catch (err) {
    return handleApiError(err);
  }
}
