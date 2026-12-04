import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { markComplaintReadByAdmin } from "@/services/complaint.service";

export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const { id } = await context.params;
    const complaint = await markComplaintReadByAdmin(user.id, id);
    return NextResponse.json({ complaint });
  } catch (err) {
    return handleApiError(err);
  }
}
