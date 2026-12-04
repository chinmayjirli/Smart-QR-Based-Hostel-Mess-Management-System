import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getAdminDashboardSummary } from "@/services/report.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const summary = await getAdminDashboardSummary();
    return NextResponse.json(summary);
  } catch (err) {
    return handleApiError(err);
  }
}
