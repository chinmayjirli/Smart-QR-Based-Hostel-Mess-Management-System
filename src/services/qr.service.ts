import {
  ApprovalStatus,
  CancellationStatus,
  MealType,
  Prisma,
  QrPassStatus,
  Role,
  ServeMethod,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  generateRotatingQrToken,
  parseRotatingQrToken,
  verifyRotatingQrToken,
} from "@/lib/qr/totp";
import { generateOpaqueToken } from "@/lib/security/crypto";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { formatIstDateTime, toIstDateString } from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import {
  canBypassCutoffForDemo,
  computePlanLifecycleState,
  getMealScheduleForDate,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";

export type ScanVerdict =
  | "VALID"
  | "ALREADY_SERVED"
  | "TOO_EARLY"
  | "OUTSIDE_WINDOW"
  | "CANCELLED"
  | "REVOKED"
  | "PLAN_EXPIRED"
  | "SUSPENDED"
  | "INVALID";

export interface ScanResult {
  verdict: ScanVerdict;
  message: string;
  isGuest?: boolean;
  student?: {
    profileId: string;
    name: string;
    messId: string | null;
    roomNumber: string;
    photoThumbUrl: string;
  };
  mealDate?: string;
  mealType?: MealType;
  servedAtIst?: string;
}

/**
 * Marks past-window ISSUED passes as NO_SHOW on read (never depends on cron).
 */
export async function markPastPassesNoShowOnRead(studentId?: string, now: Date = new Date()) {
  const todayIst = toIstDateString(now);
  const candidates = await prisma.qrPass.findMany({
    where: {
      ...(studentId ? { studentId } : {}),
      status: QrPassStatus.ISSUED,
      mealDate: { lte: todayIst },
    },
  });

  for (const pass of candidates) {
    if (pass.mealDate < todayIst) {
      await prisma.qrPass.updateMany({
        where: { id: pass.id, status: QrPassStatus.ISSUED },
        data: { status: QrPassStatus.NO_SHOW },
      });
    } else {
      const schedule = await getMealScheduleForDate(pass.mealDate, pass.mealType);
      if (now.getTime() > schedule.windowEndUtc.getTime()) {
        await prisma.qrPass.updateMany({
          where: { id: pass.id, status: QrPassStatus.ISSUED },
          data: { status: QrPassStatus.NO_SHOW },
        });
      }
    }
  }
}

export async function issueOrGetStudentQrPass(input: {
  userId: string;
  mealDate: string;
  mealType: MealType;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const profile = await prisma.studentProfile.findUnique({
    where: { userId: input.userId },
    include: {
      subscriptions: {
        where: { status: SubscriptionStatus.ACTIVE },
      },
    },
  });

  if (!profile) throw new NotFoundError("Student profile not found.");
  if (profile.approvalStatus === ApprovalStatus.SUSPENDED) {
    throw new ForbiddenError("Your account is suspended. QR pass cannot be issued.");
  }
  if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
    throw new ForbiddenError("Only approved students can receive QR passes.");
  }

  await markPastPassesNoShowOnRead(profile.id, now);

  const sub = selectEffectiveSubscription(profile.subscriptions, input.mealDate);
  const lifecycle = computePlanLifecycleState(sub, input.mealDate);
  if (!lifecycle.canViewAndEat) {
    throw new ForbiddenError("Your mess plan has expired for this date.");
  }

  const [schedule, menuItem, cancellation] = await Promise.all([
    getMealScheduleForDate(input.mealDate, input.mealType),
    prisma.menuItem.findUnique({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
    }),
    prisma.cancellation.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
    }),
  ]);

  if (menuItem?.isMealClosed) {
    throw new BadRequestError("This meal has been closed by the admin.");
  }
  if (cancellation?.status === CancellationStatus.CANCELLED) {
    throw new BadRequestError("Meal is cancelled; no QR pass is issued for cancelled meals.");
  }

  if (!canBypassCutoffForDemo() && now.getTime() < schedule.cutoffUtc.getTime()) {
    throw new BadRequestError(
      `QR pass will be generated after the meal cut-off (${formatIstDateTime(schedule.cutoffUtc)}).`,
      "BEFORE_CUTOFF"
    );
  }

  if (now.getTime() > schedule.windowEndUtc.getTime()) {
    throw new BadRequestError("This meal serving window has already ended.");
  }

  let pass = await prisma.qrPass.findUnique({
    where: {
      studentId_mealDate_mealType: {
        studentId: profile.id,
        mealDate: input.mealDate,
        mealType: input.mealType,
      },
    },
  });

  if (!pass) {
    try {
      pass = await prisma.qrPass.create({
        data: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          code: generateOpaqueToken(12),
          secret: generateOpaqueToken(24),
          status: QrPassStatus.ISSUED,
          issuedAt: now,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        pass = await prisma.qrPass.findUnique({
          where: {
            studentId_mealDate_mealType: {
              studentId: profile.id,
              mealDate: input.mealDate,
              mealType: input.mealType,
            },
          },
        });
      } else {
        throw err;
      }
    }
  }

  if (!pass) {
    throw new Error("Failed to issue or retrieve QR pass.");
  }

  const rotating = await generateRotatingQrToken(pass.code, pass.secret, now.getTime());

  return {
    pass: {
      id: pass.id,
      code: pass.code,
      secret: pass.secret,
      status: pass.status,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
      servedAt: pass.servedAt,
    },
    rotatingToken: rotating.token,
    secondsRemaining: rotating.secondsRemaining,
    serverTimeMs: now.getTime(),
    windowStartUtc: schedule.windowStartUtc.toISOString(),
    windowEndUtc: schedule.windowEndUtc.toISOString(),
  };
}

