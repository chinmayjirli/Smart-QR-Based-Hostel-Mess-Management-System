import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { otpVerifySchema } from "@/lib/validation/auth";
import { verifyRegistrationOtp } from "@/services/auth.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = otpVerifySchema.parse(body);
    const ipAddress = extractClientIp(req.headers);

    const result = await verifyRegistrationOtp({
      email: parsed.email,
      code: parsed.code,
      ipAddress,
    });

    await setSessionCookie(result.session.token, result.session.maxAgeSeconds);

    return NextResponse.json({
      verified: true,
      role: result.role,
      approvalStatus: result.approvalStatus,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
