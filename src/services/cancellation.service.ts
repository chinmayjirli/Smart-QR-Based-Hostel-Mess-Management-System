import {
  ApprovalStatus,
  CancellationStatus,
  MealType,
  QrPassStatus,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { computeCappedRefundAddition } from "@/lib/money/paise";
import { generateOpaqueToken } from "@/lib/security/crypto";
import { adminChannel, broadcastStudentsChannel, studentChannel } from "@/lib/realtime/types";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { addIstDays, diffIstDays, isStrictlyBefore, toIstDateString } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import {
  canBypassCutoffForDemo,
  computePlanLifecycleState,
  getMealScheduleForDate,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";
import { createAdminNotificationsInTx, sendNotification } from "@/services/notification.service";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
  type RealtimeOutboxInput,
} from "@/services/realtime.service";

export const MAX_ADVANCE_CANCEL_DAYS = 30;
const ALL_MEALS: MealType[] = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];

export async function getStudentRefundBalancePaise(studentProfileId: string): Promise<{
  totalCreditPaise: number;
  feePaidCapPaise: number;
}> {
  const [cancellations, subscriptions] = await Promise.all([
    prisma.cancellation.findMany({
      where: {
        studentId: studentProfileId,
        status: CancellationStatus.CANCELLED,
      },
      select: { refundPaise: true },
    }),
    prisma.subscription.findMany({
      where: {
        studentId: studentProfileId,
        status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] },
      },
      select: { amountPaidPaise: true },
    }),
  ]);

  const feePaidCapPaise = subscriptions.reduce((sum, s) => sum + s.amountPaidPaise, 0);
  const rawCredit = cancellations.reduce((sum, c) => sum + c.refundPaise, 0);
  return {
    totalCreditPaise: Math.min(rawCredit, feePaidCapPaise),
    feePaidCapPaise,
  };
}

