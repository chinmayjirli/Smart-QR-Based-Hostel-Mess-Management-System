import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { aiAssistantRequestSchema, askMessMateAssistant } from "@/services/ai-assistant.service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = aiAssistantRequestSchema.parse(body);

    const result = await askMessMateAssistant({
      adminUserId: user.id,
      actorRole: user.role,
      question: parsed.question,
      history: parsed.history,
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleApiError(err);
  }
}
