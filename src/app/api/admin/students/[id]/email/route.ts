import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { adminUpdateStudentEmailSchema } from "@/lib/validation/admin";
import { adminUpdateStudentEmail } from "@/services/admin-management.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = adminUpdateStudentEmailSchema.parse(body);

    const result = await adminUpdateStudentEmail({
      actorAdminId: user.id,
      studentProfileId: id,
      newEmail: parsed.newEmail,
      reason: parsed.reason,
      isLostEmailRecovery: parsed.isLostEmailRecovery,
      adminPassword: parsed.adminPassword,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
