import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { manualScannerSchema } from "@/lib/validation/phase2";
import { manualLookupAndServeByMessId } from "@/services/qr.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = manualScannerSchema.parse(body);

    const result = await manualLookupAndServeByMessId({
      adminUserId: user.id,
      messId: parsed.messId,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
      action: parsed.action,
      reason: parsed.reason,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
