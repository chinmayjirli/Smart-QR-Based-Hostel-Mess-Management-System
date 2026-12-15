import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { updateMealWasteLog, wasteLogUpdateSchema } from "@/services/waste-analysis.service";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const body = await req.json();
    const parsed = wasteLogUpdateSchema.parse(body);

    const updated = await updateMealWasteLog({
      id,
      actorId: user.id,
      actorRole: user.role,
      ipAddress: extractClientIp(req.headers),
      ...parsed,
    });

    return NextResponse.json({ log: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
