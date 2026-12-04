import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { editApprovalSchema } from "@/lib/validation/admin";
import { editApprovalSubscription } from "@/services/approval.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = editApprovalSchema.parse(body);

    const updated = await editApprovalSubscription({
      profileId: id,
      subscriptionId: parsed.subscriptionId,
      adminUserId: user.id,
      adminPassword: parsed.adminPassword,
      planType: parsed.planType,
      amountPaidPaise: parsed.amountPaidRupees,
      paymentMode: parsed.paymentMode,
      referenceNote: parsed.referenceNote,
      startDate: parsed.startDate,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ subscription: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
