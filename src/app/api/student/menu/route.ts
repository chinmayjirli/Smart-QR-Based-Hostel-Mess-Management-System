import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";
import { getResolvedMenuForRange } from "@/services/menu.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.STUDENT);
    const startDate = req.nextUrl.searchParams.get("startDate") ?? toIstDateString();
    const daysParam = Number(req.nextUrl.searchParams.get("days") ?? "7");
    const days = Number.isFinite(daysParam) ? Math.min(Math.max(daysParam, 1), 30) : 7;

    const menu = await getResolvedMenuForRange(startDate, days);
    return NextResponse.json(menu);
  } catch (err) {
    return handleApiError(err);
  }
}
