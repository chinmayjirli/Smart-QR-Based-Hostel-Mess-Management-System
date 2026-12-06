import { ApprovalStatus, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { isDemoMode } from "@/lib/env";
import { handleApiError, NotFoundError } from "@/lib/errors";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { studentRepository } from "@/repositories/student.repository";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const { user } = await requireAuth(Role.STUDENT);
    await enforceIpRateLimit(`student_status:${user.id}`, "student_status", 120, 60 * 1000);

    // Always read fresh student profile state from the database
    const profile = await studentRepository.findByUserId(user.id);
    if (!profile) {
      throw new NotFoundError("Student profile not found.");
    }

    const photoThumbUrl = await createSignedPhotoUrl(profile.photoThumbPath, 300);

    return NextResponse.json(
      {
        id: profile.id,
        name: profile.user.name,
        email: profile.user.email,
        usn: profile.usn,
        releasedUsn: profile.releasedUsn,
        messId: profile.messId,
        roomNumber: profile.roomNumber,
        approvalStatus: profile.approvalStatus,
        rejectionReason:
          profile.approvalStatus === ApprovalStatus.REJECTED ? profile.rejectionReason : null,
        suspensionReason:
          profile.approvalStatus === ApprovalStatus.SUSPENDED ? profile.suspensionReason : null,
        submittedAt: profile.submittedAt,
        photoThumbUrl,
        demoMode: isDemoMode(),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
