import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { listAuditLogs } from "@/services/admin-management.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? "100");
    const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 250) : 100;
    const logs = await listAuditLogs(limit);
    return NextResponse.json({ logs });
  } catch (err) {
    return handleApiError(err);
  }
}
