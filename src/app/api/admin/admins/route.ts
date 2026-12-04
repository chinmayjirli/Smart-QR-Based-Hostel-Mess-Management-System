import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { createAdminSchema } from "@/lib/validation/admin";
import { addAdminAccount, listAdmins } from "@/services/admin-management.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const admins = await listAdmins();
    return NextResponse.json({ admins });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = createAdminSchema.parse(body);

    const created = await addAdminAccount({
      actorAdminId: user.id,
      adminPassword: parsed.adminPassword,
      otpCode: parsed.otpCode,
      newAdminName: parsed.name,
      newAdminEmail: parsed.email,
      newAdminPassword: parsed.password,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ admin: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
