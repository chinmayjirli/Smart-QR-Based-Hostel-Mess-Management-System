import {
  ApprovalStatus,
  MealType,
  PaymentMode,
  PlanType,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { isDemoMode } from "@/lib/env";
import { BadRequestError, ConflictError, NotFoundError } from "@/lib/errors";
import {
  addIstDays,
  diffIstDays,
  getMealCutoffUtc,
  getMealWindowUtc,
  toIstDateString,
} from "@/lib/time/ist";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { planRepository } from "@/repositories/plan.repository";
import { settingsRepository } from "@/repositories/settings.repository";
import { calculatePlanEndDate } from "@/services/approval.service";
import { createAdminNotificationsInTx, sendNotification } from "@/services/notification.service";
import { dispatchCommittedRealtimeEvents, recordRealtimeEventsInTx } from "@/services/realtime.service";

export type PlanLifecycleState = "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";

export interface MealScheduleWindow {
  mealDate: string;
  mealType: MealType;
  startMinutes: number;
  endMinutes: number;
  windowStartUtc: Date;
  windowEndUtc: Date;
  cutoffUtc: Date;
  guestCutoffUtc: Date;
  refundValuePaise: number;
  guestMealFeePaise: number;
  maxGuestsPerHostPerMeal: number;
}

export interface MealSettingValues {
  effectiveFrom?: string;
  breakfastStartMin: number;
  breakfastEndMin: number;
  lunchStartMin: number;
  lunchEndMin: number;
  dinnerStartMin: number;
  dinnerEndMin: number;
  cutoffMinutesBefore: number;
  guestCutoffMinutesBefore: number;
  maxGuestsPerHostPerMeal: number;
  refundValuePaise: number;
  guestMealFeePaise: number;
}

const DEFAULT_MEAL_SETTING_VALUES: MealSettingValues = {
  breakfastStartMin: 450,
  breakfastEndMin: 630,
  lunchStartMin: 750,
  lunchEndMin: 900,
  dinnerStartMin: 1200,
  dinnerEndMin: 1290,
  cutoffMinutesBefore: 240,
  guestCutoffMinutesBefore: 120,
  maxGuestsPerHostPerMeal: 3,
  refundValuePaise: 4000,
  guestMealFeePaise: 6000,
};

export function resolveMealSettingFromList<T extends { effectiveFrom: string }>(
  settingsDesc: T[],
  mealDate: string
): T | null {
  for (const s of settingsDesc) {
    if (s.effectiveFrom <= mealDate) return s;
  }
  return null;
}

export function buildMealScheduleFromSetting(
  mealDate: string,
  mealType: MealType,
  rawSetting: MealSettingValues | null | undefined
): MealScheduleWindow {
  const setting = rawSetting ?? DEFAULT_MEAL_SETTING_VALUES;

  let startMinutes = setting.breakfastStartMin;
  let endMinutes = setting.breakfastEndMin;
  if (mealType === MealType.LUNCH) {
    startMinutes = setting.lunchStartMin;
    endMinutes = setting.lunchEndMin;
  } else if (mealType === MealType.DINNER) {
    startMinutes = setting.dinnerStartMin;
    endMinutes = setting.dinnerEndMin;
  }

  const window = getMealWindowUtc(mealDate, startMinutes, endMinutes);
  const cutoffUtc = getMealCutoffUtc(mealDate, startMinutes, setting.cutoffMinutesBefore);
  const guestCutoffUtc = getMealCutoffUtc(mealDate, startMinutes, setting.guestCutoffMinutesBefore);

  return {
    mealDate,
    mealType,
    startMinutes,
    endMinutes,
    windowStartUtc: window.start,
    windowEndUtc: window.end,
    cutoffUtc,
    guestCutoffUtc,
    refundValuePaise: setting.refundValuePaise,
    guestMealFeePaise: setting.guestMealFeePaise,
    maxGuestsPerHostPerMeal: setting.maxGuestsPerHostPerMeal,
  };
}

export async function getMealScheduleForDate(
  mealDate: string,
  mealType: MealType
): Promise<MealScheduleWindow> {
  const setting = await settingsRepository.findEffectiveMealSetting(mealDate);
  return buildMealScheduleFromSetting(mealDate, mealType, setting);
}

export async function getOpenMealWindowForScanner(now: Date = new Date()): Promise<{
  isOpen: boolean;
  mealType: MealType | null;
  windowEndUtc: Date | null;
}> {
  const todayIst = toIstDateString(now);
  for (const mealType of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
    const schedule = await getMealScheduleForDate(todayIst, mealType);
    if (
      now.getTime() >= schedule.windowStartUtc.getTime() &&
      now.getTime() <= schedule.windowEndUtc.getTime()
    ) {
      return { isOpen: true, mealType, windowEndUtc: schedule.windowEndUtc };
    }
  }
  return { isOpen: false, mealType: null, windowEndUtc: null };
}

export function selectEffectiveSubscription<
  T extends { startDate: string; endDate: string; graceDays: number; status: SubscriptionStatus },
>(subscriptions: T[], targetIstDate: string): T | null {
  const active = subscriptions.filter((s) => s.status === SubscriptionStatus.ACTIVE);
  if (active.length === 0) return null;

  const covering = active.find((s) => s.startDate <= targetIstDate && targetIstDate <= s.endDate);
  if (covering) return covering;

  const inGrace = active.find(
    (s) => targetIstDate > s.endDate && targetIstDate <= addIstDays(s.endDate, s.graceDays)
  );
  if (inGrace) return inGrace;

  const sortedByEnd = [...active].sort((a, b) => b.endDate.localeCompare(a.endDate));
  return sortedByEnd[0] ?? null;
}

/**
 * Pure read-time derivation of plan lifecycle (ACTIVE -> GRACE -> EXPIRED).
 * Never relies on cron jobs.
 */
export function computePlanLifecycleState(
  sub: { startDate: string; endDate: string; graceDays: number; status: SubscriptionStatus } | null,
  todayIst: string
): {
  state: PlanLifecycleState;
  daysUntilEnd: number | null;
  graceEndDate: string | null;
  canViewAndEat: boolean;
  canCancel: boolean;
} {
  if (!sub || sub.status !== SubscriptionStatus.ACTIVE) {
    return {
      state: sub ? "EXPIRED" : "NONE",
      daysUntilEnd: null,
      graceEndDate: null,
      canViewAndEat: false,
      canCancel: false,
    };
  }

  const graceEndDate = addIstDays(sub.endDate, sub.graceDays);
  const daysUntilEnd = diffIstDays(todayIst, sub.endDate);

  if (todayIst <= sub.endDate) {
    return {
      state: "ACTIVE",
      daysUntilEnd,
      graceEndDate,
      canViewAndEat: true,
      canCancel: true,
    };
  }

  if (todayIst <= graceEndDate) {
    return {
      state: "GRACE",
      daysUntilEnd,
      graceEndDate,
      canViewAndEat: true,
      canCancel: true,
    };
  }

  return {
    state: "EXPIRED",
    daysUntilEnd,
    graceEndDate,
    canViewAndEat: false,
    canCancel: false,
  };
}

/**
 * Emits idempotent 5/3/1-day expiry reminders and post-grace expiry notices on read.
 */
export interface PreloadedLifecycleProfile {
  id: string;
  userId: string;
  approvalStatus: ApprovalStatus;
  user: { name: string; email: string };
  subscriptions: Array<{
    startDate: string;
    endDate: string;
    graceDays: number;
    status: SubscriptionStatus;
    planType: PlanType;
  }>;
}

export async function evaluateAndNotifyStudentLifecycle(
  studentProfileId: string,
  now: Date = new Date(),
  preloadedProfile?: PreloadedLifecycleProfile
) {
  const todayIst = toIstDateString(now);
  const profile =
    preloadedProfile ??
    (await prisma.studentProfile.findUnique({
      where: { id: studentProfileId },
      include: {
        user: true,
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { endDate: "desc" },
        },
      },
    }));

  if (!profile) throw new NotFoundError("Student profile not found.");
  const activeSub = selectEffectiveSubscription(profile.subscriptions, todayIst);
  const lifecycle = computePlanLifecycleState(activeSub, todayIst);

  if (
    profile.approvalStatus === ApprovalStatus.APPROVED &&
    activeSub &&
    lifecycle.daysUntilEnd !== null
  ) {
    if (
      lifecycle.state === "ACTIVE" &&
      (lifecycle.daysUntilEnd === 5 || lifecycle.daysUntilEnd === 3 || lifecycle.daysUntilEnd === 1)
    ) {
      const title = `Plan Expiry Reminder (${lifecycle.daysUntilEnd} day${lifecycle.daysUntilEnd === 1 ? "" : "s"} left - ${activeSub.endDate})`;
      const existing = await prisma.notification.findFirst({
        where: { userId: profile.userId, title },
      });
      if (!existing) {
        await sendNotification({
          userId: profile.userId,
          toEmail: profile.user.email,
          toName: profile.user.name,
          title,
          body: `Your ${activeSub.planType} mess plan expires on ${activeSub.endDate} (IST). Renew early to avoid interruption.`,
          sendEmail: true,
        });
      }
    } else if (lifecycle.state === "EXPIRED") {
      const title = `Mess Plan Expired (${activeSub.endDate})`;
      const existing = await prisma.notification.findFirst({
        where: { userId: profile.userId, title },
      });
      if (!existing) {
        await sendNotification({
          userId: profile.userId,
          toEmail: profile.user.email,
          toName: profile.user.name,
          title,
          body: `Your mess plan and ${activeSub.graceDays}-day grace period have ended (${lifecycle.graceEndDate}). Please request renewal and complete offline payment.`,
          sendEmail: true,
        });
      }
    }
  }

  return { profile, activeSub, lifecycle };
}

