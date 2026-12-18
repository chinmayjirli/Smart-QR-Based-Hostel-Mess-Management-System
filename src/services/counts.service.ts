import {
  ApprovalStatus,
  CancellationStatus,
  MealType,
  Prisma,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { addIstDays } from "@/lib/time/ist";
import {
  buildMealScheduleFromSetting,
  computePlanLifecycleState,
  getMealScheduleForDate,
  type MealSettingValues,
  resolveMealSettingFromList,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";

export interface MealCountsSummary {
  mealDate: string;
  mealType: MealType;
  cutoffUtc: string;
  isLocked: boolean;
  lockedAt: string | null;
  eligibleCount: number;
  cancelledCount: number;
  prebookedGuests: number;
  walkInBuffer: number;
  prepCount: number;
  lateAdditions: number;
  lateCancellations: number;
  walkInActual: number;
  effectiveServeCount: number;
}

async function computeWalkInBuffer(mealDate: string, mealType: MealType): Promise<number> {
  const fromDate = addIstDays(mealDate, -14);
  const pastWalkIns = await prisma.guest.findMany({
    where: {
      isWalkIn: true,
      mealType,
      mealDate: { gte: fromDate, lt: mealDate },
    },
    select: { mealDate: true, guestCount: true },
  });

  if (pastWalkIns.length === 0) return 0;
  const distinctDays = new Set(pastWalkIns.map((g) => g.mealDate)).size;
  const total = pastWalkIns.reduce((sum, g) => sum + g.guestCount, 0);
  return Math.ceil(total / Math.max(1, distinctDays));
}

export interface PreloadedMealCountContext {
  approvedProfiles?: Array<{
    id: string;
    subscriptions: Array<{
      startDate: string;
      endDate: string;
      graceDays: number;
      status: SubscriptionStatus;
    }>;
  }>;
  settingsDesc?: Array<MealSettingValues & { effectiveFrom: string }>;
}

export async function getMealCountsAndEnsureSnapshot(
  mealDate: string,
  mealType: MealType,
  now: Date = new Date(),
  preloaded?: PreloadedMealCountContext
): Promise<MealCountsSummary> {
  const schedule = preloaded?.settingsDesc
    ? buildMealScheduleFromSetting(
        mealDate,
        mealType,
        resolveMealSettingFromList(preloaded.settingsDesc, mealDate)
      )
    : await getMealScheduleForDate(mealDate, mealType);
  const cutoffPassed = now.getTime() >= schedule.cutoffUtc.getTime();

  const [approvedProfiles, cancellations, guestRows, existingSnapshot] = await Promise.all([
    preloaded?.approvedProfiles
      ? Promise.resolve(preloaded.approvedProfiles)
      : prisma.studentProfile.findMany({
          where: { approvalStatus: ApprovalStatus.APPROVED },
          include: {
            subscriptions: {
              where: { status: SubscriptionStatus.ACTIVE },
            },
          },
        }),
    prisma.cancellation.findMany({
      where: { mealDate, mealType },
    }),
    prisma.guest.findMany({
      where: { mealDate, mealType },
    }),
    prisma.mealSnapshot.findUnique({
      where: { mealDate_mealType: { mealDate, mealType } },
    }),
  ]);

  const eligibleStudents = approvedProfiles.filter((p) => {
    const sub = selectEffectiveSubscription(p.subscriptions, mealDate);
    return computePlanLifecycleState(sub, mealDate).canViewAndEat;
  });
  const eligibleStudentIds = new Set(eligibleStudents.map((p) => p.id));

  // Deduplicate cancellations strictly per eligible student to prevent duplicate
  // rows or ineligible/suspended students' cancellations from skewing prep counts.
  const eligibleCancelByStudent = new Map<string, (typeof cancellations)[number]>();
  for (const row of cancellations) {
    if (!eligibleStudentIds.has(row.studentId)) continue;
    eligibleCancelByStudent.set(row.studentId, row);
  }
  const eligibleCancellations = Array.from(eligibleCancelByStudent.values());

  const prebookedGuests = guestRows
    .filter((g) => !g.isWalkIn)
    .reduce((sum, g) => sum + g.guestCount, 0);
  const walkInActual = guestRows
    .filter((g) => g.isWalkIn)
    .reduce((sum, g) => sum + g.guestCount, 0);

  // Derive snapshot counts strictly from pre-cutoff timestamps
  const cancelledBeforeCutoff = eligibleCancellations.filter(
    (c) =>
      c.status === CancellationStatus.CANCELLED &&
      c.cancelledAt.getTime() < schedule.cutoffUtc.getTime()
  ).length;

  let snapshot = existingSnapshot;
  if (cutoffPassed && !snapshot) {
    const walkInBuffer = await computeWalkInBuffer(mealDate, mealType);
    const eligibleCount = eligibleStudents.length;
    const prepCount =
      Math.max(0, eligibleCount - cancelledBeforeCutoff) + prebookedGuests + walkInBuffer;

    try {
      snapshot = await prisma.mealSnapshot.create({
        data: {
          mealDate,
          mealType,
          eligibleCount,
          cancelledCount: cancelledBeforeCutoff,
          prebookedGuests,
          walkInBuffer,
          prepCount,
          lockedAt: schedule.cutoffUtc,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        snapshot = await prisma.mealSnapshot.findUnique({
          where: { mealDate_mealType: { mealDate, mealType } },
        });
      } else {
        throw err;
      }
    }
  }

  const lateCancellations = eligibleCancellations.filter(
    (c) =>
      c.status === CancellationStatus.CANCELLED &&
      c.isAdminAction &&
      c.cancelledAt.getTime() >= schedule.cutoffUtc.getTime()
  ).length;

  const lateAdditions = eligibleCancellations.filter(
    (c) =>
      c.status === CancellationStatus.UNCANCELLED &&
      c.isAdminAction &&
      (c.uncancelledAt?.getTime() ?? 0) >= schedule.cutoffUtc.getTime()
  ).length;

  if (snapshot) {
    return {
      mealDate,
      mealType,
      cutoffUtc: schedule.cutoffUtc.toISOString(),
      isLocked: true,
      lockedAt: snapshot.lockedAt.toISOString(),
      eligibleCount: snapshot.eligibleCount,
      cancelledCount: snapshot.cancelledCount,
      prebookedGuests: snapshot.prebookedGuests,
      walkInBuffer: snapshot.walkInBuffer,
      prepCount: snapshot.prepCount,
      lateAdditions,
      lateCancellations,
      walkInActual,
      effectiveServeCount: Math.max(
        0,
        snapshot.eligibleCount -
          snapshot.cancelledCount +
          lateAdditions -
          lateCancellations +
          snapshot.prebookedGuests +
          walkInActual
      ),
    };
  }

  const currentCancelled = eligibleCancellations.filter(
    (c) => c.status === CancellationStatus.CANCELLED
  ).length;
  const walkInBuffer = await computeWalkInBuffer(mealDate, mealType);
  const eligibleCount = eligibleStudents.length;
  const prepCount = Math.max(0, eligibleCount - currentCancelled) + prebookedGuests + walkInBuffer;

  return {
    mealDate,
    mealType,
    cutoffUtc: schedule.cutoffUtc.toISOString(),
    isLocked: false,
    lockedAt: null,
    eligibleCount,
    cancelledCount: currentCancelled,
    prebookedGuests,
    walkInBuffer,
    prepCount,
    lateAdditions: 0,
    lateCancellations: 0,
    walkInActual,
    effectiveServeCount:
      Math.max(0, eligibleCount - currentCancelled) + prebookedGuests + walkInActual,
  };
}

export async function getDailyServingList(mealDate: string, mealType: MealType) {
  const [profiles, cancellations] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.APPROVED },
      include: {
        user: { select: { name: true } },
        subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
      },
      orderBy: { messId: "asc" },
    }),
    prisma.cancellation.findMany({
      where: { mealDate, mealType },
    }),
  ]);

  const cancelMap = new Map(cancellations.map((c) => [c.studentId, c]));

  return profiles
    .filter((p) => {
      const sub = selectEffectiveSubscription(p.subscriptions, mealDate);
      return computePlanLifecycleState(sub, mealDate).canViewAndEat;
    })
    .map((p) => {
      const c = cancelMap.get(p.id);
      const isCancelled = c?.status === CancellationStatus.CANCELLED;
      return {
        studentProfileId: p.id,
        messId: p.messId,
        usn: p.usn,
        name: p.user.name,
        roomNumber: p.roomNumber,
        statusLabel: isCancelled ? "cancelled, do not serve" : "serve",
        isCancelled,
        isLateChange: Boolean(c?.isAdminAction),
      };
    });
}
