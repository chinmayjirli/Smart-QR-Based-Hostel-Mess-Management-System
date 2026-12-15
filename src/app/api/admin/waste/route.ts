import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import {
  getWasteAnalytics,
  recordMealWasteLog,
  wasteLogCreateSchema,
} from "@/services/waste-analysis.service";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const { searchParams } = new URL(req.url);
    const parsed = querySchema.parse({
      startDate: searchParams.get("startDate") ?? undefined,
      endDate: searchParams.get("endDate") ?? undefined,
    });

    const data = await getWasteAnalytics(parsed);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = wasteLogCreateSchema.parse(body);

    const created = await recordMealWasteLog({
      actorId: user.id,
      actorRole: user.role,
      ipAddress: extractClientIp(req.headers),
      ...parsed,
    });

    return NextResponse.json({ log: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
