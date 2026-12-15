import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { explainWasteAnalyticsWithAi } from "@/services/waste-analysis.service";

export const dynamic = "force-dynamic";

const explainBodySchema = z.object({
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json().catch(() => ({}));
    const parsed = explainBodySchema.parse(body);

    const result = await explainWasteAnalyticsWithAi({
      adminUserId: user.id,
      actorRole: user.role,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
