import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { cycleMenuSchema } from "@/lib/validation/phase2";
import { upsertMenuCycle } from "@/services/menu.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = cycleMenuSchema.parse(body);

    const entries = await upsertMenuCycle({
      adminUserId: user.id,
      cycleLength: parsed.cycleLength,
      anchorDate: parsed.anchorDate,
      entries: parsed.entries,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ entries });
  } catch (err) {
    return handleApiError(err);
  }
}