export async function cancelMealsForStudent(input: {
  userId: string;
  dates: string[];
  meals: MealType[];
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);
  const maxDateIst = addIstDays(todayIst, MAX_ADVANCE_CANCEL_DAYS);

  if (input.dates.length === 0 || input.meals.length === 0) {
    throw new BadRequestError("Select at least one date and one meal.");
  }

  const profile = await prisma.studentProfile.findUnique({
    where: { userId: input.userId },
    include: {
      user: { select: { name: true } },
      subscriptions: {
        where: { status: SubscriptionStatus.ACTIVE },
        orderBy: { endDate: "desc" },
      },
    },
  });

  if (!profile) throw new NotFoundError("Student profile not found.");
  if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
    throw new ForbiddenError("Only approved students can cancel meals.");
  }

  const uniqueDates = Array.from(new Set(input.dates)).sort();
  for (const d of uniqueDates) {
    if (d < todayIst) {
      throw new BadRequestError(`Cannot cancel meals for past IST date ${d}.`);
    }
    if (diffIstDays(todayIst, d) > MAX_ADVANCE_CANCEL_DAYS || d > maxDateIst) {
      throw new BadRequestError(
        `Cancellations are allowed up to ${MAX_ADVANCE_CANCEL_DAYS} days ahead.`
      );
    }
  }

  const results: Array<{ mealDate: string; mealType: MealType; refundPaise: number }> = [];

  for (const mealDate of uniqueDates) {
    const effectiveSub = selectEffectiveSubscription(profile.subscriptions, mealDate);
    const lifecycle = computePlanLifecycleState(effectiveSub, mealDate);
    const currentLifecycle = computePlanLifecycleState(
      selectEffectiveSubscription(profile.subscriptions, todayIst),
      todayIst
    );

    if (
      !currentLifecycle.canCancel ||
      !effectiveSub ||
      (!lifecycle.canCancel && mealDate > effectiveSub.endDate)
    ) {
      throw new ForbiddenError(`Your mess plan does not cover meal cancellation on ${mealDate}.`);
    }

    for (const mealType of input.meals) {
      const schedule = await getMealScheduleForDate(mealDate, mealType);
      const menuItem = await prisma.menuItem.findUnique({
        where: { mealDate_mealType: { mealDate, mealType } },
      });

      const inEmergencyWindow =
        menuItem?.emergencyWindowUntil != null &&
        now.getTime() < menuItem.emergencyWindowUntil.getTime();

      if (!canBypassCutoffForDemo() && !inEmergencyWindow) {
        if (!isStrictlyBefore(now, schedule.cutoffUtc)) {
          throw new BadRequestError(
            `Cut-off passed for ${mealDate} ${mealType}. Cancellations must be strictly before cut-off.`,
            "CUTOFF_PASSED"
          );
        }
      }

      const { saved, events } = await prisma.$transaction(async (tx) => {
        const existing = await tx.cancellation.findUnique({
          where: {
            studentId_mealDate_mealType: {
              studentId: profile.id,
              mealDate,
              mealType,
            },
          },
        });
        if (existing && existing.status === CancellationStatus.CANCELLED) {
          return { saved: existing, events: [] };
        }

        const allCancelled = await tx.cancellation.findMany({
          where: { studentId: profile.id, status: CancellationStatus.CANCELLED },
          select: { refundPaise: true },
        });
        const totalEarned = allCancelled.reduce((sum, c) => sum + c.refundPaise, 0);
        const allSubs = await tx.subscription.findMany({
          where: {
            studentId: profile.id,
            status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] },
          },
          select: { amountPaidPaise: true },
        });
        const feeCap = allSubs.reduce((sum, s) => sum + s.amountPaidPaise, 0);

        const creditPaise = computeCappedRefundAddition(
          totalEarned,
          schedule.refundValuePaise,
          feeCap
        );

        const row = await tx.cancellation.upsert({
          where: {
            studentId_mealDate_mealType: {
              studentId: profile.id,
              mealDate,
              mealType,
            },
          },
          update: {
            status: CancellationStatus.CANCELLED,
            refundPaise: creditPaise,
            cancelledAt: now,
            uncancelledAt: null,
            isAdminAction: false,
            adminId: null,
          },
          create: {
            studentId: profile.id,
            mealDate,
            mealType,
            status: CancellationStatus.CANCELLED,
            refundPaise: creditPaise,
            cancelledAt: now,
            isAdminAction: false,
          },
        });

        await tx.qrPass.updateMany({
          where: {
            studentId: profile.id,
            mealDate,
            mealType,
            status: QrPassStatus.ISSUED,
          },
          data: { status: QrPassStatus.REVOKED },
        });

        const nextBalance = Math.min(totalEarned + row.refundPaise, feeCap);
        const outbox = await recordRealtimeEventsInTx(tx, [
          {
            channel: adminChannel(),
            eventType: "meal.cancelled",
            entityType: "Cancellation",
            entityId: row.id,
            payload: {
              mealDate,
              mealType,
              studentProfileId: profile.id,
              studentName: profile.user.name,
              messId: profile.messId,
              isAdminAction: false,
            },
            createdAt: now,
          },
          {
            channel: studentChannel(input.userId),
            eventType: "meal.cancelled",
            entityType: "Cancellation",
            entityId: row.id,
            payload: {
              mealDate,
              mealType,
              refundPaise: row.refundPaise,
              refundBalancePaise: nextBalance,
              isAdminAction: false,
            },
            createdAt: now,
          },
        ]);

        return { saved: row, events: outbox };
      });

      dispatchCommittedRealtimeEvents(events);
      results.push({ mealDate, mealType, refundPaise: saved.refundPaise });
    }
  }

  if (results.length > 0) {
    const adminAlertEvents = await prisma.$transaction((tx) =>
      createAdminNotificationsInTx(tx, {
        type: "MEAL_CANCELLED",
        title: "Meal Cancelled by Student",
        body: `${profile.user.name} cancelled ${results.length} meal slot(s) starting ${results[0]!.mealDate}.`,
        payloadJson: {
          studentProfileId: profile.id,
          messId: profile.messId,
          count: results.length,
        },
        createdAt: now,
      })
    );
    dispatchCommittedRealtimeEvents(adminAlertEvents);
  }

  return results;
}

