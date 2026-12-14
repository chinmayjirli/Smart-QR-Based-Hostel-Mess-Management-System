import {
  ApprovalStatus,
  PaymentMode,
  PlanType,
  Prisma,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@/lib/errors";
import { encryptPhone, verifyPassword } from "@/lib/security/crypto";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { addIstDays } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { planRepository } from "@/repositories/plan.repository";
import { studentRepository } from "@/repositories/student.repository";
import { userRepository } from "@/repositories/user.repository";
import { notifyActiveAdminsOfRegistration } from "@/services/notification.service";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";

export const PENDING_HIGHLIGHT_MS = 24 * 60 * 60 * 1000;

export function isPendingOver24Hours(submittedAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - submittedAt.getTime() >= PENDING_HIGHLIGHT_MS;
}

/**
 * Computes inclusive endDate in IST.
 * Monthly plan is always 30 days from startDate (startDate + 29 inclusive days).
 */
export function calculatePlanEndDate(
  startDate: string,
  planType: PlanType,
  configuredDurationDays: number
): string {
  const effectiveDuration = planType === PlanType.MONTHLY ? 30 : configuredDurationDays;
  return addIstDays(startDate, effectiveDuration - 1);
}

export async function approvePendingStudent(input: {
  profileId: string;
  adminUserId: string;
  planType: PlanType;
  amountPaidPaise: number;
  paymentMode: PaymentMode;
  referenceNote?: string;
  startDate: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);

  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.studentProfile.findUnique({
      where: { id: input.profileId },
      include: { user: true },
    });
    if (!existing) {
      throw new NotFoundError("Student profile not found.");
    }

    const plan = await planRepository.findByType(input.planType, tx);
    if (!plan || !plan.isActive) {
      throw new BadRequestError("Selected plan is unavailable.");
    }

    const messId = existing.messId ?? (await studentRepository.nextMessId(tx));
    const claimedCount = await studentRepository.claimPendingForApproval(
      input.profileId,
      {
        messId,
        reviewedById: input.adminUserId,
        reviewedAt: now,
      },
      tx
    );

    if (claimedCount === 0) {
      throw new ConflictError(
        "This student application was already processed by another admin.",
        "ALREADY_PROCESSED"
      );
    }

    const endDate = calculatePlanEndDate(input.startDate, plan.type, plan.durationDays);

    const subscription = await studentRepository.createSubscription(
      {
        studentId: existing.id,
        planId: plan.id,
        planType: plan.type,
        amountPaidPaise: input.amountPaidPaise,
        paymentMode: input.paymentMode,
        referenceNote: input.referenceNote?.trim() || null,
        startDate: input.startDate,
        endDate,
        graceDays: plan.graceDays,
        approvedById: input.adminUserId,
        approvedAt: now,
      },
      tx
    );

    const notif = await tx.notification.create({
      data: {
        userId: existing.userId,
        type: "APPROVAL",
        title: "Membership Approved",
        body: `You are approved! Your MESS ID is ${messId}.`,
        payloadJson: {
          studentProfileId: existing.id,
          messId,
          planType: plan.type,
        },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "STUDENT_APPROVED",
        targetType: "StudentProfile",
        targetId: existing.id,
        beforeJson: { approvalStatus: existing.approvalStatus, messId: existing.messId },
        afterJson: {
          approvalStatus: ApprovalStatus.APPROVED,
          messId,
          subscriptionId: subscription.id,
          planType: subscription.planType,
          amountPaidPaise: subscription.amountPaidPaise,
          paymentMode: subscription.paymentMode,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.userId),
        eventType: "student.approved",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: {
          messId,
          planType: subscription.planType,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
        },
        createdAt: now,
      },
      {
        channel: studentChannel(existing.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "APPROVAL",
          title: notif.title,
          body: notif.body,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "student.approved",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: {
          profileId: existing.id,
          messId,
          planType: subscription.planType,
        },
        createdAt: now,
      },
    ]);

    return { outcome: { messId, subscription }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function rejectPendingStudent(input: {
  profileId: string;
  adminUserId: string;
  reason: string;
  releaseUsn: boolean;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.studentProfile.findUnique({ where: { id: input.profileId } });
    if (!existing) {
      throw new NotFoundError("Student profile not found.");
    }

    const updateData: Prisma.StudentProfileUpdateManyMutationInput = {
      approvalStatus: ApprovalStatus.REJECTED,
      rejectionReason: input.reason.trim(),
      reviewedById: input.adminUserId,
      reviewedAt: now,
      ...(input.releaseUsn && existing.usn ? { releasedUsn: existing.usn, usn: null } : {}),
    };

    const result = await tx.studentProfile.updateMany({
      where: {
        id: input.profileId,
        approvalStatus: ApprovalStatus.PENDING,
      },
      data: updateData,
    });

    if (result.count === 0) {
      throw new ConflictError(
        "This student application was already processed by another admin.",
        "ALREADY_PROCESSED"
      );
    }

    const notif = await tx.notification.create({
      data: {
        userId: existing.userId,
        type: "REJECTION",
        title: "Application Rejected",
        body: `Your registration was rejected: ${input.reason.trim()}`,
        payloadJson: {
          studentProfileId: existing.id,
          releasedUsn: input.releaseUsn,
        },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: input.releaseUsn ? "STUDENT_REJECTED_USN_RELEASED" : "STUDENT_REJECTED",
        targetType: "StudentProfile",
        targetId: existing.id,
        beforeJson: { approvalStatus: existing.approvalStatus, usn: existing.usn },
        afterJson: {
          approvalStatus: ApprovalStatus.REJECTED,
          rejectionReason: input.reason.trim(),
          usn: input.releaseUsn ? null : existing.usn,
          releasedUsn: input.releaseUsn ? existing.usn : existing.releasedUsn,
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.userId),
        eventType: "student.rejected",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: {
          reason: input.reason.trim(),
          releasedUsn: input.releaseUsn,
        },
        createdAt: now,
      },
      {
        channel: studentChannel(existing.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "REJECTION",
          title: notif.title,
          body: notif.body,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "student.rejected",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: {
          profileId: existing.id,
          releasedUsn: input.releaseUsn,
        },
        createdAt: now,
      },
    ]);

    return { outcome: { rejected: true, releasedUsn: input.releaseUsn }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function reverseStudentRejection(input: {
  profileId: string;
  adminUserId: string;
  ipAddress: string;
}) {
  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.studentProfile.findUnique({ where: { id: input.profileId } });
    if (!existing) {
      throw new NotFoundError("Student profile not found.");
    }
    if (existing.approvalStatus !== ApprovalStatus.REJECTED) {
      throw new BadRequestError("Only rejected applications can be reversed.");
    }

    let restoredUsn = existing.usn;
    if (!restoredUsn && existing.releasedUsn) {
      const taken = await tx.studentProfile.findUnique({
        where: { usn: existing.releasedUsn },
      });
      if (taken) {
        throw new ConflictError(
          `Cannot reverse rejection automatically because USN ${existing.releasedUsn} was already claimed by another registration.`
        );
      }
      restoredUsn = existing.releasedUsn;
    }

    await tx.studentProfile.update({
      where: { id: existing.id },
      data: {
        approvalStatus: ApprovalStatus.PENDING,
        rejectionReason: null,
        usn: restoredUsn,
        releasedUsn: null,
        submittedAt: new Date(),
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "STUDENT_REJECTION_REVERSED",
        targetType: "StudentProfile",
        targetId: existing.id,
        beforeJson: { approvalStatus: existing.approvalStatus, usn: existing.usn },
        afterJson: { approvalStatus: ApprovalStatus.PENDING, usn: restoredUsn },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.userId),
        eventType: "student.rejection_reversed",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { approvalStatus: ApprovalStatus.PENDING },
      },
      {
        channel: adminChannel(),
        eventType: "student.rejection_reversed",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { profileId: existing.id, approvalStatus: ApprovalStatus.PENDING },
      },
    ]);

    return { outcome: { approvalStatus: ApprovalStatus.PENDING }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function suspendStudent(input: {
  profileId: string;
  adminUserId: string;
  reason: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.studentProfile.findUnique({ where: { id: input.profileId } });
    if (!existing) {
      throw new NotFoundError("Student profile not found.");
    }
    if (existing.approvalStatus !== ApprovalStatus.APPROVED) {
      throw new BadRequestError("Only approved students can be suspended.");
    }

    await tx.studentProfile.update({
      where: { id: existing.id },
      data: {
        approvalStatus: ApprovalStatus.SUSPENDED,
        suspensionReason: input.reason.trim(),
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: existing.userId,
        type: "ACCOUNT_SUSPENDED",
        title: "Account Suspended",
        body: `Your mess account was suspended: ${input.reason.trim()}`,
        payloadJson: { studentProfileId: existing.id },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "STUDENT_SUSPENDED",
        targetType: "StudentProfile",
        targetId: existing.id,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: {
          approvalStatus: ApprovalStatus.SUSPENDED,
          suspensionReason: input.reason.trim(),
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.userId),
        eventType: "student.suspended",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { reason: input.reason.trim() },
        createdAt: now,
      },
      {
        channel: studentChannel(existing.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "ACCOUNT_SUSPENDED",
          title: notif.title,
          body: notif.body,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "student.suspended",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { profileId: existing.id },
        createdAt: now,
      },
    ]);

    return { outcome: { approvalStatus: ApprovalStatus.SUSPENDED }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function unsuspendStudent(input: {
  profileId: string;
  adminUserId: string;
  ipAddress: string;
}) {
  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.studentProfile.findUnique({ where: { id: input.profileId } });
    if (!existing) {
      throw new NotFoundError("Student profile not found.");
    }
    if (existing.approvalStatus !== ApprovalStatus.SUSPENDED) {
      throw new BadRequestError("Only suspended students can be unsuspended.");
    }

    await tx.studentProfile.update({
      where: { id: existing.id },
      data: {
        approvalStatus: ApprovalStatus.APPROVED,
        suspensionReason: null,
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: existing.userId,
        type: "ACCOUNT_UNSUSPENDED",
        title: "Account Reactivated",
        body: "Your MessMate account suspension has been lifted.",
        payloadJson: { studentProfileId: existing.id },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "STUDENT_UNSUSPENDED",
        targetType: "StudentProfile",
        targetId: existing.id,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: ApprovalStatus.APPROVED },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.userId),
        eventType: "student.unsuspended",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { approvalStatus: ApprovalStatus.APPROVED },
      },
      {
        channel: studentChannel(existing.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "ACCOUNT_UNSUSPENDED",
          title: notif.title,
          body: notif.body,
        },
      },
      {
        channel: adminChannel(),
        eventType: "student.unsuspended",
        entityType: "StudentProfile",
        entityId: existing.id,
        payload: { profileId: existing.id },
      },
    ]);

    return { outcome: { approvalStatus: ApprovalStatus.APPROVED }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function editApprovalSubscription(input: {
  profileId: string;
  subscriptionId: string;
  adminUserId: string;
  adminPassword: string;
  planType: PlanType;
  amountPaidPaise: number;
  paymentMode: PaymentMode;
  referenceNote?: string;
  startDate: string;
  ipAddress: string;
}) {
  const adminUser = await userRepository.findById(input.adminUserId);
  if (!adminUser || !(await verifyPassword(input.adminPassword, adminUser.passwordHash))) {
    throw new UnauthorizedError("Admin password verification failed.", "REENTRY_FAILED");
  }

  const { updated, events } = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { id: input.subscriptionId },
      include: { student: { select: { userId: true } } },
    });
    if (!subscription || subscription.studentId !== input.profileId) {
      throw new NotFoundError("Subscription record not found for this student.");
    }
    if (subscription.status !== SubscriptionStatus.ACTIVE) {
      throw new BadRequestError("Only active subscriptions can be edited.");
    }

    const plan = await planRepository.findByType(input.planType, tx);
    if (!plan) {
      throw new BadRequestError("Selected plan not found.");
    }

    const endDate = calculatePlanEndDate(input.startDate, plan.type, plan.durationDays);

    const saved = await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        planId: plan.id,
        planType: plan.type,
        amountPaidPaise: input.amountPaidPaise,
        paymentMode: input.paymentMode,
        referenceNote: input.referenceNote?.trim() || null,
        startDate: input.startDate,
        endDate,
        graceDays: plan.graceDays,
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: subscription.student.userId,
        type: "SUBSCRIPTION_UPDATED",
        title: "Subscription Updated",
        body: `Your ${saved.planType} mess plan now runs ${saved.startDate} to ${saved.endDate}.`,
        payloadJson: { subscriptionId: saved.id, planType: saved.planType },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "APPROVAL_EDITED",
        targetType: "Subscription",
        targetId: subscription.id,
        beforeJson: {
          planType: subscription.planType,
          amountPaidPaise: subscription.amountPaidPaise,
          paymentMode: subscription.paymentMode,
          referenceNote: subscription.referenceNote,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
        },
        afterJson: {
          planType: saved.planType,
          amountPaidPaise: saved.amountPaidPaise,
          paymentMode: saved.paymentMode,
          referenceNote: saved.referenceNote,
          startDate: saved.startDate,
          endDate: saved.endDate,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(subscription.student.userId),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: saved.id,
        payload: {
          action: "EDITED",
          planType: saved.planType,
          startDate: saved.startDate,
          endDate: saved.endDate,
        },
      },
      {
        channel: studentChannel(subscription.student.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "SUBSCRIPTION_UPDATED",
          title: notif.title,
          body: notif.body,
        },
      },
      {
        channel: adminChannel(),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: saved.id,
        payload: { action: "EDITED", profileId: input.profileId },
      },
    ]);

    return { updated: saved, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return updated;
}

export async function voidApprovalSubscription(input: {
  profileId: string;
  subscriptionId: string;
  adminUserId: string;
  adminPassword: string;
  reason: string;
  newStatus: ApprovalStatus;
  ipAddress: string;
}) {
  const adminUser = await userRepository.findById(input.adminUserId);
  if (!adminUser || !(await verifyPassword(input.adminPassword, adminUser.passwordHash))) {
    throw new UnauthorizedError("Admin password verification failed.", "REENTRY_FAILED");
  }

  const { outcome, events } = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { id: input.subscriptionId },
      include: { student: { select: { userId: true } } },
    });
    if (!subscription || subscription.studentId !== input.profileId) {
      throw new NotFoundError("Subscription record not found for this student.");
    }
    if (subscription.status === SubscriptionStatus.VOIDED) {
      throw new BadRequestError("Subscription is already voided.");
    }

    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: SubscriptionStatus.VOIDED,
        voidedById: input.adminUserId,
        voidedAt: new Date(),
        voidReason: input.reason.trim(),
      },
    });

    await tx.studentProfile.update({
      where: { id: input.profileId },
      data: {
        approvalStatus: input.newStatus,
        ...(input.newStatus === ApprovalStatus.REJECTED
          ? { rejectionReason: input.reason.trim() }
          : { rejectionReason: null }),
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: subscription.student.userId,
        type: "SUBSCRIPTION_VOIDED",
        title: "Subscription Voided",
        body: `Your subscription was voided (${input.reason.trim()}). Current status: ${input.newStatus}.`,
        payloadJson: { subscriptionId: subscription.id, newStatus: input.newStatus },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "APPROVAL_VOIDED",
        targetType: "Subscription",
        targetId: subscription.id,
        beforeJson: { status: subscription.status },
        afterJson: {
          status: SubscriptionStatus.VOIDED,
          voidReason: input.reason.trim(),
          studentApprovalStatus: input.newStatus,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(subscription.student.userId),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: subscription.id,
        payload: {
          action: "VOIDED",
          newStatus: input.newStatus,
          reason: input.reason.trim(),
        },
      },
      {
        channel: studentChannel(subscription.student.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "SUBSCRIPTION_VOIDED",
          title: notif.title,
          body: notif.body,
        },
      },
      {
        channel: adminChannel(),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: subscription.id,
        payload: { action: "VOIDED", profileId: input.profileId, newStatus: input.newStatus },
      },
    ]);

    return { outcome: { voided: true }, events: outboxEvents };
  });

  dispatchCommittedRealtimeEvents(events);
  return outcome;
}

export async function reapplyRejectedStudent(input: {
  userId: string;
  name: string;
  usn?: string;
  roomNumber: string;
  phone?: string;
  ipAddress: string;
}) {
  const { updatedProfile, studentName, studentUsn, events } = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { userId: input.userId },
      include: { user: true },
    });
    if (!profile) {
      throw new NotFoundError("Student profile not found.");
    }
    if (profile.approvalStatus !== ApprovalStatus.REJECTED) {
      throw new ForbiddenError("Only rejected applications can re-apply.");
    }

    const nextUsn = profile.usn ?? input.usn?.trim().toUpperCase() ?? null;
    if (!nextUsn) {
      throw new BadRequestError("USN is required to re-apply.");
    }
    if (!profile.usn) {
      const conflict = await tx.studentProfile.findUnique({ where: { usn: nextUsn } });
      if (conflict && conflict.id !== profile.id) {
        throw new ConflictError("This USN is already registered to another account.");
      }
    }

    await tx.user.update({
      where: { id: input.userId },
      data: { name: input.name.trim() },
    });

    const savedProfile = await tx.studentProfile.update({
      where: { id: profile.id },
      data: {
        usn: nextUsn,
        releasedUsn: null,
        roomNumber: input.roomNumber.trim(),
        ...(input.phone ? { phoneEncrypted: encryptPhone(input.phone) } : {}),
        approvalStatus: ApprovalStatus.PENDING,
        rejectionReason: null,
        submittedAt: new Date(),
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.userId,
        actorRole: Role.STUDENT,
        action: "STUDENT_REAPPLIED",
        targetType: "StudentProfile",
        targetId: profile.id,
        beforeJson: { approvalStatus: profile.approvalStatus },
        afterJson: {
          approvalStatus: ApprovalStatus.PENDING,
          roomNumber: savedProfile.roomNumber,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxEvents = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "student.reapplied",
        entityType: "StudentProfile",
        entityId: profile.id,
        payload: {
          profileId: profile.id,
          name: input.name.trim(),
          usn: nextUsn,
          roomNumber: savedProfile.roomNumber,
        },
      },
      {
        channel: studentChannel(input.userId),
        eventType: "student.reapplied",
        entityType: "StudentProfile",
        entityId: profile.id,
        payload: { approvalStatus: ApprovalStatus.PENDING },
      },
    ]);

    return {
      updatedProfile: savedProfile,
      studentName: input.name.trim(),
      studentUsn: nextUsn,
      events: outboxEvents,
    };
  });

  dispatchCommittedRealtimeEvents(events);

  await notifyActiveAdminsOfRegistration({
    studentProfileId: updatedProfile.id,
    studentName,
    studentUsn,
    isReapply: true,
  });

  return updatedProfile;
}
