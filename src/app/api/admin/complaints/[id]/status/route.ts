import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { updateComplaintStatusSchema } from "@/lib/validation/phase2";
import { updateComplaintByAdmin } from "@/services/complaint.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = updateComplaintStatusSchema.parse(body);

    const updated = await updateComplaintByAdmin({
      complaintId: id,
      adminUserId: user.id,
      status: parsed.status,
      adminResponse: parsed.adminResponse ?? undefined,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ complaint: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