export async function uncancelMealForStudent(input: {
  userId: string;
  mealDate: string;
  mealType: MealType;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);

  if (input.mealDate < todayIst) {
    throw new BadRequestError("Cannot un-cancel a past meal.");
  }

  const profile = await prisma.studentProfile.findUnique({
    where: { userId: input.userId },
    include: {
      user: { select: { name: true } },
      subscriptions: {
        where: { status: SubscriptionStatus.ACTIVE },
        orderBy: { endDate: "desc" },
      },
    },
  });
  if (!profile || profile.approvalStatus !== ApprovalStatus.APPROVED) {
    throw new ForbiddenError("Only approved students can un-cancel meals.");
  }

  const currentLifecycle = computePlanLifecycleState(
    selectEffectiveSubscription(profile.subscriptions, todayIst),
    todayIst
  );
  if (!currentLifecycle.canCancel) {
    throw new ForbiddenError("Expired plan cannot un-cancel meals.");
  }

  const menuItem = await prisma.menuItem.findUnique({
    where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
  });
  if (menuItem?.isMealClosed) {
    throw new ForbiddenError("This meal was closed by the admin and cannot be un-cancelled.");
  }

  const schedule = await getMealScheduleForDate(input.mealDate, input.mealType);
  const inEmergencyWindow =
    menuItem?.emergencyWindowUntil != null &&
    now.getTime() < menuItem.emergencyWindowUntil.getTime();

  if (!canBypassCutoffForDemo() && !inEmergencyWindow) {
    if (!isStrictlyBefore(now, schedule.cutoffUtc)) {
      throw new BadRequestError("Cut-off passed. Cannot un-cancel this meal.", "CUTOFF_PASSED");
    }
  }

  const { updated, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.cancellation.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
    });
    if (!existing || existing.status !== CancellationStatus.CANCELLED) {
      throw new BadRequestError("Meal is not currently cancelled.");
    }

    const row = await tx.cancellation.update({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
      data: {
        status: CancellationStatus.UNCANCELLED,
        refundPaise: 0,
        uncancelledAt: now,
      },
    });

    const revokedPass = await tx.qrPass.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
    });
    if (revokedPass && revokedPass.status === QrPassStatus.REVOKED) {
      await tx.qrPass.update({
        where: { id: revokedPass.id },
        data: {
          status: QrPassStatus.ISSUED,
          code: generateOpaqueToken(12),
          secret: generateOpaqueToken(24),
        },
      });
    }

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "meal.uncancelled",
        entityType: "Cancellation",
        entityId: row.id,
        payload: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          studentProfileId: profile.id,
          messId: profile.messId,
        },
        createdAt: now,
      },
      {
        channel: studentChannel(input.userId),
        eventType: "meal.uncancelled",
        entityType: "Cancellation",
        entityId: row.id,
        payload: { mealDate: input.mealDate, mealType: input.mealType },
        createdAt: now,
      },
    ]);

    return { updated: row, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return updated;
}

