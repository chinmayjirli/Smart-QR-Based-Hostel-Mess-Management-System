import { NextRequest, NextResponse } from "next/server";
import { resolveUserHomeRoute } from "@/lib/auth/route-guard";
import { getTrustedDeviceCookie, setSessionCookie } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { loginPasswordSchema } from "@/lib/validation/auth";
import { loginWithPassword } from "@/services/auth.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginPasswordSchema.parse(body);
    const ipAddress = extractClientIp(req.headers);
    const trustedDeviceCookie = await getTrustedDeviceCookie();

    const result = await loginWithPassword({
      email: parsed.email,
      password: parsed.password,
      trustedDeviceCookie,
      ipAddress,
      portal: parsed.portal,
    });

    if (!result.requiresOtp) {
      await setSessionCookie(result.session.token, result.session.maxAgeSeconds);
      return NextResponse.json({
        requiresOtp: false,
        role: result.role,
        approvalStatus: result.approvalStatus,
        redirectTo: resolveUserHomeRoute({
          role: result.role,
          approvalStatus: result.approvalStatus,
        }),
      });
    }

    return NextResponse.json({
      requiresOtp: true,
      challengeToken: result.challengeToken,
      role: result.role,
      ...(result.demoOtpCode ? { demoOtpCode: result.demoOtpCode } : {}),
      message: result.message,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
