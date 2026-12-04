import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { listComplaintsForAdmin } from "@/services/complaint.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const complaints = await listComplaintsForAdmin();
    return NextResponse.json({ complaints });
  } catch (err) {
    return handleApiError(err);
  }
}
