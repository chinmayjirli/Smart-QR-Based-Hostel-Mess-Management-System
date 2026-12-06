import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { requestAddAdminOtpSchema } from "@/lib/validation/admin";
import { requestAddAdminOtp } from "@/services/admin-management.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = requestAddAdminOtpSchema.parse(body);

    const res = await requestAddAdminOtp(user.id, parsed.adminPassword);
    return NextResponse.json(res);
  } catch (err) {
    return handleApiError(err);
  }
}
