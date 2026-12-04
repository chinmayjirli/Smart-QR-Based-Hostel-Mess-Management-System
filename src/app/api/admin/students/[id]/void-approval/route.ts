import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { voidApprovalSchema } from "@/lib/validation/admin";
import { voidApprovalSubscription } from "@/services/approval.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = voidApprovalSchema.parse(body);

    const result = await voidApprovalSubscription({
      profileId: id,
      subscriptionId: parsed.subscriptionId,
      adminUserId: user.id,
      adminPassword: parsed.adminPassword,
      reason: parsed.reason,
      newStatus: parsed.newStatus,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
