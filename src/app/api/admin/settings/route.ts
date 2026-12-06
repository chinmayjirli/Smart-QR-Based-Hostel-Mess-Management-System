import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { updateMealSettingsSchema } from "@/lib/validation/admin";
import {
  getActiveMealSettings,
  listMealSettings,
  updateMealSettings,
} from "@/services/settings.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const [active, history] = await Promise.all([getActiveMealSettings(), listMealSettings()]);
    return NextResponse.json({ active, history });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = updateMealSettingsSchema.parse(body);

    const updated = await updateMealSettings({
      adminUserId: user.id,
      effectiveFrom: parsed.effectiveFrom,
      breakfastStartMin: parsed.breakfastStartMin,
      breakfastEndMin: parsed.breakfastEndMin,
      lunchStartMin: parsed.lunchStartMin,
      lunchEndMin: parsed.lunchEndMin,
      dinnerStartMin: parsed.dinnerStartMin,
      dinnerEndMin: parsed.dinnerEndMin,
      cutoffMinutesBefore: parsed.cutoffMinutesBefore,
      guestCutoffMinutesBefore: parsed.guestCutoffMinutesBefore,
      maxGuestsPerHostPerMeal: parsed.maxGuestsPerHostPerMeal,
      refundValuePaise: parsed.refundValueRupees,
      guestMealFeePaise: parsed.guestMealFeeRupees,
      defaultPlanType: parsed.defaultPlanType,
      emailAdminOnNewReg: parsed.emailAdminOnNewReg,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ setting: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
