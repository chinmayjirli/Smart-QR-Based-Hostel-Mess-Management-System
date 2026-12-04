import { ApprovalStatus, Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { studentRepository } from "@/repositories/student.repository";
import { isPendingOver24Hours } from "@/services/approval.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(Role.ADMIN);
    const statusParam = req.nextUrl.searchParams.get("status");
    const search = req.nextUrl.searchParams.get("search") ?? undefined;

    const status =
      statusParam && Object.values(ApprovalStatus).includes(statusParam as ApprovalStatus)
        ? (statusParam as ApprovalStatus)
        : undefined;

    const students = await studentRepository.listStudents({ status, search });
    const now = new Date();

    const mapped = await Promise.all(
      students.map(async (s) => ({
        id: s.id,
        userId: s.userId,
        name: s.user.name,
        email: s.user.email,
        emailVerifiedAt: s.user.emailVerifiedAt,
        usn: s.usn,
        releasedUsn: s.releasedUsn,
        messId: s.messId,
        roomNumber: s.roomNumber,
        preferredPlanType: s.preferredPlanType,
        approvalStatus: s.approvalStatus,
        rejectionReason: s.rejectionReason,
        suspensionReason: s.suspensionReason,
        submittedAt: s.submittedAt,
        isPendingOver24h:
          s.approvalStatus === ApprovalStatus.PENDING && isPendingOver24Hours(s.submittedAt, now),
        photoThumbUrl: await createSignedPhotoUrl(s.photoThumbPath, 300),
        activeSubscription: s.subscriptions[0] ?? null,
      }))
    );

    return NextResponse.json({ students: mapped });
  } catch (err) {
    return handleApiError(err);
  }
}
