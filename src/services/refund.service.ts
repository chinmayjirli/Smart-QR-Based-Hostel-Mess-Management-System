import {
  ApprovalStatus,
  CancellationStatus,
  RefundStatus,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";
import { computeCappedRefundAddition } from "@/lib/money/paise";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { addIstDays, diffIstDays, toIstDateString } from "@/lib/time/ist";
import {
  adminChannel,
  studentChannel,
  type RealtimeEnvelope,
} from "@/lib/realtime/types";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";
import { getActiveMealSettings } from "@/services/settings.service";

export async function getTermRefundSummary(termId?: string) {
  const term = termId
    ? await prisma.term.findUnique({ where: { id: termId } })
    : await prisma.term.findFirst({ where: { isActive: true }, orderBy: { startDate: "desc" } });

  if (!term) {
    throw new NotFoundError("No active academic term found.");
  }

  const profiles = await prisma.studentProfile.findMany({
    where: {
      approvalStatus: { in: [ApprovalStatus.APPROVED, ApprovalStatus.SUSPENDED] },
    },
    include: {
      user: { select: { name: true, email: true } },
      subscriptions: {
        where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] } },
        select: { amountPaidPaise: true },
      },
      cancellations: {
        where: {
          status: CancellationStatus.CANCELLED,
          mealDate: { gte: term.startDate, lte: term.endDate },
        },
        select: { refundPaise: true },
      },
      refunds: {
        where: { termId: term.id },
      },
    },
    orderBy: { messId: "asc" },
  });

  const rows = profiles
    .map((p) => {
      const feeCap = p.subscriptions.reduce((sum, s) => sum + s.amountPaidPaise, 0);
      const rawCredit = p.cancellations.reduce((sum, c) => sum + c.refundPaise, 0);
      const existingRefund = p.refunds[0] ?? null;
      const amountPaise = existingRefund ? existingRefund.amountPaise : Math.min(rawCredit, feeCap);

      return {
        studentProfileId: p.id,
        messId: p.messId,
        usn: p.usn,
        name: p.user.name,
        email: p.user.email,
        approvalStatus: p.approvalStatus,
        amountPaise,
        status: existingRefund?.status ?? RefundStatus.PENDING,
        referenceNote: existingRefund?.referenceNote ?? null,
        paidAt: existingRefund?.paidAt ?? null,
      };
    })
    .filter((r) => r.amountPaise > 0);

  return { term, rows };
}

