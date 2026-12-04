import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { toggleAdminActiveSchema } from "@/lib/validation/admin";
import { setAdminActiveStatus } from "@/services/admin-management.service";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = toggleAdminActiveSchema.parse(body);

    const updated = await setAdminActiveStatus({
      actorAdminId: user.id,
      targetAdminId: id,
      adminPassword: parsed.adminPassword,
      isActive: parsed.isActive,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ admin: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
