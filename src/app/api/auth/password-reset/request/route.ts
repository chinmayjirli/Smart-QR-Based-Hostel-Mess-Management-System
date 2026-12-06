import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { passwordResetRequestSchema } from "@/lib/validation/auth";
import { requestPasswordReset } from "@/services/auth.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = passwordResetRequestSchema.parse(body);
    const ipAddress = extractClientIp(req.headers);

    const result = await requestPasswordReset({
      email: parsed.email,
      turnstileToken: parsed.turnstileToken,
      ipAddress,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
