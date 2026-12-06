import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { isDemoOtpHelperEnabled } from "@/lib/env";
import { handleApiError } from "@/lib/errors";
import { getLatestDemoOtps } from "@/services/otp.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  if (process.env.NODE_ENV === "production" || !isDemoOtpHelperEnabled()) {
    return NextResponse.json({ error: { message: "Not found." } }, { status: 404 });
  }

  try {
    await requireAuth(Role.ADMIN);
    const otps = await getLatestDemoOtps(5);
    return NextResponse.json(
      { otps },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
