import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getScannerSummary } from "@/services/qr.service";

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const summary = await getScannerSummary();
    return NextResponse.json(summary);
  } catch (err) {
    return handleApiError(err);
  }
}
