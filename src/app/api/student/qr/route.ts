import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { qrPassRequestSchema } from "@/lib/validation/phase2";
import { issueOrGetStudentQrPass } from "@/services/qr.service";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    const body = await req.json();
    const parsed = qrPassRequestSchema.parse(body);

    const pass = await issueOrGetStudentQrPass({
      userId: user.id,
      mealDate: parsed.mealDate,
      mealType: parsed.mealType,
    });

    return NextResponse.json(pass);
  } catch (err) {
    return handleApiError(err);
  }
}
