import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/errors";
import { listPlans } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const plans = await listPlans();
    return NextResponse.json({ plans: plans.filter((p) => p.isActive) });
  } catch (err) {
    return handleApiError(err);
  }
}
