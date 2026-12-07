import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";
import {
  getMenuCycleConfig,
  getResolvedMenuForRange,
  listMenuHistory,
} from "@/services/menu.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const startDate = req.nextUrl.searchParams.get("startDate") ?? toIstDateString();
    const daysParam = Number(req.nextUrl.searchParams.get("days") ?? "14");
    const days = Number.isFinite(daysParam) ? Math.min(Math.max(daysParam, 1), 30) : 14;

    const [menu, cycle, history] = await Promise.all([
      getResolvedMenuForRange(startDate, days),
      getMenuCycleConfig(),
      listMenuHistory(40),
    ]);
    return NextResponse.json({ ...menu, cycle, history });
  } catch (err) {
    return handleApiError(err);
  }
}
