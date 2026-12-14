import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { complaintSchema } from "@/lib/validation/phase2";
import { listComplaintsForStudent, submitComplaint } from "@/services/complaint.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const complaints = await listComplaintsForStudent(user.id);
    return NextResponse.json({ complaints });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = complaintSchema.parse(body);

    const result = await submitComplaint({
      userId: user.id,
      subject: parsed.subject,
      message: parsed.message,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
