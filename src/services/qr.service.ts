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
import { isDemoMode } from "@/lib/env";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import {
  QR_STEP_MS,
  generateRotatingQrToken,
  parseRotatingQrToken,
  verifyRotatingQrToken,
} from "@/lib/qr/totp";
import { generateOpaqueToken, sha256Hex } from "@/lib/security/crypto";
import { adminChannel, type RealtimeEnvelope, studentChannel } from "@/lib/realtime/types";
import { createSignedPhotoUrl } from "@/lib/storage/photo";
import { type Clock, resolveNow } from "@/lib/time/clock";
import {
  addIstDays,
  formatIstDateTime,
  formatIstMinutes,
  getMealCutoffUtc,
  getMealWindowUtc,
  istDateTimeToUtcDate,
  toIstDateString,
} from "@/lib/time/ist";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { dispatchCommittedRealtimeEvents, recordRealtimeEventsInTx } from "@/services/realtime.service";
import {
  type PlanLifecycleState,
  computePlanLifecycleState,
  getMealScheduleForDate,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";

export type ScanVerdict =
  | "VALID"
  | "ALREADY_SERVED"
  | "EXPIRED_CODE"
  | "TOO_EARLY"
  | "OUTSIDE_WINDOW"
  | "CANCELLED"
  | "REVOKED"
  | "PLAN_EXPIRED"
  | "SUSPENDED"
  | "INVALID";

export type DemoMealOverride = "REAL_TIME" | MealType;

export interface ScanResult {
  verdict: ScanVerdict;
  message: string;
  isGuest?: boolean;
  serveMethod?: ServeMethod;
  gateName?: string;
  servedByName?: string;
  planState?: PlanLifecycleState;
  demoMealOverrideUsed?: MealType;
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

export interface RecentGateScanRow {
  id: string;
  verdictCode: string;
  studentName: string | null;
  messId: string | null;
  mealDate: string | null;
  mealType: MealType | null;
  serveMethod: ServeMethod | null;
  gateName: string;
  scannedAtIst: string;
  createdAtIso: string;
}

export interface ScannerSummaryResult {
  gateName: string;
  autoRotateSec: number;
  isDemoMode: boolean;
  todayIst: string;
  verifiedCount: number;
  rejectedCount: number;
  passRate: number | null;
  recentScans: RecentGateScanRow[];
  successfulScans: RecentGateScanRow[];
}

function getEffectiveScheduleFromSetting(
  setting: {
    breakfastStartMin: number;
    breakfastEndMin: number;
    lunchStartMin: number;
    lunchEndMin: number;
    dinnerStartMin: number;
    dinnerEndMin: number;
    cutoffMinutesBefore?: number | null;
    gateName?: string | null;
  } | null,
  mealDate: string,
  mealType: MealType
) {
  const s = setting ?? {
    breakfastStartMin: 450,
    breakfastEndMin: 630,
    lunchStartMin: 750,
    lunchEndMin: 900,
    dinnerStartMin: 1200,
    dinnerEndMin: 1290,
    cutoffMinutesBefore: 240,
    gateName: "Dining Gate A",
  };
  let startMin = s.breakfastStartMin;
  let endMin = s.breakfastEndMin;
  if (mealType === MealType.LUNCH) {
    startMin = s.lunchStartMin;
    endMin = s.lunchEndMin;
  } else if (mealType === MealType.DINNER) {
    startMin = s.dinnerStartMin;
    endMin = s.dinnerEndMin;
  }
  const window = getMealWindowUtc(mealDate, startMin, endMin);
  const cutoffUtc = getMealCutoffUtc(mealDate, startMin, s.cutoffMinutesBefore ?? 240);
  return {
    windowStartUtc: window.start,
    windowEndUtc: window.end,
    cutoffUtc,
    gateName: s.gateName || "Dining Gate A",
  };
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

export type MealQrAvailabilityStatus =
  | "BEFORE_CUTOFF"
  | "READY"
  | "SERVED"
  | "CANCELLED"
  | "MEAL_CLOSED"
  | "WINDOW_ENDED"
  | "INELIGIBLE";

export interface MealQrAvailabilityItem {
  mealDate: string;
  mealType: MealType;
  label: string;
  timingIst: string;
  cutoffUtc: string;
  cutoffIstLabel: string;
  windowStartUtc: string;
  windowEndUtc: string;
  availabilityStatus: MealQrAvailabilityStatus;
  passStatus: QrPassStatus | null;
  servedAt: string | null;
  statusMessage: string;
  canOpenQr: boolean;
}

export interface StudentDailyQrAvailabilityResult {
  mealDate: string;
  serverTimeMs: number;
  todayIst: string;
  eligible: boolean;
  ineligibleReason: string | null;
  recommendedMealType: MealType | null;
  meals: MealQrAvailabilityItem[];
}

const ORDERED_MEALS: MealType[] = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];

function formatMealTitle(mealType: MealType): string {
  return mealType.charAt(0) + mealType.slice(1).toLowerCase();
}

export async function getStudentDailyQrAvailability(input: {
  userId: string;
  mealDate?: string;
  now?: Date;
  clock?: Clock;
}): Promise<StudentDailyQrAvailabilityResult> {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);
  const mealDate = input.mealDate ?? todayIst;

  const profile = await prisma.studentProfile.findUnique({
    where: { userId: input.userId },
    include: {
      subscriptions: {
        where: { status: SubscriptionStatus.ACTIVE },
      },
    },
  });

  if (!profile) {
    throw new NotFoundError("Student profile not found.");
  }

  await markPastPassesNoShowOnRead(profile.id, now);

  let eligible = true;
  let ineligibleReason: string | null = null;
  if (profile.approvalStatus === ApprovalStatus.SUSPENDED) {
    eligible = false;
    ineligibleReason = "Account is suspended. QR pass unavailable.";
  } else if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
    eligible = false;
    ineligibleReason = "Only approved students can receive QR passes.";
  } else {
    const sub = selectEffectiveSubscription(profile.subscriptions, mealDate);
    const lifecycle = computePlanLifecycleState(sub, mealDate);
    if (!lifecycle.canViewAndEat) {
      eligible = false;
      ineligibleReason = "Your mess plan has expired for this date.";
    }
  }

  const [menuItems, cancellations, existingPasses, schedules] = await Promise.all([
    prisma.menuItem.findMany({ where: { mealDate } }),
    prisma.cancellation.findMany({ where: { studentId: profile.id, mealDate } }),
    prisma.qrPass.findMany({ where: { studentId: profile.id, mealDate } }),
    Promise.all(ORDERED_MEALS.map((m) => getMealScheduleForDate(mealDate, m))),
  ]);

  const menuMap = new Map(menuItems.map((m) => [m.mealType, m]));
  const cancelMap = new Map(cancellations.map((c) => [c.mealType, c]));
  const passMap = new Map(existingPasses.map((p) => [p.mealType, p]));

  const meals: MealQrAvailabilityItem[] = ORDERED_MEALS.map((mealType, idx) => {
    const schedule = schedules[idx]!;
    const menuItem = menuMap.get(mealType);
    const cancellation = cancelMap.get(mealType);
    const existingPass = passMap.get(mealType);
    const label = formatMealTitle(mealType);
    const timingIst = `${formatIstMinutes(schedule.startMinutes)} – ${formatIstMinutes(schedule.endMinutes)} IST`;
    const cutoffIstLabel = formatIstDateTime(schedule.cutoffUtc);
    const cutoffPassed = now.getTime() >= schedule.cutoffUtc.getTime();
    const windowEnded = now.getTime() > schedule.windowEndUtc.getTime();

    let availabilityStatus: MealQrAvailabilityStatus;
    let statusMessage: string;
    let canOpenQr = false;

    if (!eligible) {
      availabilityStatus = "INELIGIBLE";
      statusMessage = ineligibleReason ?? "Student account is not eligible for QR pass.";
    } else if (menuItem?.isMealClosed) {
      availabilityStatus = "MEAL_CLOSED";
      statusMessage = "This meal has been closed by the admin.";
    } else if (cancellation?.status === CancellationStatus.CANCELLED) {
      availabilityStatus = "CANCELLED";
      statusMessage = "Meal cancelled — no QR pass issued.";
    } else if (existingPass?.status === QrPassStatus.SERVED) {
      availabilityStatus = "SERVED";
      statusMessage = existingPass.servedAt
        ? `Served at ${formatIstDateTime(existingPass.servedAt)}.`
        : "Meal already served.";
      canOpenQr = true;
    } else if (!cutoffPassed) {
      availabilityStatus = "BEFORE_CUTOFF";
      statusMessage = "Your QR pass will be available after the booking cutoff.";
    } else if (windowEnded) {
      availabilityStatus = "WINDOW_ENDED";
      statusMessage = "This meal serving window has already ended.";
    } else if (existingPass?.status === QrPassStatus.REVOKED) {
      availabilityStatus = "INELIGIBLE";
      statusMessage = "This QR pass was revoked.";
    } else {
      availabilityStatus = "READY";
      statusMessage = `Your ${label} QR Pass is Ready.`;
      canOpenQr = true;
    }

    return {
      mealDate,
      mealType,
      label,
      timingIst,
      cutoffUtc: schedule.cutoffUtc.toISOString(),
      cutoffIstLabel,
      windowStartUtc: schedule.windowStartUtc.toISOString(),
      windowEndUtc: schedule.windowEndUtc.toISOString(),
      availabilityStatus,
      passStatus: existingPass?.status ?? null,
      servedAt: existingPass?.servedAt ? existingPass.servedAt.toISOString() : null,
      statusMessage,
      canOpenQr,
    };
  });

  const activeWindowReady = meals.find((m) => {
    if (m.availabilityStatus !== "READY") return false;
    const startMs = new Date(m.windowStartUtc).getTime();
    const endMs = new Date(m.windowEndUtc).getTime();
    return now.getTime() >= startMs && now.getTime() <= endMs;
  });
  const firstReady = meals.find((m) => m.availabilityStatus === "READY");
  const activeServed = meals.find((m) => {
    if (m.availabilityStatus !== "SERVED") return false;
    const startMs = new Date(m.windowStartUtc).getTime();
    const endMs = new Date(m.windowEndUtc).getTime();
    return now.getTime() >= startMs && now.getTime() <= endMs;
  });
  const nextBeforeCutoff = meals.find((m) => m.availabilityStatus === "BEFORE_CUTOFF");

  const recommendedMealType =
    activeWindowReady?.mealType ??
    firstReady?.mealType ??
    activeServed?.mealType ??
    nextBeforeCutoff?.mealType ??
    meals[meals.length - 1]?.mealType ??
    null;

  return {
    mealDate,
    serverTimeMs: now.getTime(),
    todayIst,
    eligible,
    ineligibleReason,
    recommendedMealType,
    meals,
  };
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

  if (now.getTime() < schedule.cutoffUtc.getTime()) {
    throw new BadRequestError(
      `QR Not Available Yet: ${formatMealTitle(input.mealType)} QR pass will be available after the booking cut-off (${formatIstDateTime(schedule.cutoffUtc)}).`,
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

  if (pass.status === QrPassStatus.REVOKED) {
    throw new ForbiddenError("This QR pass has been revoked.");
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
  demoMealOverride?: DemoMealOverride;
  now?: Date;
  clock?: Clock;
}): Promise<ScanResult> {
  const now = resolveNow(input.clock, input.now);
  const normalizedToken = input.token.trim();
  const tokenHash = sha256Hex(normalizedToken);
  const todayIst = toIstDateString(now);

  const activeDemoMealOverride: MealType | undefined =
    isDemoMode() && input.demoMealOverride && input.demoMealOverride !== "REAL_TIME"
      ? input.demoMealOverride
      : undefined;

  type TxOutcome = {
    result: Omit<ScanResult, "student"> & {
      studentBase?: {
        profileId: string;
        name: string;
        messId: string | null;
        roomNumber: string;
        photoThumbPath: string;
      };
    };
    events: RealtimeEnvelope[];
  };

  const txOutcome: TxOutcome = await prisma.$transaction(async (tx) => {
    const outboxEvents: RealtimeEnvelope[] = [];
    const activeSetting = await tx.mealSetting.findFirst({
      where: { effectiveFrom: { lte: todayIst } },
      orderBy: { effectiveFrom: "desc" },
    });
    const defaultGateName = activeSetting?.gateName ?? "Dining Gate A";

    const logEvent = async (params: {
      verdictCode: ScanVerdict;
      passId?: string | null;
      studentId?: string | null;
      studentUserId?: string | null;
      isGuest?: boolean;
      mealDate?: string | null;
      mealType?: MealType | null;
      serveMethod?: ServeMethod | null;
      gateName?: string;
    }) => {
      const resolvedGate = params.gateName ?? defaultGateName;
      const ev = await tx.scanEvent.create({
        data: {
          adminId: input.adminUserId,
          gateName: resolvedGate,
          verdictCode: params.verdictCode,
          passId: params.passId ?? null,
          studentId: params.studentId ?? null,
          mealDate: params.mealDate ?? null,
          mealType: params.mealType ?? null,
          serveMethod: params.serveMethod ?? null,
          tokenHash,
          createdAt: now,
        },
      });

      const recorded = await recordRealtimeEventsInTx(tx, [
        {
          channel: adminChannel(),
          eventType: "qr.scan_recorded",
          entityType: "ScanEvent",
          entityId: ev.id,
          payload: {
            verdict: params.verdictCode,
            mealDate: params.mealDate ?? null,
            mealType: params.mealType ?? null,
            gateName: resolvedGate,
            isGuest: Boolean(params.isGuest),
          },
          createdAt: now,
        },
        ...(params.verdictCode === "VALID"
          ? [
              ...(params.studentUserId
                ? [
                    {
                      channel: studentChannel(params.studentUserId),
                      eventType: params.isGuest ? ("guest.served" as const) : ("qr.served" as const),
                      entityType: params.isGuest ? "Guest" : "QrPass",
                      entityId: params.passId ?? ev.id,
                      payload: {
                        mealDate: params.mealDate ?? null,
                        mealType: params.mealType ?? null,
                        serveMethod: params.serveMethod ?? ServeMethod.SCAN,
                        gateName: resolvedGate,
                      },
                      createdAt: now,
                    },
                  ]
                : []),
              {
                channel: adminChannel(),
                eventType: params.isGuest ? ("guest.served" as const) : ("qr.served" as const),
                entityType: params.isGuest ? "Guest" : "QrPass",
                entityId: params.passId ?? ev.id,
                payload: {
                  mealDate: params.mealDate ?? null,
                  mealType: params.mealType ?? null,
                  serveMethod: params.serveMethod ?? ServeMethod.SCAN,
                  gateName: resolvedGate,
                },
                createdAt: now,
              },
            ]
          : []),
      ]);
      outboxEvents.push(...recorded);
    };

    const parsed = parseRotatingQrToken(normalizedToken);
    if (!parsed) {
      await logEvent({ verdictCode: "INVALID" });
      return {
        result: {
          verdict: "INVALID",
          gateName: defaultGateName,
          message: "Invalid QR code format.",
        },
        events: outboxEvents,
      };
    }

    const pass = await tx.qrPass.findUnique({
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
      const guest = await tx.guest.findFirst({
        where: {
          isWalkIn: false,
          qrCodes: { has: parsed.passCode },
        },
        include: {
          hostStudent: { include: { user: { select: { name: true } } } },
        },
      });

      if (guest && guest.qrSecret) {
        const guestResult = await scanGuestPassInTx(
          tx,
          guest,
          parsed.passCode,
          normalizedToken,
          input.adminUserId,
          input.ipAddress,
          defaultGateName,
          activeSetting,
          activeDemoMealOverride,
          todayIst,
          now
        );
        await logEvent({
          verdictCode: guestResult.verdict,
          studentId: guest.hostStudent?.id ?? null,
          studentUserId: guest.hostStudent?.userId ?? null,
          isGuest: true,
          mealDate: guest.mealDate,
          mealType: guest.mealType,
          serveMethod: guestResult.verdict === "VALID" ? ServeMethod.SCAN : null,
          gateName: guestResult.gateName ?? defaultGateName,
        });
        return { result: guestResult, events: outboxEvents };
      }

      // Do not leak whether token almost matched
      await logEvent({ verdictCode: "INVALID" });
      return {
        result: {
          verdict: "INVALID",
          gateName: defaultGateName,
          message: "Invalid QR code.",
        },
        events: outboxEvents,
      };
    }

    const passSetting =
      (await tx.mealSetting.findFirst({
        where: { effectiveFrom: { lte: pass.mealDate } },
        orderBy: { effectiveFrom: "desc" },
      })) ?? activeSetting;
    const schedule = getEffectiveScheduleFromSetting(passSetting, pass.mealDate, pass.mealType);
    const gateName = schedule.gateName;

    // Verify cryptographic signature first (constant-time) before checking rotation window
    const rotationCheck = await verifyRotatingQrToken(
      normalizedToken,
      pass.code,
      pass.secret,
      now.getTime()
    );
    if (!rotationCheck.valid) {
      if (rotationCheck.reason === "EXPIRED_ROTATION") {
        const subForExpired = selectEffectiveSubscription(
          pass.student.subscriptions,
          pass.mealDate
        );
        const lifecycleForExpired = computePlanLifecycleState(subForExpired, pass.mealDate);
        await logEvent({
          verdictCode: "EXPIRED_CODE",
          passId: pass.id,
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          gateName,
        });
        return {
          result: {
            verdict: "EXPIRED_CODE",
            gateName,
            planState: lifecycleForExpired.state,
            message:
              "Expired QR code (possible screenshot). Ask student to show the live rotating QR.",
            studentBase: {
              profileId: pass.student.id,
              name: pass.student.user.name,
              messId: pass.student.messId,
              roomNumber: pass.student.roomNumber,
              photoThumbPath: pass.student.photoThumbPath,
            },
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
          events: outboxEvents,
        };
      }

      // BAD_MAC or BAD_FORMAT: return opaque INVALID with zero student/pass leakage
      await logEvent({ verdictCode: "INVALID", gateName });
      return {
        result: {
          verdict: "INVALID",
          gateName,
          message: "Invalid QR code.",
        },
        events: outboxEvents,
      };
    }

    const sub = selectEffectiveSubscription(pass.student.subscriptions, pass.mealDate);
    const lifecycle = computePlanLifecycleState(sub, pass.mealDate);
    const studentBase = {
      profileId: pass.student.id,
      name: pass.student.user.name,
      messId: pass.student.messId,
      roomNumber: pass.student.roomNumber,
      photoThumbPath: pass.student.photoThumbPath,
    };

    if (pass.student.approvalStatus === ApprovalStatus.SUSPENDED) {
      await logEvent({
        verdictCode: "SUSPENDED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "SUSPENDED",
          gateName,
          planState: lifecycle.state,
          message: "Student account is suspended.",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    if (pass.student.approvalStatus !== ApprovalStatus.APPROVED || !lifecycle.canViewAndEat) {
      const notApproved = pass.student.approvalStatus !== ApprovalStatus.APPROVED;
      await logEvent({
        verdictCode: "PLAN_EXPIRED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "PLAN_EXPIRED",
          gateName,
          planState: lifecycle.state,
          message: notApproved
            ? "Student account is not eligible for mess service."
            : "Student mess plan is expired.",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    const [cancellation, menuItem] = await Promise.all([
      tx.cancellation.findUnique({
        where: {
          studentId_mealDate_mealType: {
            studentId: pass.studentId,
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
        },
      }),
      tx.menuItem.findUnique({
        where: { mealDate_mealType: { mealDate: pass.mealDate, mealType: pass.mealType } },
      }),
    ]);

    if (cancellation?.status === CancellationStatus.CANCELLED || menuItem?.isMealClosed) {
      await logEvent({
        verdictCode: "CANCELLED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "CANCELLED",
          gateName,
          planState: lifecycle.state,
          message: "Cancelled — do not serve.",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    if (pass.status === QrPassStatus.REVOKED) {
      await logEvent({
        verdictCode: "REVOKED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "REVOKED",
          gateName,
          planState: lifecycle.state,
          message: "This QR pass was revoked.",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    if (pass.status === QrPassStatus.SERVED && pass.servedAt) {
      const servedByAdmin = pass.servedById
        ? await tx.user.findUnique({
            where: { id: pass.servedById },
            select: { name: true },
          })
        : null;
      const servedAtIst = formatIstDateTime(pass.servedAt);
      const how = pass.serveMethod === ServeMethod.MANUAL ? "manually" : "via QR scan";
      await logEvent({
        verdictCode: "ALREADY_SERVED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        serveMethod: pass.serveMethod ?? undefined,
        gateName,
      });
      return {
        result: {
          verdict: "ALREADY_SERVED",
          gateName,
          planState: lifecycle.state,
          serveMethod: pass.serveMethod ?? undefined,
          servedByName: servedByAdmin?.name ?? undefined,
          message: `Already served ${how} at ${servedAtIst}.`,
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          servedAtIst,
        },
        events: outboxEvents,
      };
    }

    if (pass.status === QrPassStatus.NO_SHOW) {
      await logEvent({
        verdictCode: "OUTSIDE_WINDOW",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "OUTSIDE_WINDOW",
          gateName,
          planState: lifecycle.state,
          message: "Meal serving window ended (pass expired as no-show).",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    if (now.getTime() < schedule.cutoffUtc.getTime()) {
      await logEvent({
        verdictCode: "TOO_EARLY",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        gateName,
      });
      return {
        result: {
          verdict: "TOO_EARLY",
          gateName,
          planState: lifecycle.state,
          message: `Too early. ${pass.mealType} QR is not valid before booking cut-off (${formatIstDateTime(schedule.cutoffUtc)}).`,
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
        },
        events: outboxEvents,
      };
    }

    if (activeDemoMealOverride) {
      if (pass.mealDate !== todayIst) {
        const verdict = pass.mealDate > todayIst ? "TOO_EARLY" : "OUTSIDE_WINDOW";
        await logEvent({
          verdictCode: verdict,
          passId: pass.id,
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          gateName,
        });
        return {
          result: {
            verdict,
            gateName,
            planState: lifecycle.state,
            demoMealOverrideUsed: activeDemoMealOverride,
            message: `This pass is for ${pass.mealDate} (${pass.mealType}), not today (${todayIst}).`,
            studentBase,
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
          events: outboxEvents,
        };
      }
      if (pass.mealType !== activeDemoMealOverride) {
        await logEvent({
          verdictCode: "OUTSIDE_WINDOW",
          passId: pass.id,
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          gateName,
        });
        return {
          result: {
            verdict: "OUTSIDE_WINDOW",
            gateName,
            planState: lifecycle.state,
            demoMealOverrideUsed: activeDemoMealOverride,
            message: `Demo meal time is set to ${activeDemoMealOverride}; this pass is for ${pass.mealType}.`,
            studentBase,
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
          events: outboxEvents,
        };
      }
    } else {
      if (pass.mealDate < todayIst || now.getTime() > schedule.windowEndUtc.getTime()) {
        const isWrongDate = pass.mealDate !== todayIst;
        await logEvent({
          verdictCode: "OUTSIDE_WINDOW",
          passId: pass.id,
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          gateName,
        });
        return {
          result: {
            verdict: "OUTSIDE_WINDOW",
            gateName,
            planState: lifecycle.state,
            message: isWrongDate
              ? `Pass is for ${pass.mealDate} (${pass.mealType}), outside today's serving window.`
              : `Outside ${pass.mealType} meal window (ended at ${formatIstDateTime(schedule.windowEndUtc)}).`,
            studentBase,
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
          events: outboxEvents,
        };
      }

      if (pass.mealDate > todayIst || now.getTime() < schedule.windowStartUtc.getTime()) {
        const isFutureDate = pass.mealDate > todayIst;
        await logEvent({
          verdictCode: "TOO_EARLY",
          passId: pass.id,
          studentId: pass.studentId,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          gateName,
        });
        return {
          result: {
            verdict: "TOO_EARLY",
            gateName,
            planState: lifecycle.state,
            message: isFutureDate
              ? `Too early. This pass is for ${pass.mealDate} (${pass.mealType}).`
              : `Too early. ${pass.mealType} starts at ${formatIstDateTime(schedule.windowStartUtc)}.`,
            studentBase,
            mealDate: pass.mealDate,
            mealType: pass.mealType,
          },
          events: outboxEvents,
        };
      }
    }

    // Atomic one-time serve update
    const updated = await tx.qrPass.updateMany({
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
      const latest = await tx.qrPass.findUnique({ where: { id: pass.id } });
      await logEvent({
        verdictCode: "ALREADY_SERVED",
        passId: pass.id,
        studentId: pass.studentId,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        serveMethod: latest?.serveMethod ?? undefined,
        gateName,
      });
      return {
        result: {
          verdict: "ALREADY_SERVED",
          gateName,
          planState: lifecycle.state,
          serveMethod: latest?.serveMethod ?? undefined,
          message: latest?.servedAt
            ? `Already served at ${formatIstDateTime(latest.servedAt)}.`
            : "Already served.",
          studentBase,
          mealDate: pass.mealDate,
          mealType: pass.mealType,
          servedAtIst: latest?.servedAt ? formatIstDateTime(latest.servedAt) : undefined,
        },
        events: outboxEvents,
      };
    }

    const servedAtIst = formatIstDateTime(now);
    await logEvent({
      verdictCode: "VALID",
      passId: pass.id,
      studentId: pass.studentId,
      studentUserId: pass.student.userId,
      mealDate: pass.mealDate,
      mealType: pass.mealType,
      serveMethod: ServeMethod.SCAN,
      gateName,
    });

    return {
      result: {
        verdict: "VALID",
        gateName,
        planState: lifecycle.state,
        serveMethod: ServeMethod.SCAN,
        demoMealOverrideUsed: activeDemoMealOverride,
        message: "Valid, serve meal.",
        studentBase,
        mealDate: pass.mealDate,
        mealType: pass.mealType,
        servedAtIst,
      },
      events: outboxEvents,
    };
  });

  dispatchCommittedRealtimeEvents(txOutcome.events);

  const { studentBase, ...rest } = txOutcome.result;
  if (!studentBase) {
    return rest;
  }

  const photoThumbUrl = await createSignedPhotoUrl(studentBase.photoThumbPath, 300);
  return {
    ...rest,
    student: {
      profileId: studentBase.profileId,
      name: studentBase.name,
      messId: studentBase.messId,
      roomNumber: studentBase.roomNumber,
      photoThumbUrl,
    },
  };
}

async function scanGuestPassInTx(
  tx: Prisma.TransactionClient,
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
  defaultGateName: string,
  activeSetting: {
    breakfastStartMin: number;
    breakfastEndMin: number;
    lunchStartMin: number;
    lunchEndMin: number;
    dinnerStartMin: number;
    dinnerEndMin: number;
    gateName?: string | null;
  } | null,
  activeDemoMealOverride: MealType | undefined,
  todayIst: string,
  now: Date
): Promise<ScanResult> {
  const rotationCheck = await verifyRotatingQrToken(
    token,
    passCode,
    guest.qrSecret!,
    now.getTime()
  );
  if (!rotationCheck.valid) {
    if (rotationCheck.reason === "EXPIRED_ROTATION") {
      return {
        verdict: "EXPIRED_CODE",
        isGuest: true,
        gateName: defaultGateName,
        mealDate: guest.mealDate,
        mealType: guest.mealType,
        message: "Expired guest QR code — ask guest or host to show the latest live QR.",
      };
    }
    return {
      verdict: "INVALID",
      isGuest: true,
      gateName: defaultGateName,
      message: "Invalid guest QR code.",
    };
  }

  const schedule = getEffectiveScheduleFromSetting(activeSetting, guest.mealDate, guest.mealType);
  if (activeDemoMealOverride) {
    if (guest.mealDate !== todayIst) {
      return {
        verdict: guest.mealDate > todayIst ? "TOO_EARLY" : "OUTSIDE_WINDOW",
        isGuest: true,
        gateName: schedule.gateName,
        mealDate: guest.mealDate,
        mealType: guest.mealType,
        message: `Guest pass is for ${guest.mealDate} (${guest.mealType}), not today (${todayIst}).`,
      };
    }
    if (guest.mealType !== activeDemoMealOverride) {
      return {
        verdict: "OUTSIDE_WINDOW",
        isGuest: true,
        gateName: schedule.gateName,
        mealDate: guest.mealDate,
        mealType: guest.mealType,
        message: `Demo meal time is set to ${activeDemoMealOverride}; guest pass is for ${guest.mealType}.`,
      };
    }
  } else {
    if (guest.mealDate > todayIst || now.getTime() < schedule.windowStartUtc.getTime()) {
      return {
        verdict: "TOO_EARLY",
        isGuest: true,
        gateName: schedule.gateName,
        mealDate: guest.mealDate,
        mealType: guest.mealType,
        message: "Too early for guest meal window.",
      };
    }
    if (guest.mealDate < todayIst || now.getTime() > schedule.windowEndUtc.getTime()) {
      return {
        verdict: "OUTSIDE_WINDOW",
        isGuest: true,
        gateName: schedule.gateName,
        mealDate: guest.mealDate,
        mealType: guest.mealType,
        message: "Guest meal window ended.",
      };
    }
  }

  const fresh = await tx.guest.findUnique({ where: { id: guest.id } });
  if (!fresh || !fresh.qrCodes.includes(passCode)) {
    return {
      verdict: "ALREADY_SERVED",
      isGuest: true,
      gateName: schedule.gateName,
      mealDate: guest.mealDate,
      mealType: guest.mealType,
      message: "Guest QR pass already served.",
    };
  }

  const remainingCodes = fresh.qrCodes.filter((c) => c !== passCode);
  const guestUpd = await tx.guest.updateMany({
    where: {
      id: fresh.id,
      servedCount: fresh.servedCount,
      qrCodes: { has: passCode },
    },
    data: {
      qrCodes: remainingCodes,
      servedCount: { increment: 1 },
    },
  });
  if (guestUpd.count === 0) {
    return {
      verdict: "ALREADY_SERVED",
      isGuest: true,
      gateName: schedule.gateName,
      mealDate: guest.mealDate,
      mealType: guest.mealType,
      message: "Guest QR pass already served.",
    };
  }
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

  return {
    verdict: "VALID",
    isGuest: true,
    gateName: schedule.gateName,
    serveMethod: ServeMethod.SCAN,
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
  const sub = selectEffectiveSubscription(profile.subscriptions, input.mealDate);
  const lifecycle = computePlanLifecycleState(sub, input.mealDate);
  const activeSetting = await prisma.mealSetting.findFirst({
    where: { effectiveFrom: { lte: input.mealDate } },
    orderBy: { effectiveFrom: "desc" },
  });
  const gateName = activeSetting?.gateName ?? "Dining Gate A";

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
    return {
      verdict: "SUSPENDED",
      gateName,
      planState: lifecycle.state,
      message: "Student is suspended.",
      student: studentInfo,
    };
  }
  if (profile.approvalStatus !== ApprovalStatus.APPROVED || !lifecycle.canViewAndEat) {
    return {
      verdict: "PLAN_EXPIRED",
      gateName,
      planState: lifecycle.state,
      message: "Student plan expired.",
      student: studentInfo,
    };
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
    return {
      verdict: "CANCELLED",
      gateName,
      planState: lifecycle.state,
      message: "Cancelled — do not serve.",
      student: studentInfo,
    };
  }

  if (existingPass?.status === QrPassStatus.REVOKED) {
    return {
      verdict: "REVOKED",
      gateName,
      planState: lifecycle.state,
      message: "This QR pass was revoked.",
      student: studentInfo,
    };
  }

  if (existingPass?.status === QrPassStatus.SERVED && existingPass.servedAt) {
    const servedByAdmin = existingPass.servedById
      ? await prisma.user.findUnique({
          where: { id: existingPass.servedById },
          select: { name: true },
        })
      : null;
    const how = existingPass.serveMethod === ServeMethod.MANUAL ? "manually" : "via QR scan";
    return {
      verdict: "ALREADY_SERVED",
      gateName,
      planState: lifecycle.state,
      serveMethod: existingPass.serveMethod ?? undefined,
      servedByName: servedByAdmin?.name ?? undefined,
      message: `Already served ${how} at ${formatIstDateTime(existingPass.servedAt)}.`,
      student: studentInfo,
      mealDate: input.mealDate,
      mealType: input.mealType,
      servedAtIst: formatIstDateTime(existingPass.servedAt),
    };
  }

  if (input.action === "LOOKUP") {
    return {
      verdict: "VALID",
      gateName,
      planState: lifecycle.state,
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

    const ev = await tx.scanEvent.create({
      data: {
        adminId: input.adminUserId,
        gateName,
        verdictCode: "VALID",
        passId: pass.id,
        studentId: profile.id,
        mealDate: input.mealDate,
        mealType: input.mealType,
        serveMethod: ServeMethod.MANUAL,
        tokenHash: sha256Hex(`manual:${pass.id}:${input.mealDate}:${input.mealType}`),
        createdAt: now,
      },
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(profile.userId),
        eventType: "qr.served",
        entityType: "QrPass",
        entityId: pass.id,
        payload: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          serveMethod: ServeMethod.MANUAL,
          gateName,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "qr.served",
        entityType: "QrPass",
        entityId: pass.id,
        payload: {
          mealDate: input.mealDate,
          mealType: input.mealType,
          serveMethod: ServeMethod.MANUAL,
          gateName,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "qr.scan_recorded",
        entityType: "ScanEvent",
        entityId: ev.id,
        payload: {
          verdict: "VALID",
          mealDate: input.mealDate,
          mealType: input.mealType,
          serveMethod: ServeMethod.MANUAL,
          gateName,
        },
        createdAt: now,
      },
    ]);

    return { pass, events: outbox };
  });

  dispatchCommittedRealtimeEvents(served.events);

  return {
    verdict: "VALID",
    gateName,
    planState: lifecycle.state,
    serveMethod: ServeMethod.MANUAL,
    message:
      input.action === "LATE_OVERRIDE"
        ? "Served via late-arrival override."
        : "Marked served manually.",
    student: studentInfo,
    mealDate: served.pass.mealDate,
    mealType: served.pass.mealType,
    servedAtIst: formatIstDateTime(now),
  };
}

export async function getScannerSummary(now: Date = new Date()): Promise<ScannerSummaryResult> {
  const todayIst = toIstDateString(now);
  const startUtc = istDateTimeToUtcDate(todayIst, 0);
  const endUtc = istDateTimeToUtcDate(addIstDays(todayIst, 1), 0);

  const [setting, recentResetLogs, todayEvents] = await Promise.all([
    prisma.mealSetting.findFirst({
      where: { effectiveFrom: { lte: todayIst } },
      orderBy: { effectiveFrom: "desc" },
    }),
    isDemoMode()
      ? prisma.auditLog.findMany({
          where: {
            action: "DEMO_SCAN_RESET",
            targetType: "ScanEvent",
            targetId: { startsWith: `${todayIst}:` },
            createdAt: { gte: startUtc, lt: endUtc },
          },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
    prisma.scanEvent.findMany({
      where: {
        createdAt: { gte: startUtc, lt: endUtc },
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
  ]);

  const resetCutoffByMeal = new Map<MealType, number>();
  for (const log of recentResetLogs) {
    const parts = log.targetId.split(":");
    const mealPart = parts[1] as MealType | undefined;
    if (mealPart && !resetCutoffByMeal.has(mealPart)) {
      resetCutoffByMeal.set(mealPart, log.createdAt.getTime());
    }
  }

  const visibleEvents = todayEvents.filter((event) => {
    if (!event.mealType) return true;
    const resetMs = resetCutoffByMeal.get(event.mealType);
    if (resetMs === undefined) return true;
    return event.createdAt.getTime() > resetMs;
  });

  let verifiedCount = 0;
  let rejectedCount = 0;
  for (const ev of visibleEvents) {
    if (ev.verdictCode === "VALID") {
      verifiedCount += 1;
    } else {
      rejectedCount += 1;
    }
  }
  const total = verifiedCount + rejectedCount;
  const passRate = total > 0 ? Math.round((verifiedCount / total) * 100) : null;

  const latest20 = visibleEvents.slice(0, 20);
  const seenSuccessfulPassIds = new Set<string>();
  const latestSuccessful20 = visibleEvents
    .filter((ev) => {
      if (ev.verdictCode !== "VALID") return false;
      if (ev.passId) {
        if (seenSuccessfulPassIds.has(ev.passId)) return false;
        seenSuccessfulPassIds.add(ev.passId);
      }
      return true;
    })
    .slice(0, 20);

  const studentIds = Array.from(
    new Set(
      [...latest20, ...latestSuccessful20]
        .map((e) => e.studentId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const profiles =
    studentIds.length > 0
      ? await prisma.studentProfile.findMany({
          where: { id: { in: studentIds } },
          select: {
            id: true,
            messId: true,
            user: { select: { name: true } },
          },
        })
      : [];
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  const mapScanEventRow = (event: (typeof visibleEvents)[number]): RecentGateScanRow => {
    const profile = event.studentId ? profileMap.get(event.studentId) : undefined;
    return {
      id: event.id,
      verdictCode: event.verdictCode,
      studentName: profile?.user.name ?? null,
      messId: profile?.messId ?? null,
      mealDate: event.mealDate,
      mealType: event.mealType,
      serveMethod: event.serveMethod,
      gateName: event.gateName,
      scannedAtIst: formatIstDateTime(event.createdAt),
      createdAtIso: event.createdAt.toISOString(),
    };
  };

  const recentScans: RecentGateScanRow[] = latest20.map(mapScanEventRow);
  const successfulScans: RecentGateScanRow[] = latestSuccessful20.map(mapScanEventRow);

  return {
    gateName: setting?.gateName ?? "Dining Gate A",
    autoRotateSec: Math.round(QR_STEP_MS / 1000),
    isDemoMode: isDemoMode(),
    todayIst,
    verifiedCount,
    rejectedCount,
    passRate,
    recentScans,
    successfulScans,
  };
}

export async function demoResetTodayScans(input: {
  adminUserId: string;
  mealType: MealType;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}): Promise<{ resetPassesCount: number; mealDate: string; mealType: MealType }> {
  if (!isDemoMode()) {
    throw new ForbiddenError("Demo scan reset is disabled outside non-production DEMO_MODE.");
  }

  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);

  const { resetPassesCount, events } = await prisma.$transaction(async (tx) => {
    const upd = await tx.qrPass.updateMany({
      where: {
        mealDate: todayIst,
        mealType: input.mealType,
        status: QrPassStatus.SERVED,
      },
      data: {
        status: QrPassStatus.ISSUED,
        serveMethod: null,
        servedAt: null,
        servedById: null,
        manualReason: null,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "DEMO_SCAN_RESET",
        targetType: "ScanEvent",
        targetId: `${todayIst}:${input.mealType}`,
        afterJson: {
          mealDate: todayIst,
          mealType: input.mealType,
          resetPassesCount: upd.count,
          resetAtIso: now.toISOString(),
        },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "qr.scan_recorded",
        entityType: "ScanEvent",
        entityId: `${todayIst}:${input.mealType}`,
        payload: { verdict: "DEMO_RESET", mealDate: todayIst, mealType: input.mealType },
        createdAt: now,
      },
    ]);

    return { resetPassesCount: upd.count, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);

  return {
    resetPassesCount,
    mealDate: todayIst,
    mealType: input.mealType,
  };
}
