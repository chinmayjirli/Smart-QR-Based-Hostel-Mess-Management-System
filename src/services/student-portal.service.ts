import { Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { planRepository } from "@/repositories/plan.repository";
import { studentRepository } from "@/repositories/student.repository";
import { getStudentRefundBalancePaise } from "@/services/cancellation.service";
import { evaluateAndNotifyStudentLifecycle } from "@/services/lifecycle.service";

export async function getOwnStudentPortalData(userId: string) {
  const profile = await studentRepository.findByUserId(userId);
  if (!profile) {
    throw new NotFoundError("Student profile not found.");
  }
  if (profile.userId !== userId) {
    throw new ForbiddenError("Access denied.");
  }

  const [{ lifecycle }, refundBalance, photoThumbUrl, plans, unreadNotifications] =
    await Promise.all([
      evaluateAndNotifyStudentLifecycle(profile.id),
      getStudentRefundBalancePaise(profile.id),
      createSignedPhotoUrl(profile.photoThumbPath, 300),
      planRepository.listAll(),
      prisma.notification.count({ where: { userId, readAt: null } }),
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
    renewalRequestedAt: profile.renewalRequestedAt,
    photoThumbUrl,
    lifecycle,
    refundBalancePaise: refundBalance.totalCreditPaise,
    feePaidCapPaise: refundBalance.feePaidCapPaise,
    unreadNotifications,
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
