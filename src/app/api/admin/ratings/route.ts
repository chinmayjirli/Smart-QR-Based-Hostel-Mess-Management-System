import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getRatingsReportForAdmin } from "@/services/rating.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const startDate = req.nextUrl.searchParams.get("startDate") ?? undefined;
    const endDate = req.nextUrl.searchParams.get("endDate") ?? undefined;
    const report = await getRatingsReportForAdmin(startDate, endDate);
    return NextResponse.json(report);
  } catch (err) {
    return handleApiError(err);
  }
}