export async function adminToggleStudentMeal(input: {
  adminUserId: string;
  studentProfileId: string;
  mealDate: string;
  mealType: MealType;
  action: "CANCEL" | "ADD";
  reason: string;
  ipAddress: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const schedule = await getMealScheduleForDate(input.mealDate, input.mealType);
  const isPostCutoff = now.getTime() >= schedule.cutoffUtc.getTime();

  return prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { id: input.studentProfileId },
      include: {
        subscriptions: {
          where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] } },
        },
      },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");

    if (input.action === "CANCEL") {
      const earned = await tx.cancellation.findMany({
        where: { studentId: profile.id, status: CancellationStatus.CANCELLED },
        select: { refundPaise: true },
      });
      const totalEarned = earned.reduce((sum, c) => sum + c.refundPaise, 0);
      const feeCap = profile.subscriptions.reduce((sum, s) => sum + s.amountPaidPaise, 0);
      const creditPaise = computeCappedRefundAddition(
        totalEarned,
        schedule.refundValuePaise,
        feeCap
      );

      await tx.cancellation.upsert({
        where: {
          studentId_mealDate_mealType: {
            studentId: profile.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
          },
        },
        update: {
          status: CancellationStatus.CANCELLED,
          refundPaise: creditPaise,
          cancelledAt: now,
          uncancelledAt: null,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: input.reason.trim(),
        },
        create: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          status: CancellationStatus.CANCELLED,
          refundPaise: creditPaise,
          cancelledAt: now,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: input.reason.trim(),
        },
      });

      await tx.qrPass.updateMany({
        where: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          status: QrPassStatus.ISSUED,
        },
        data: { status: QrPassStatus.REVOKED },
      });
    } else {
      await tx.cancellation.upsert({
        where: {
          studentId_mealDate_mealType: {
            studentId: profile.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
          },
        },
        update: {
          status: CancellationStatus.UNCANCELLED,
          refundPaise: 0,
          uncancelledAt: now,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: input.reason.trim(),
        },
        create: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          status: CancellationStatus.UNCANCELLED,
          refundPaise: 0,
          cancelledAt: now,
          uncancelledAt: now,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: input.reason.trim(),
        },
      });

      const existingQr = await tx.qrPass.findUnique({
        where: {
          studentId_mealDate_mealType: {
            studentId: profile.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
          },
        },
      });
      if (existingQr && existingQr.status === QrPassStatus.REVOKED) {
        await tx.qrPass.update({
          where: { id: existingQr.id },
          data: {
            status: QrPassStatus.ISSUED,
            code: generateOpaqueToken(12),
            secret: generateOpaqueToken(24),
          },
        });
      } else if (!existingQr && isPostCutoff) {
        await tx.qrPass.create({
          data: {
            studentId: profile.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
            code: generateOpaqueToken(12),
            secret: generateOpaqueToken(24),
            status: QrPassStatus.ISSUED,
          },
        });
      }
    }

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: input.action === "CANCEL" ? "ADMIN_MEAL_LATE_CANCEL" : "ADMIN_MEAL_LATE_ADD",
        targetType: "StudentProfile",
        targetId: profile.id,
        afterJson: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          reason: input.reason.trim(),
          isPostCutoff,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const { outcome, events } = await (async () => {
      const notif = await tx.notification.create({
        data: {
          userId: profile.userId,
          type: input.action === "CANCEL" ? "MEAL_CANCELLED" : "MEAL_RESTORED",
          title:
            input.action === "CANCEL"
              ? `Meal Cancelled by Admin (${input.mealDate} ${input.mealType})`
              : `Meal Restored by Admin (${input.mealDate} ${input.mealType})`,
          body: input.reason.trim(),
          payloadJson: { mealDate: input.mealDate, mealType: input.mealType },
          channel: "IN_APP",
        },
      });

      const evType = input.action === "CANCEL" ? "meal.cancelled" : "meal.uncancelled";
      const outbox = await recordRealtimeEventsInTx(tx, [
        {
          channel: studentChannel(profile.userId),
          eventType: evType,
          entityType: "Cancellation",
          entityId: `${profile.id}:${input.mealDate}:${input.mealType}`,
          payload: {
            mealDate: input.mealDate,
            mealType: input.mealType,
            isAdminAction: true,
            reason: input.reason.trim(),
          },
          createdAt: now,
        },
        {
          channel: studentChannel(profile.userId),
          eventType: "notification.created",
          entityType: "Notification",
          entityId: notif.id,
          payload: {
            notificationId: notif.id,
            type: notif.type,
            title: notif.title,
            body: notif.body,
          },
          createdAt: now,
        },
        {
          channel: adminChannel(),
          eventType: evType,
          entityType: "Cancellation",
          entityId: `${profile.id}:${input.mealDate}:${input.mealType}`,
          payload: {
            mealDate: input.mealDate,
            mealType: input.mealType,
            studentProfileId: profile.id,
            isAdminAction: true,
          },
          createdAt: now,
        },
      ]);
      return { outcome: { ok: true, isPostCutoff }, events: outbox };
    })();

    return { outcome, events };
  })
    .then(({ outcome, events }) => {
      dispatchCommittedRealtimeEvents(events);
      return outcome;
    });
}

