import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { handleApiError } from "@/lib/errors";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { getMissedRealtimeEvents } from "@/services/realtime.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth();
    await enforceIpRateLimit(`rt_sync:${user.id}`, "rt_sync", 120, 60 * 1000);

    const sinceRaw = req.nextUrl.searchParams.get("since") ?? "0";
    const since = Number.isSafeInteger(Number(sinceRaw)) && Number(sinceRaw) >= 0 ? Number(sinceRaw) : 0;

    let approvalStatus: string | null = null;
    if (user.role === Role.STUDENT) {
      const profile = await prisma.studentProfile.findUnique({
        where: { userId: user.id },
        select: { approvalStatus: true },
      });
      approvalStatus = profile?.approvalStatus ?? null;
    }

    const result = await getMissedRealtimeEvents(
      { userId: user.id, role: user.role, approvalStatus },
      since,
      100
    );

    return NextResponse.json(
      {
        ...result,
        approvalStatus,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
