import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { approveStudentSchema } from "@/lib/validation/admin";
import { approvePendingStudent } from "@/services/approval.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = approveStudentSchema.parse(body);

    const result = await approvePendingStudent({
      profileId: id,
      adminUserId: user.id,
      planType: parsed.planType,
      amountPaidPaise: parsed.amountPaidRupees,
      paymentMode: parsed.paymentMode,
      referenceNote: parsed.referenceNote,
      startDate: parsed.startDate,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
