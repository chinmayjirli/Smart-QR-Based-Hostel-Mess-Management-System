import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";
import { listStudentUpcomingMeals } from "@/services/cancellation.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const daysParam = Number(req.nextUrl.searchParams.get("days") ?? "7");
    const days = Number.isFinite(daysParam) ? Math.min(Math.max(daysParam, 1), 30) : 7;
    const meals = await listStudentUpcomingMeals(user.id, toIstDateString(), days);
    return NextResponse.json({ meals });
  } catch (err) {
    return handleApiError(err);
  }
}