export async function closeMealForAll(input: {
  adminUserId: string;
  mealDate: string;
  mealType: MealType;
  reason: string;
  ipAddress: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const schedule = await getMealScheduleForDate(input.mealDate, input.mealType);

  const eligibleStudents = await prisma.studentProfile.findMany({
    where: {
      approvalStatus: ApprovalStatus.APPROVED,
      subscriptions: {
        some: { status: SubscriptionStatus.ACTIVE },
      },
    },
    include: {
      user: true,
      subscriptions: {
        where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] } },
      },
      cancellations: {
        where: { status: CancellationStatus.CANCELLED },
        select: { refundPaise: true },
      },
    },
  });

  let closedCount = 0;

  await prisma.$transaction(async (tx) => {
    await tx.menuItem.upsert({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
      update: {
        isMealClosed: true,
        closedReason: input.reason.trim(),
        updatedById: input.adminUserId,
      },
      create: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        dishes: [],
        normalizedDishes: [],
        isMealClosed: true,
        closedReason: input.reason.trim(),
        updatedById: input.adminUserId,
      },
    });

    for (const student of eligibleStudents) {
      const sub = selectEffectiveSubscription(student.subscriptions, input.mealDate);
      const lifecycle = computePlanLifecycleState(sub, input.mealDate);
      if (!lifecycle.canViewAndEat) continue;

      const existing = await tx.cancellation.findUnique({
        where: {
          studentId_mealDate_mealType: {
            studentId: student.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
          },
        },
      });
      if (existing && existing.status === CancellationStatus.CANCELLED) continue;

      const totalEarned = student.cancellations.reduce((sum, c) => sum + c.refundPaise, 0);
      const feeCap = student.subscriptions.reduce((sum, s) => sum + s.amountPaidPaise, 0);
      const creditPaise = computeCappedRefundAddition(
        totalEarned,
        schedule.refundValuePaise,
        feeCap
      );

      await tx.cancellation.upsert({
        where: {
          studentId_mealDate_mealType: {
            studentId: student.id,
            mealDate: input.mealDate,
            mealType: input.mealType,
          },
        },
        update: {
          status: CancellationStatus.CANCELLED,
          refundPaise: creditPaise,
          cancelledAt: now,
          uncancelledAt: null,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: `Meal closed: ${input.reason.trim()}`,
        },
        create: {
          studentId: student.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          status: CancellationStatus.CANCELLED,
          refundPaise: creditPaise,
          cancelledAt: now,
          isAdminAction: true,
          adminId: input.adminUserId,
          reason: `Meal closed: ${input.reason.trim()}`,
        },
      });
      closedCount++;
    }

    await tx.qrPass.updateMany({
      where: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        status: QrPassStatus.ISSUED,
      },
      data: { status: QrPassStatus.REVOKED },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "MEAL_CLOSED_FOR_ALL",
        targetType: "MenuItem",
        targetId: `${input.mealDate}:${input.mealType}`,
        afterJson: { reason: input.reason.trim(), affectedStudents: closedCount },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outboxInputs: RealtimeOutboxInput[] = [
      {
        channel: broadcastStudentsChannel(),
        eventType: "meal.closed",
        entityType: "MenuItem",
        entityId: `${input.mealDate}:${input.mealType}`,
        payload: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          reason: input.reason.trim(),
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "meal.closed",
        entityType: "MenuItem",
        entityId: `${input.mealDate}:${input.mealType}`,
        payload: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          reason: input.reason.trim(),
          closedCount,
        },
        createdAt: now,
      },
    ];
    return recordRealtimeEventsInTx(tx, outboxInputs);
  }).then((events) => {
    dispatchCommittedRealtimeEvents(events);
  });

  await Promise.all(
    eligibleStudents.map((s) =>
      sendNotification({
        userId: s.userId,
        audience: "STUDENT",
        toEmail: s.user.email,
        toName: s.user.name,
        type: "MEAL_CLOSED",
        payloadJson: { mealDate: input.mealDate, mealType: input.mealType },
        title: `Mess Meal Closed: ${input.mealDate} ${input.mealType}`,
        body: `The ${input.mealType} meal on ${input.mealDate} is closed (${input.reason.trim()}). Refund credit has been applied automatically.`,
        sendEmail: false,
      })
    )
  );

  return { closedCount };
}

