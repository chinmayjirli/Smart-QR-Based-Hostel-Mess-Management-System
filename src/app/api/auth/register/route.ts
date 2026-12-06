import { NextRequest, NextResponse } from "next/server";
import { BadRequestError, handleApiError } from "@/lib/errors";
import { extractClientIp } from "@/lib/security/rate-limit";
import { registerFieldsSchema } from "@/lib/validation/auth";
import { registerStudent } from "@/services/auth.service";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const photoFile = formData.get("photo");
    const rawCorrectionToken = formData.get("correctionToken");
    const correctionToken =
      typeof rawCorrectionToken === "string" && rawCorrectionToken.trim().length > 0
        ? rawCorrectionToken.trim()
        : undefined;

    if (!(photoFile instanceof File) && !correctionToken) {
      throw new BadRequestError("Student photo upload is required.", "PHOTO_REQUIRED");
    }

    const parsed = registerFieldsSchema.parse({
      name: formData.get("name"),
      usn: formData.get("usn"),
      roomNumber: formData.get("roomNumber"),
      phone: formData.get("phone"),
      email: formData.get("email"),
      password: formData.get("password"),
      consentAccepted: formData.get("consentAccepted") === "true",
      turnstileToken: formData.get("turnstileToken"),
    });

    const photoBuffer =
      photoFile instanceof File && photoFile.size > 0
        ? Buffer.from(await photoFile.arrayBuffer())
        : null;
    const ipAddress = extractClientIp(req.headers);

    const result = await registerStudent({
      name: parsed.name,
      usn: parsed.usn,
      roomNumber: parsed.roomNumber,
      phone: parsed.phone,
      email: parsed.email,
      password: parsed.password,
      turnstileToken: parsed.turnstileToken,
      photoBuffer,
      correctionToken,
      ipAddress,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
