import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { getOwnStudentPortalData } from "@/services/student-portal.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const data = await getOwnStudentPortalData(user.id);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
