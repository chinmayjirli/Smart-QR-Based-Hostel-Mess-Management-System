import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { toIstDateString } from "@/lib/time/ist";
import { getStudentMealsWorkspaceData } from "@/services/cancellation.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const daysParam = Number(req.nextUrl.searchParams.get("days") ?? "7");
    const days = Number.isFinite(daysParam) ? Math.min(Math.max(daysParam, 1), 31) : 7;
    const workspace = await getStudentMealsWorkspaceData(user.id, toIstDateString(), days);
    return NextResponse.json(workspace);
  } catch (err) {
    return handleApiError(err);
  }
}
