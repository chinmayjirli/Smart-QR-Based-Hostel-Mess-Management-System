import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { midPlanLeaveSchema } from "@/lib/validation/phase2";
import { processMidPlanLeave } from "@/services/refund.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = midPlanLeaveSchema.parse(body);

    const res = await processMidPlanLeave({
      adminUserId: user.id,
      studentProfileId: id,
      referenceNote: parsed.referenceNote,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
