import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { rejectStudentSchema } from "@/lib/validation/admin";
import { rejectPendingStudent } from "@/services/approval.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = rejectStudentSchema.parse(body);

    const result = await rejectPendingStudent({
      profileId: id,
      adminUserId: user.id,
      reason: parsed.reason,
      releaseUsn: parsed.releaseUsn,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
