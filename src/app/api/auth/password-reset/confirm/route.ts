import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { passwordResetConfirmSchema } from "@/lib/validation/auth";
import { confirmPasswordReset } from "@/services/auth.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = passwordResetConfirmSchema.parse(body);
    const ipAddress = extractClientIp(req.headers);

    const result = await confirmPasswordReset({
      email: parsed.email,
      code: parsed.code,
      newPassword: parsed.newPassword,
      ipAddress,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
