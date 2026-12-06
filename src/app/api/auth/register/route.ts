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
    if (!(photoFile instanceof File)) {
      throw new BadRequestError("Student photo upload is required.", "PHOTO_REQUIRED");
    }

    const parsed = registerFieldsSchema.parse({
      name: formData.get("name"),
      usn: formData.get("usn"),
      roomNumber: formData.get("roomNumber"),
      phone: formData.get("phone"),
      email: formData.get("email"),
      confirmEmail: formData.get("confirmEmail"),
      password: formData.get("password"),
      preferredPlanType: formData.get("preferredPlanType"),
      consentAccepted: formData.get("consentAccepted") === "true",
      turnstileToken: formData.get("turnstileToken"),
    });

    const photoBuffer = Buffer.from(await photoFile.arrayBuffer());
    const ipAddress = extractClientIp(req.headers);

    const result = await registerStudent({
      name: parsed.name,
      usn: parsed.usn,
      roomNumber: parsed.roomNumber,
      phone: parsed.phone,
      email: parsed.email,
      password: parsed.password,
      preferredPlanType: parsed.preferredPlanType,
      turnstileToken: parsed.turnstileToken,
      photoBuffer,
      ipAddress,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