export async function reopenMealForAll(input: {
  adminUserId: string;
  mealDate: string;
  mealType: MealType;
  reason?: string;
  ipAddress: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const events = await prisma.$transaction(async (tx) => {
    const existing = await tx.menuItem.findUnique({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
    });
    if (!existing || !existing.isMealClosed) {
      throw new BadRequestError("This meal is not currently closed.");
    }

    await tx.menuItem.update({
      where: { id: existing.id },
      data: {
        isMealClosed: false,
        closedReason: null,
        updatedById: input.adminUserId,
      },
    });

    await tx.cancellation.updateMany({
      where: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        isAdminAction: true,
        status: CancellationStatus.CANCELLED,
        reason: { startsWith: "Meal closed:" },
      },
      data: {
        status: CancellationStatus.UNCANCELLED,
        refundPaise: 0,
        uncancelledAt: now,
      },
    });

    await tx.qrPass.updateMany({
      where: {
        mealDate: input.mealDate,
        mealType: input.mealType,
        status: QrPassStatus.REVOKED,
      },
      data: { status: QrPassStatus.ISSUED },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "MEAL_REOPENED_FOR_ALL",
        targetType: "MenuItem",
        targetId: `${input.mealDate}:${input.mealType}`,
        afterJson: { reason: input.reason?.trim() || "Reopened by admin" },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    return recordRealtimeEventsInTx(tx, [
      {
        channel: broadcastStudentsChannel(),
        eventType: "meal.reopened",
        entityType: "MenuItem",
        entityId: `${input.mealDate}:${input.mealType}`,
        payload: { mealDate: input.mealDate, mealType: input.mealType },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "meal.reopened",
        entityType: "MenuItem",
        entityId: `${input.mealDate}:${input.mealType}`,
        payload: { mealDate: input.mealDate, mealType: input.mealType },
        createdAt: now,
      },
    ]);
  });

  dispatchCommittedRealtimeEvents(events);
  return { reopened: true };
}

export async function listStudentUpcomingMeals(userId: string, startDate: string, days = 7) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    include: {
      cancellations: {
        where: {
          mealDate: { gte: startDate, lte: addIstDays(startDate, days) },
        },
      },
    },
  });
  if (!profile) throw new NotFoundError("Student profile not found.");

  const cancelMap = new Map(profile.cancellations.map((c) => [`${c.mealDate}:${c.mealType}`, c]));

  const rows = [];
  for (let i = 0; i < days; i++) {
    const mealDate = addIstDays(startDate, i);
    for (const mealType of ALL_MEALS) {
      const schedule = await getMealScheduleForDate(mealDate, mealType);
      const cancel = cancelMap.get(`${mealDate}:${mealType}`);
      rows.push({
        mealDate,
        mealType,
        cutoffUtc: schedule.cutoffUtc.toISOString(),
        windowStartUtc: schedule.windowStartUtc.toISOString(),
        windowEndUtc: schedule.windowEndUtc.toISOString(),
        isCancelled: cancel?.status === CancellationStatus.CANCELLED,
        refundPaise: cancel?.status === CancellationStatus.CANCELLED ? cancel.refundPaise : 0,
      });
    }
  }
  return rows;
}
