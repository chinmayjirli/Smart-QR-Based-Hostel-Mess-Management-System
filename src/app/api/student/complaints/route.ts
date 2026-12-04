import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { complaintSchema } from "@/lib/validation/phase2";
import { submitComplaint } from "@/services/complaint.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = complaintSchema.parse(body);

    await submitComplaint({
      userId: user.id,
      subject: parsed.subject,
      message: parsed.message,
    });

    return NextResponse.json({ submitted: true }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
