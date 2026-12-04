import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { markRefundPaidSchema } from "@/lib/validation/phase2";
import { markStudentRefundPaid } from "@/services/refund.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = markRefundPaidSchema.parse(body);

    const record = await markStudentRefundPaid({
      adminUserId: user.id,
      termId: parsed.termId,
      studentProfileId: parsed.studentProfileId,
      referenceNote: parsed.referenceNote,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ refund: record });
  } catch (err) {
    return handleApiError(err);
  }
}
