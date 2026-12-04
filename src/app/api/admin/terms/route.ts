import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { upsertTermSchema } from "@/lib/validation/admin";
import { listTerms, upsertTerm } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const terms = await listTerms();
    return NextResponse.json({ terms });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = upsertTermSchema.parse(body);

    const term = await upsertTerm({
      adminUserId: user.id,
      id: parsed.id,
      name: parsed.name,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      isActive: parsed.isActive,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json({ term });
  } catch (err) {
    return handleApiError(err);
  }
}
