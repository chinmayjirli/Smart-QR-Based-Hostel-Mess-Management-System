import { ApprovalStatus, MealType, PaymentMode, Role, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { generateOpaqueToken } from "@/lib/security/crypto";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { isStrictlyBefore, toIstDateString } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import {
  canBypassCutoffForDemo,
  computePlanLifecycleState,
  getMealScheduleForDate,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";
import { createAdminNotificationsInTx } from "@/services/notification.service";
import { dispatchCommittedRealtimeEvents, recordRealtimeEventsInTx } from "@/services/realtime.service";

export async function prebookGuestsForStudent(input: {
  userId: string;
  mealDate: string;
  mealType: MealType;
  guestCount: number;
  paymentMode: PaymentMode;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);

  if (input.mealDate < todayIst) {
    throw new BadRequestError("Cannot book guests for past dates.");
  }

  const profile = await prisma.studentProfile.findUnique({
    where: { userId: input.userId },
    include: {
      user: { select: { name: true } },
      subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
    },
  });
  if (!profile || profile.approvalStatus !== ApprovalStatus.APPROVED) {
    throw new ForbiddenError("Only approved students can pre-book guests.");
  }

  const sub = selectEffectiveSubscription(profile.subscriptions, input.mealDate);
  if (!computePlanLifecycleState(sub, input.mealDate).canViewAndEat) {
    throw new ForbiddenError("Your mess plan does not cover guest booking on this date.");
  }

  const schedule = await getMealScheduleForDate(input.mealDate, input.mealType);

  if (!canBypassCutoffForDemo() && !isStrictlyBefore(now, schedule.guestCutoffUtc)) {
    throw new BadRequestError(
      "Guest pre-booking cut-off has passed for this meal.",
      "GUEST_CUTOFF_PASSED"
    );
  }

  if (input.guestCount < 1 || input.guestCount > schedule.maxGuestsPerHostPerMeal) {
    throw new BadRequestError(
      `Guests per booking must be between 1 and ${schedule.maxGuestsPerHostPerMeal}.`
    );
  }

  const existingBookings = await prisma.guest.findMany({
    where: {
      hostStudentId: profile.id,
      mealDate: input.mealDate,
      mealType: input.mealType,
      isWalkIn: false,
    },
  });
  const alreadyBooked = existingBookings.reduce((sum, b) => sum + b.guestCount, 0);
  if (alreadyBooked + input.guestCount > schedule.maxGuestsPerHostPerMeal) {
    throw new BadRequestError(
      `Maximum of ${schedule.maxGuestsPerHostPerMeal} pre-booked guests per host per meal exceeded.`
    );
  }

  const qrCodes = Array.from({ length: input.guestCount }, () => generateOpaqueToken(12));
  const qrSecret = generateOpaqueToken(24);
  const amountPaise = input.guestCount * schedule.guestMealFeePaise;

  const { created, events } = await prisma.$transaction(async (tx) => {
    const row = await tx.guest.create({
      data: {
        hostStudentId: profile.id,
        mealDate: input.mealDate,
        mealType: input.mealType,
        guestCount: input.guestCount,
        amountPaise,
        paymentMode: input.paymentMode,
        isWalkIn: false,
        qrCodes,
        qrSecret,
        recordedById: input.userId,
        createdAt: now,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.userId,
        actorRole: Role.STUDENT,
        action: "GUEST_PREBOOKED",
        targetType: "Guest",
        targetId: row.id,
        afterJson: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          guestCount: row.guestCount,
          amountPaise: row.amountPaise,
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const notifEvents = await createAdminNotificationsInTx(tx, {
      type: "GUEST_BOOKED",
      title: "Guest Meal Pre-Booked",
      body: `${profile.user.name} booked ${row.guestCount} guest(s) for ${row.mealDate} ${row.mealType}.`,
      payloadJson: { guestId: row.id, mealDate: row.mealDate, mealType: row.mealType },
      createdAt: now,
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "guest.booked",
        entityType: "Guest",
        entityId: row.id,
        payload: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          guestCount: row.guestCount,
          isWalkIn: false,
        },
        createdAt: now,
      },
      {
        channel: studentChannel(input.userId),
        eventType: "guest.booked",
        entityType: "Guest",
        entityId: row.id,
        payload: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          guestCount: row.guestCount,
          isWalkIn: false,
        },
        createdAt: now,
      },
    ]);

    return { created: row, events: [...notifEvents, ...outbox] };
  });

  dispatchCommittedRealtimeEvents(events);
  return created;
}

export async function listStudentGuestBookings(userId: string, now: Date = new Date()) {
  const profile = await prisma.studentProfile.findUnique({ where: { userId } });
  if (!profile) throw new NotFoundError("Student profile not found.");

  const bookings = await prisma.guest.findMany({
    where: { hostStudentId: profile.id, isWalkIn: false },
    orderBy: [{ mealDate: "desc" }, { createdAt: "desc" }],
    take: 25,
  });

  return Promise.all(
    bookings.map(async (b) => {
      const tokens =
        b.qrSecret && b.qrCodes.length > 0
          ? await Promise.all(
              b.qrCodes.map(async (code) => {
                const rot = await generateRotatingQrToken(code, b.qrSecret!, now.getTime());
                return { code, token: rot.token, secondsRemaining: rot.secondsRemaining };
              })
            )
          : [];
      return {
        id: b.id,
        mealDate: b.mealDate,
        mealType: b.mealType,
        guestCount: b.guestCount,
        servedCount: b.servedCount,
        amountPaise: b.amountPaise,
        paymentMode: b.paymentMode,
        qrTokens: tokens,
        qrSecret: b.qrSecret,
        qrCodes: b.qrCodes,
      };
    })
  );
}

export async function recordWalkInGuest(input: {
  adminUserId: string;
  mealDate: string;
  mealType: MealType;
  guestCount: number;
  paymentMode: PaymentMode;
  hostMessId?: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  if (input.guestCount < 1 || input.guestCount > 20) {
    throw new BadRequestError("Walk-in guest count must be between 1 and 20.");
  }

  const schedule = await getMealScheduleForDate(input.mealDate, input.mealType);
  if (!canBypassCutoffForDemo() && now.getTime() > schedule.windowEndUtc.getTime()) {
    throw new BadRequestError("Walk-in guests can only be recorded until the meal window ends.");
  }

  let hostStudentId: string | null = null;
  let hostUserId: string | null = null;
  if (input.hostMessId?.trim()) {
    const host = await prisma.studentProfile.findUnique({
      where: { messId: input.hostMessId.trim().toUpperCase() },
      select: { id: true, userId: true },
    });
    if (!host) throw new NotFoundError("Host MESS ID not found.");
    hostStudentId = host.id;
    hostUserId = host.userId;
  }

  const amountPaise = input.guestCount * schedule.guestMealFeePaise;

  const { created, events } = await prisma.$transaction(async (tx) => {
    const row = await tx.guest.create({
      data: {
        hostStudentId,
        mealDate: input.mealDate,
        mealType: input.mealType,
        guestCount: input.guestCount,
        amountPaise,
        paymentMode: input.paymentMode,
        isWalkIn: true,
        qrCodes: [],
        servedCount: input.guestCount,
        recordedById: input.adminUserId,
        createdAt: now,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "GUEST_WALKIN_RECORDED",
        targetType: "Guest",
        targetId: row.id,
        afterJson: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          guestCount: row.guestCount,
          amountPaise: row.amountPaise,
          paymentMode: row.paymentMode,
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "guest.booked",
        entityType: "Guest",
        entityId: row.id,
        payload: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          guestCount: row.guestCount,
          isWalkIn: true,
        },
        createdAt: now,
      },
      ...(hostUserId
        ? [
            {
              channel: studentChannel(hostUserId),
              eventType: "guest.booked" as const,
              entityType: "Guest",
              entityId: row.id,
              payload: {
                mealDate: row.mealDate,
                mealType: row.mealType,
                guestCount: row.guestCount,
                isWalkIn: true,
              },
              createdAt: now,
            },
          ]
        : []),
    ]);

    return { created: row, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return created;
}
