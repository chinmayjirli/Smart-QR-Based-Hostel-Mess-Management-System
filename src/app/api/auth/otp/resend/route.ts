import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { otpResendSchema } from "@/lib/validation/auth";
import { resendOtpChallenge } from "@/services/auth.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = otpResendSchema.parse(body);
    const ipAddress = extractClientIp(req.headers);

    const result = await resendOtpChallenge({
      email: parsed.email,
      purpose: parsed.purpose,
      challengeToken: parsed.challengeToken,
      ipAddress,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