export async function requestStudentRenewal(userId: string, ipAddress: string) {
  const { updated, events } = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { userId },
      include: { user: { select: { name: true } } },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");
    if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
      throw new BadRequestError("Only approved students can request plan renewal.");
    }

    const saved = await tx.studentProfile.update({
      where: { id: profile.id },
      data: { renewalRequestedAt: new Date() },
    });

    await auditLogRepository.insert(
      {
        actorId: userId,
        actorRole: Role.STUDENT,
        action: "RENEWAL_REQUESTED",
        targetType: "StudentProfile",
        targetId: profile.id,
        ipAddress,
      },
      tx
    );

    const adminNotifEvents = await createAdminNotificationsInTx(tx, {
      type: "RENEWAL_REQUESTED",
      title: "Renewal Requested",
      body: `${profile.user.name} (${profile.messId ?? profile.usn ?? "Student"}) requested plan renewal.`,
      payloadJson: { studentProfileId: profile.id, messId: profile.messId },
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "subscription.updated",
        entityType: "StudentProfile",
        entityId: profile.id,
        payload: { action: "RENEWAL_REQUESTED", profileId: profile.id, messId: profile.messId },
      },
      {
        channel: studentChannel(userId),
        eventType: "subscription.updated",
        entityType: "StudentProfile",
        entityId: profile.id,
        payload: { action: "RENEWAL_REQUESTED" },
      },
    ]);

    return { updated: saved, events: [...adminNotifEvents, ...outbox] };
  });

  dispatchCommittedRealtimeEvents(events);
  return updated;
}