export async function scanQrPass(input: {
  adminUserId: string;
  token: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}): Promise<ScanResult> {
  const now = resolveNow(input.clock, input.now);
  const parsed = parseRotatingQrToken(input.token);
  if (!parsed) {
    return { verdict: "INVALID", message: "Invalid QR code format." };
  }

  // Check student QR pass first
  const pass = await prisma.qrPass.findUnique({
    where: { code: parsed.passCode },
    include: {
      student: {
        include: {
          user: { select: { name: true } },
          subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
        },
      },
    },
  });

  if (!pass) {
    // Check pre-booked guest QR passes
    const guest = await prisma.guest.findFirst({
      where: {
        isWalkIn: false,
        qrCodes: { has: parsed.passCode },
      },
      include: {
        hostStudent: { include: { user: { select: { name: true } } } },
      },
    });
    if (guest && guest.qrSecret) {
      return scanGuestPass(
        guest,
        parsed.passCode,
        input.token,
        input.adminUserId,
        input.ipAddress,
        now
      );
    }
    return { verdict: "INVALID", message: "QR pass not recognized." };
  }

  const photoThumbUrl = await createSignedPhotoUrl(pass.student.photoThumbPath, 300);
  const studentInfo = {
    profileId: pass.student.id,
    name: pass.student.user.name,
    messId: pass.student.messId,
    roomNumber: pass.student.roomNumber,
    photoThumbUrl,
  };

  if (pass.student.approvalStatus === ApprovalStatus.SUSPENDED) {
    return {
      verdict: "SUSPENDED",
      message: "Student account is suspended.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  const sub = selectEffectiveSubscription(pass.student.subscriptions, pass.mealDate);
  const lifecycle = computePlanLifecycleState(sub, pass.mealDate);
  if (pass.student.approvalStatus !== ApprovalStatus.APPROVED || !lifecycle.canViewAndEat) {
    return {
      verdict: "PLAN_EXPIRED",
      message: "Student mess plan is expired.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  const [cancellation, menuItem, schedule] = await Promise.all([
    prisma.cancellation.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
      },
    }),
    prisma.menuItem.findUnique({
      where: { mealDate_mealType: { mealDate: pass.mealDate, mealType: pass.mealType } },
    }),
    getMealScheduleForDate(pass.mealDate, pass.mealType),
  ]);

  if (cancellation?.status === CancellationStatus.CANCELLED || menuItem?.isMealClosed) {
    return {
      verdict: "CANCELLED",
      message: "Cancelled — do not serve.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  if (pass.status === QrPassStatus.REVOKED) {
    return {
      verdict: "REVOKED",
      message: "This QR pass was revoked.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  if (pass.status === QrPassStatus.SERVED && pass.servedAt) {
    return {
      verdict: "ALREADY_SERVED",
      message: `Already served at ${formatIstDateTime(pass.servedAt)}.`,
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
      servedAtIst: formatIstDateTime(pass.servedAt),
    };
  }

  const rotationCheck = await verifyRotatingQrToken(
    input.token,
    pass.code,
    pass.secret,
    now.getTime()
  );
  if (!rotationCheck.valid) {
    return {
      verdict: "INVALID",
      message:
        rotationCheck.reason === "EXPIRED_ROTATION"
          ? "Expired QR code (possible screenshot). Ask student to show live rotating QR."
          : "Invalid QR signature.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  if (now.getTime() < schedule.windowStartUtc.getTime()) {
    return {
      verdict: "TOO_EARLY",
      message: `Too early. Meal starts at ${formatIstDateTime(schedule.windowStartUtc)}.`,
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  if (now.getTime() > schedule.windowEndUtc.getTime()) {
    return {
      verdict: "OUTSIDE_WINDOW",
      message: `Outside meal window (ended at ${formatIstDateTime(schedule.windowEndUtc)}).`,
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
    };
  }

  // Atomic one-time serve update
  const updated = await prisma.qrPass.updateMany({
    where: {
      id: pass.id,
      status: QrPassStatus.ISSUED,
    },
    data: {
      status: QrPassStatus.SERVED,
      serveMethod: ServeMethod.SCAN,
      servedAt: now,
      servedById: input.adminUserId,
    },
  });

  if (updated.count === 0) {
    const latest = await prisma.qrPass.findUnique({ where: { id: pass.id } });
    return {
      verdict: "ALREADY_SERVED",
      message: latest?.servedAt
        ? `Already served at ${formatIstDateTime(latest.servedAt)}.`
        : "Already served.",
      student: studentInfo,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
      servedAtIst: latest?.servedAt ? formatIstDateTime(latest.servedAt) : undefined,
    };
  }

  return {
    verdict: "VALID",
    message: "Valid pass — meal served!",
    student: studentInfo,
    mealDate: pass.mealDate,
    mealType: pass.mealType,
    servedAtIst: formatIstDateTime(now),
  };
}

async function scanGuestPass(
  guest: {
    id: string;
    mealDate: string;
    mealType: MealType;
    guestCount: number;
    qrCodes: string[];
    qrSecret: string | null;
    servedCount: number;
    hostStudent: {
      id: string;
      messId: string | null;
      roomNumber: string;
      photoThumbPath: string;
      user: { name: string };
    } | null;
  },
  passCode: string,
  token: string,
  adminUserId: string,
  ipAddress: string,
  now: Date
): Promise<ScanResult> {
  const rotationCheck = await verifyRotatingQrToken(
    token,
    passCode,
    guest.qrSecret!,
    now.getTime()
  );
  if (!rotationCheck.valid) {
    return {
      verdict: "INVALID",
      isGuest: true,
      message: "Expired or invalid guest QR code.",
    };
  }

  const schedule = await getMealScheduleForDate(guest.mealDate, guest.mealType);
  if (now.getTime() < schedule.windowStartUtc.getTime()) {
    return { verdict: "TOO_EARLY", isGuest: true, message: "Too early for guest meal window." };
  }
  if (now.getTime() > schedule.windowEndUtc.getTime()) {
    return { verdict: "OUTSIDE_WINDOW", isGuest: true, message: "Guest meal window ended." };
  }

  // Mark individual guest QR code consumed by moving it out or checking servedCount atomically
  // Store served guest codes in audit / update servedCount atomically when < guestCount
  const result = await prisma.$transaction(async (tx) => {
    const fresh = await tx.guest.findUnique({ where: { id: guest.id } });
    if (!fresh) return { ok: false as const, reason: "NOT_FOUND" };
    if (!fresh.qrCodes.includes(passCode)) {
      return { ok: false as const, reason: "ALREADY_SERVED" };
    }
    const remainingCodes = fresh.qrCodes.filter((c) => c !== passCode);
    await tx.guest.update({
      where: { id: fresh.id },
      data: {
        qrCodes: remainingCodes,
        servedCount: { increment: 1 },
      },
    });
    await auditLogRepository.insert(
      {
        actorId: adminUserId,
        actorRole: Role.ADMIN,
        action: "GUEST_QR_SERVED",
        targetType: "Guest",
        targetId: fresh.id,
        afterJson: { passCode, mealDate: fresh.mealDate, mealType: fresh.mealType },
        ipAddress,
      },
      tx
    );
    return { ok: true as const };
  });

  if (!result.ok) {
    return {
      verdict: "ALREADY_SERVED",
      isGuest: true,
      message: "Guest QR pass already served.",
    };
  }

  return {
    verdict: "VALID",
    isGuest: true,
    message: `Valid guest pass (${guest.hostStudent?.user.name ?? "Host"}) — served!`,
    mealDate: guest.mealDate,
    mealType: guest.mealType,
    servedAtIst: formatIstDateTime(now),
  };
}

export async function manualLookupAndServeByMessId(input: {
  adminUserId: string;
  messId: string;
  mealDate: string;
  mealType: MealType;
  action: "LOOKUP" | "MANUAL_SERVE" | "LATE_OVERRIDE";
  reason?: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}): Promise<ScanResult> {
  const now = resolveNow(input.clock, input.now);
  const normalizedMessId = input.messId.trim().toUpperCase();

  const profile = await prisma.studentProfile.findUnique({
    where: { messId: normalizedMessId },
    include: {
      user: { select: { name: true } },
      subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
    },
  });

  if (!profile) {
    return { verdict: "INVALID", message: `No student found with MESS ID ${normalizedMessId}.` };
  }

  const photoThumbUrl = await createSignedPhotoUrl(profile.photoThumbPath, 300);
  const studentInfo = {
    profileId: profile.id,
    name: profile.user.name,
    messId: profile.messId,
    roomNumber: profile.roomNumber,
    photoThumbUrl,
  };

  if (input.action === "LOOKUP") {
    await auditLogRepository.insert({
      actorId: input.adminUserId,
      actorRole: Role.ADMIN,
      action: "MANUAL_MESS_ID_LOOKUP",
      targetType: "StudentProfile",
      targetId: profile.id,
      afterJson: { messId: normalizedMessId, mealDate: input.mealDate, mealType: input.mealType },
      ipAddress: input.ipAddress,
    });
  }

  if (profile.approvalStatus === ApprovalStatus.SUSPENDED) {
    return { verdict: "SUSPENDED", message: "Student is suspended.", student: studentInfo };
  }
  const sub = selectEffectiveSubscription(profile.subscriptions, input.mealDate);
  if (
    profile.approvalStatus !== ApprovalStatus.APPROVED ||
    !computePlanLifecycleState(sub, input.mealDate).canViewAndEat
  ) {
    return { verdict: "PLAN_EXPIRED", message: "Student plan expired.", student: studentInfo };
  }

  const [cancellation, menuItem, schedule, existingPass] = await Promise.all([
    prisma.cancellation.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
    }),
    prisma.menuItem.findUnique({
      where: { mealDate_mealType: { mealDate: input.mealDate, mealType: input.mealType } },
    }),
    getMealScheduleForDate(input.mealDate, input.mealType),
    prisma.qrPass.findUnique({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
    }),
  ]);

  if (cancellation?.status === CancellationStatus.CANCELLED || menuItem?.isMealClosed) {
    return { verdict: "CANCELLED", message: "Cancelled — do not serve.", student: studentInfo };
  }

  if (existingPass?.status === QrPassStatus.REVOKED) {
    return { verdict: "REVOKED", message: "This QR pass was revoked.", student: studentInfo };
  }

  if (existingPass?.status === QrPassStatus.SERVED && existingPass.servedAt) {
    return {
      verdict: "ALREADY_SERVED",
      message: `Already served at ${formatIstDateTime(existingPass.servedAt)}.`,
      student: studentInfo,
      servedAtIst: formatIstDateTime(existingPass.servedAt),
    };
  }

  if (input.action === "LOOKUP") {
    return {
      verdict: "VALID",
      message: "Eligible to be served (manual lookup).",
      student: studentInfo,
      mealDate: input.mealDate,
      mealType: input.mealType,
    };
  }

  if (!input.reason || input.reason.trim().length < 3) {
    throw new BadRequestError("A reason is mandatory for manual serve or late-arrival override.");
  }

  if (input.action === "MANUAL_SERVE") {
    if (now.getTime() < schedule.windowStartUtc.getTime()) {
      return {
        verdict: "TOO_EARLY",
        message: "Meal window has not started.",
        student: studentInfo,
      };
    }
    if (now.getTime() > schedule.windowEndUtc.getTime()) {
      return {
        verdict: "OUTSIDE_WINDOW",
        message: "Meal window ended. Use Late-Arrival Override if permitted.",
        student: studentInfo,
      };
    }
  }

  const served = await prisma.$transaction(async (tx) => {
    const pass =
      existingPass ??
      (await tx.qrPass.create({
        data: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
          code: generateOpaqueToken(12),
          secret: generateOpaqueToken(24),
          status: QrPassStatus.ISSUED,
          issuedAt: now,
        },
      }));

    const upd = await tx.qrPass.updateMany({
      where: { id: pass.id, status: { in: [QrPassStatus.ISSUED, QrPassStatus.NO_SHOW] } },
      data: {
        status: QrPassStatus.SERVED,
        serveMethod: ServeMethod.MANUAL,
        servedAt: now,
        servedById: input.adminUserId,
        manualReason: input.reason!.trim(),
      },
    });

    if (upd.count === 0) {
      throw new ConflictError("Student was already served for this meal.");
    }

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: input.action === "LATE_OVERRIDE" ? "SCANNER_LATE_OVERRIDE" : "SCANNER_MANUAL_SERVE",
        targetType: "QrPass",
        targetId: pass.id,
        afterJson: {
          messId: normalizedMessId,
          mealDate: input.mealDate,
          mealType: input.mealType,
          reason: input.reason!.trim(),
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    return pass;
  });

  return {
    verdict: "VALID",
    message:
      input.action === "LATE_OVERRIDE"
        ? "Served via late-arrival override."
        : "Marked served manually.",
    student: studentInfo,
    mealDate: served.mealDate,
    mealType: served.mealType,
    servedAtIst: formatIstDateTime(now),
  };
}
