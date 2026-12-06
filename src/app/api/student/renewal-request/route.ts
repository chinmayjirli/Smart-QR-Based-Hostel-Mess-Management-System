import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { requestStudentRenewal } from "@/services/lifecycle.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    await requestStudentRenewal(user.id, extractClientIp(req.headers));
    return NextResponse.json({ requested: true });
  } catch (err) {
    return handleApiError(err);
  }
}
