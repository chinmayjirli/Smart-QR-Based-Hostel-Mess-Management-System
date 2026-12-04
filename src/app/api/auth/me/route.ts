import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { createSignedPhotoUrl } from "@/lib/storage/photo";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user } = await requireAuth();
    const profile = user.studentProfile;

    let photoThumbUrl: string | null = null;
    if (profile?.photoThumbPath) {
      photoThumbUrl = await createSignedPhotoUrl(profile.photoThumbPath, 300);
    }

    return NextResponse.json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      emailVerifiedAt: user.emailVerifiedAt,
      studentProfile: profile
        ? {
            id: profile.id,
            usn: profile.usn,
            releasedUsn: profile.releasedUsn,
            messId: profile.messId,
            roomNumber: profile.roomNumber,
            preferredPlanType: profile.preferredPlanType,
            approvalStatus: profile.approvalStatus,
            rejectionReason: profile.rejectionReason,
            suspensionReason: profile.suspensionReason,
            submittedAt: profile.submittedAt,
            photoThumbUrl,
          }
        : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
