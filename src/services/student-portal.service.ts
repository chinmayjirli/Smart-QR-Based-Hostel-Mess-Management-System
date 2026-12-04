import { Role } from "@prisma/client";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { planRepository } from "@/repositories/plan.repository";
import { studentRepository } from "@/repositories/student.repository";

export async function getOwnStudentPortalData(userId: string) {
  const profile = await studentRepository.findByUserId(userId);
  if (!profile) {
    throw new NotFoundError("Student profile not found.");
  }
  if (profile.userId !== userId) {
    throw new ForbiddenError("Access denied.");
  }

  const [photoThumbUrl, plans] = await Promise.all([
    createSignedPhotoUrl(profile.photoThumbPath, 300),
    planRepository.listAll(),
  ]);

  return {
    id: profile.id,
    userId: profile.userId,
    name: profile.user.name,
    email: profile.user.email,
    role: Role.STUDENT,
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
    subscriptions: profile.subscriptions.map((sub) => ({
      id: sub.id,
      planType: sub.planType,
      amountPaidPaise: sub.amountPaidPaise,
      paymentMode: sub.paymentMode,
      referenceNote: sub.referenceNote,
      startDate: sub.startDate,
      endDate: sub.endDate,
      graceDays: sub.graceDays,
      status: sub.status,
      approvedAt: sub.approvedAt,
    })),
    plans,
  };
}
