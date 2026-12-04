import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { updatePlanSchema } from "@/lib/validation/admin";
import { listPlans, updatePlan } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const plans = await listPlans();
    return NextResponse.json({ plans });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = updatePlanSchema.parse(body);

    const updated = await updatePlan({
      adminUserId: user.id,
      type: parsed.type,
      name: parsed.name,
      durationDays: parsed.durationDays,
      feePaise: parsed.feeRupees,
      graceDays: parsed.graceDays,
      isActive: parsed.isActive,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ plan: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
