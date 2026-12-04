import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { studentReapplySchema } from "@/lib/validation/admin";
import { reapplyRejectedStudent } from "@/services/approval.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = studentReapplySchema.parse(body);

    const updated = await reapplyRejectedStudent({
      userId: user.id,
      name: parsed.name,
      usn: parsed.usn,
      roomNumber: parsed.roomNumber,
      phone: parsed.phone,
      preferredPlanType: parsed.preferredPlanType,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({
      approvalStatus: updated.approvalStatus,
      message: "Application re-submitted for admin review.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