export async function markStudentRefundPaid(input: {
  adminUserId: string;
  termId: string;
  studentProfileId: string;
  referenceNote: string;
  ipAddress: string;
}) {
  if (!input.referenceNote.trim()) {
    throw new BadRequestError("Payment reference note is required.");
  }

  const stagedEvents: RealtimeEnvelope[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.refund.findUnique({
      where: {
        termId_studentId: {
          termId: input.termId,
          studentId: input.studentProfileId,
        },
      },
    });

    if (existing && existing.status === RefundStatus.REFUNDED) {
      throw new ConflictError("Refund record is already marked REFUNDED and is immutable.");
    }

    const term = await tx.term.findUnique({ where: { id: input.termId } });
    if (!term) throw new NotFoundError("Term not found.");

    const profile = await tx.studentProfile.findUnique({
      where: { id: input.studentProfileId },
      include: {
        subscriptions: {
          where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] } },
          select: { amountPaidPaise: true },
        },
        cancellations: {
          where: {
            status: CancellationStatus.CANCELLED,
            mealDate: { gte: term.startDate, lte: term.endDate },
          },
          select: { refundPaise: true },
        },
      },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");

    const feeCap = profile.subscriptions.reduce((sum, s) => sum + s.amountPaidPaise, 0);
    const rawCredit = profile.cancellations.reduce((sum, c) => sum + c.refundPaise, 0);
    const amountPaise = Math.min(rawCredit, feeCap);

    if (amountPaise <= 0) {
      throw new BadRequestError("No positive refund credit to settle for this student.");
    }

    const now = new Date();
    const record = await tx.refund.upsert({
      where: {
        termId_studentId: {
          termId: input.termId,
          studentId: input.studentProfileId,
        },
      },
      update: {
        amountPaise,
        status: RefundStatus.REFUNDED,
        referenceNote: input.referenceNote.trim(),
        paidAt: now,
        paidById: input.adminUserId,
      },
      create: {
        termId: input.termId,
        studentId: input.studentProfileId,
        amountPaise,
        status: RefundStatus.REFUNDED,
        referenceNote: input.referenceNote.trim(),
        paidAt: now,
        paidById: input.adminUserId,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "REFUND_MARKED_PAID",
        targetType: "Refund",
        targetId: record.id,
        afterJson: {
          termId: input.termId,
          studentId: input.studentProfileId,
          amountPaise: record.amountPaise,
          referenceNote: record.referenceNote,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const notifRow = await tx.notification.create({
      data: {
        userId: profile.userId,
        type: "REFUND_PAID",
        title: "Refund marked paid",
        body: `Your term refund of Rs ${Math.round(record.amountPaise / 100)} (${record.referenceNote}) has been marked paid.`,
        payloadJson: {
          refundId: record.id,
          termId: input.termId,
          amountPaise: record.amountPaise,
          href: "/meals",
        },
        channel: "IN_APP",
      },
    });

    stagedEvents.push(
      ...(await recordRealtimeEventsInTx(tx, [
        {
          channel: studentChannel(profile.userId),
          eventType: "notification.created",
          entityType: "Notification",
          entityId: notifRow.id,
          payload: {
            notificationId: notifRow.id,
            targetUserId: profile.userId,
            type: "REFUND_PAID",
            title: notifRow.title,
            body: notifRow.body,
          },
        },
        {
          channel: studentChannel(profile.userId),
          eventType: "refund.paid",
          entityType: "Refund",
          entityId: record.id,
          payload: {
            studentId: profile.id,
            userId: profile.userId,
            termId: input.termId,
            amountPaise: record.amountPaise,
            status: record.status,
            referenceNote: record.referenceNote,
          },
        },
        {
          channel: adminChannel(),
          eventType: "refund.paid",
          entityType: "Refund",
          entityId: record.id,
          payload: {
            studentId: profile.id,
            userId: profile.userId,
            termId: input.termId,
            amountPaise: record.amountPaise,
            status: record.status,
            referenceNote: record.referenceNote,
          },
        },
      ]))
    );

    return record;
  });

  dispatchCommittedRealtimeEvents(stagedEvents);
  return result;
}

export async function processMidPlanLeave(input: {
  adminUserId: string;
  studentProfileId: string;
  referenceNote: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);
  const tomorrowIst = addIstDays(todayIst, 1);
  const mealSettings = await getActiveMealSettings(todayIst);
  const stagedEvents: RealtimeEnvelope[] = [];

  const result = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { id: input.studentProfileId },
      include: {
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { endDate: "desc" },
        },
        cancellations: {
          where: { status: CancellationStatus.CANCELLED },
          select: { refundPaise: true },
        },
      },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");
    const activeSub = profile.subscriptions[0];
    if (!activeSub) throw new BadRequestError("No active subscription to close.");

    const remainingDays = Math.max(0, diffIstDays(tomorrowIst, activeSub.endDate) + 1);
    const remainingUnusedMeals = remainingDays * 3;
    const rawLeaveRefund = remainingUnusedMeals * mealSettings.refundValuePaise;
    const alreadyCredited = profile.cancellations.reduce((sum, c) => sum + c.refundPaise, 0);
    const refundAmountPaise = computeCappedRefundAddition(
      alreadyCredited,
      rawLeaveRefund,
      activeSub.amountPaidPaise
    );

    await tx.subscription.updateMany({
      where: { studentId: profile.id, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.CLOSED },
    });

    await tx.studentProfile.update({
      where: { id: profile.id },
      data: { leftMidPlanAt: now },
    });

    await tx.user.update({
      where: { id: profile.userId },
      data: { isActive: false, sessionVersion: { increment: 1 } },
    });

    const term = await tx.term.findFirst({ where: { isActive: true } });
    if (term && refundAmountPaise > 0) {
      await tx.refund.upsert({
        where: { termId_studentId: { termId: term.id, studentId: profile.id } },
        update: {
          amountPaise: alreadyCredited + refundAmountPaise,
          status: RefundStatus.REFUNDED,
          referenceNote: `Mid-plan leave: ${input.referenceNote.trim()}`,
          paidAt: now,
          paidById: input.adminUserId,
        },
        create: {
          termId: term.id,
          studentId: profile.id,
          amountPaise: alreadyCredited + refundAmountPaise,
          status: RefundStatus.REFUNDED,
          referenceNote: `Mid-plan leave: ${input.referenceNote.trim()}`,
          paidAt: now,
          paidById: input.adminUserId,
        },
      });
    }

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "STUDENT_LEFT_MID_PLAN",
        targetType: "StudentProfile",
        targetId: profile.id,
        afterJson: {
          remainingUnusedMeals,
          refundAmountPaise,
          referenceNote: input.referenceNote.trim(),
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    stagedEvents.push(
      ...(await recordRealtimeEventsInTx(tx, [
        {
          channel: studentChannel(profile.userId),
          eventType: "subscription.updated",
          entityType: "StudentProfile",
          entityId: profile.id,
          payload: {
            studentId: profile.id,
            userId: profile.userId,
            status: SubscriptionStatus.CLOSED,
            remainingUnusedMeals,
            refundAmountPaise,
          },
        },
        {
          channel: adminChannel(),
          eventType: "subscription.updated",
          entityType: "StudentProfile",
          entityId: profile.id,
          payload: {
            studentId: profile.id,
            userId: profile.userId,
            status: SubscriptionStatus.CLOSED,
            remainingUnusedMeals,
            refundAmountPaise,
          },
        },
      ]))
    );

    return { remainingUnusedMeals, refundAmountPaise };
  });

  dispatchCommittedRealtimeEvents(stagedEvents);
  return result;
}
