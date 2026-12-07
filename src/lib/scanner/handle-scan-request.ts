import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, requireAuth, setSessionCookie } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/env";
import { handleApiError } from "@/lib/errors";
import { enforceAdminScanRateLimit, extractClientIp } from "@/lib/security/rate-limit";
import { scanQrSchema } from "@/lib/validation/phase2";
import { getOpenMealWindowForScanner } from "@/services/lifecycle.service";
import { scanQrPass } from "@/services/qr.service";

export async function handleAdminScanRequest(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    await enforceAdminScanRateLimit(user.id);

    const body = await req.json();
    const parsed = scanQrSchema.parse(body);

    const openWindow = await getOpenMealWindowForScanner();
    if (openWindow.isOpen && openWindow.windowEndUtc) {
      const extended = createSessionToken({
        userId: user.id,
        role: user.role,
        sessionVersion: user.sessionVersion,
        extendUntilMs: openWindow.windowEndUtc.getTime() + 15 * 60 * 1000,
      });
      await setSessionCookie(extended.token, extended.maxAgeSeconds);
    }

    const result = await scanQrPass({
      adminUserId: user.id,
      token: parsed.token,
      demoMealOverride: isDemoMode() ? parsed.demoMealOverride : undefined,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