export async function renewStudentSubscription(input: {
  studentProfileId: string;
  adminUserId: string;
  planType: PlanType;
  amountPaidPaise: number;
  paymentMode: PaymentMode;
  referenceNote?: string;
  ipAddress: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const todayIst = toIstDateString(now);

  const { created, events } = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { id: input.studentProfileId },
      include: {
        user: true,
        subscriptions: {
          where: { status: SubscriptionStatus.ACTIVE },
          orderBy: { endDate: "desc" },
          take: 1,
        },
      },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");
    if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
      throw new ConflictError("Only approved students can be renewed.");
    }

    const plan = await planRepository.findByType(input.planType, tx);
    if (!plan || !plan.isActive) throw new BadRequestError("Selected plan is unavailable.");

    const currentSub = profile.subscriptions[0] ?? null;
    const lifecycle = computePlanLifecycleState(currentSub, todayIst);

    // Assumed default: early renewal extends from current endDate + 1 while ACTIVE or GRACE,
    // otherwise starts from today (IST).
    let startDate = todayIst;
    if (currentSub && (lifecycle.state === "ACTIVE" || lifecycle.state === "GRACE")) {
      startDate = addIstDays(currentSub.endDate, 1);
    }

    const endDate = calculatePlanEndDate(startDate, plan.type, plan.durationDays);

    if (currentSub && lifecycle.state === "EXPIRED") {
      await tx.subscription.update({
        where: { id: currentSub.id },
        data: { status: SubscriptionStatus.CLOSED },
      });
    }

    const saved = await tx.subscription.create({
      data: {
        studentId: profile.id,
        planId: plan.id,
        planType: plan.type,
        amountPaidPaise: input.amountPaidPaise,
        paymentMode: input.paymentMode,
        referenceNote: input.referenceNote?.trim() || null,
        startDate,
        endDate,
        graceDays: plan.graceDays,
        approvedById: input.adminUserId,
      },
    });

    await tx.studentProfile.update({
      where: { id: profile.id },
      data: { renewalRequestedAt: null },
    });

    const notif = await tx.notification.create({
      data: {
        userId: profile.userId,
        type: "SUBSCRIPTION_RENEWED",
        title: "Subscription Renewed",
        body: `Your ${saved.planType} mess plan has been renewed (${saved.startDate} to ${saved.endDate}).`,
        payloadJson: { subscriptionId: saved.id, planType: saved.planType },
        channel: "IN_APP",
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "SUBSCRIPTION_RENEWED",
        targetType: "Subscription",
        targetId: saved.id,
        beforeJson: currentSub
          ? { previousSubId: currentSub.id, previousEndDate: currentSub.endDate }
          : null,
        afterJson: {
          planType: saved.planType,
          startDate: saved.startDate,
          endDate: saved.endDate,
          amountPaidPaise: saved.amountPaidPaise,
        },
        ipAddress: input.ipAddress,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(profile.userId),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: saved.id,
        payload: {
          action: "RENEWED",
          planType: saved.planType,
          startDate: saved.startDate,
          endDate: saved.endDate,
        },
      },
      {
        channel: studentChannel(profile.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "SUBSCRIPTION_RENEWED",
          title: notif.title,
          body: notif.body,
        },
      },
      {
        channel: adminChannel(),
        eventType: "subscription.updated",
        entityType: "Subscription",
        entityId: saved.id,
        payload: { action: "RENEWED", profileId: profile.id, planType: saved.planType },
      },
    ]);

    return { created: saved, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return created;
}

export function canBypassCutoffForDemo(): boolean {
  return isDemoMode();
}
