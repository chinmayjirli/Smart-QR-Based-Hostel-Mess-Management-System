import { NextRequest, NextResponse } from "next/server";
import { resolveUserHomeRoute } from "@/lib/auth/route-guard";
import { setSessionCookie, setTrustedDeviceCookie } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { loginOtpSchema } from "@/lib/validation/auth";
import { verifyLoginOtp } from "@/services/auth.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginOtpSchema.parse(body);
    const ipAddress = extractClientIp(req.headers);
    const userAgent = req.headers.get("user-agent");

    const result = await verifyLoginOtp({
      challengeToken: parsed.challengeToken,
      code: parsed.code,
      rememberDevice: parsed.rememberDevice,
      userAgent,
      ipAddress,
    });

    await setSessionCookie(result.session.token, result.session.maxAgeSeconds);
    if (result.newTrustedDeviceToken) {
      await setTrustedDeviceCookie(result.newTrustedDeviceToken);
    }

    return NextResponse.json({
      authenticated: true,
      role: result.role,
      approvalStatus: result.approvalStatus,
      redirectTo: resolveUserHomeRoute({
        role: result.role,
        approvalStatus: result.approvalStatus,
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
