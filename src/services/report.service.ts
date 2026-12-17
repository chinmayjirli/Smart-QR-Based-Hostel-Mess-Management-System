import {
  ApprovalStatus,
  CancellationStatus,
  MealType,
  PaymentMode,
  QrPassStatus,
  SubscriptionStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError } from "@/lib/errors";
import {
  buildReportInsights,
  type ReportRowMetric,
  type ReportTotals,
} from "@/lib/reports/insights";
import { addIstDays, diffIstDays, toIstDateString } from "@/lib/time/ist";
import { isPendingOver24Hours } from "@/services/approval.service";
import { getMealCountsAndEnsureSnapshot } from "@/services/counts.service";
import {
  computePlanLifecycleState,
  selectEffectiveSubscription,
} from "@/services/lifecycle.service";
import { getTermRefundSummary } from "@/services/refund.service";

export type ReportRange = "1d" | "3m" | "6m" | "12m" | "custom";
export type ReportView = "student" | "meal" | "day";

export function resolveReportRangeDates(
  range: ReportRange,
  customStart?: string,
  customEnd?: string,
  todayIst: string = toIstDateString()
): { startDate: string; endDate: string } {
  switch (range) {
    case "1d":
      return { startDate: todayIst, endDate: todayIst };
    case "3m":
      return { startDate: addIstDays(todayIst, -89), endDate: todayIst };
    case "6m":
      return { startDate: addIstDays(todayIst, -179), endDate: todayIst };
    case "12m":
      return { startDate: addIstDays(todayIst, -364), endDate: todayIst };
    case "custom": {
      if (!customStart || !customEnd) {
        throw new BadRequestError("Custom range requires both startDate and endDate.");
      }
      if (customEnd < customStart) {
        throw new BadRequestError("End date must be on or after start date.");
      }
      if (diffIstDays(customStart, customEnd) > 366) {
        throw new BadRequestError("Custom report range cannot exceed 366 days.");
      }
      return { startDate: customStart, endDate: customEnd };
    }
  }
}

export async function getDataAvailableDays(todayIst: string = toIstDateString()): Promise<number> {
  const [earliestCancel, earliestPass, earliestGuest, earliestSub] = await Promise.all([
    prisma.cancellation.findFirst({ orderBy: { mealDate: "asc" }, select: { mealDate: true } }),
    prisma.qrPass.findFirst({ orderBy: { mealDate: "asc" }, select: { mealDate: true } }),
    prisma.guest.findFirst({ orderBy: { mealDate: "asc" }, select: { mealDate: true } }),
    prisma.subscription.findFirst({ orderBy: { startDate: "asc" }, select: { startDate: true } }),
  ]);

  const candidates = [
    earliestCancel?.mealDate,
    earliestPass?.mealDate,
    earliestGuest?.mealDate,
    earliestSub?.startDate,
  ].filter((d): d is string => Boolean(d));

  if (candidates.length === 0) return 0;
  const earliest = candidates.sort()[0]!;
  return Math.max(1, diffIstDays(earliest, todayIst) + 1);
}

export async function generateReport(input: {
  range: ReportRange;
  view: ReportView;
  customStart?: string;
  customEnd?: string;
  todayIst?: string;
}) {
  const todayIst = input.todayIst ?? toIstDateString();
  const { startDate, endDate } = resolveReportRangeDates(
    input.range,
    input.customStart,
    input.customEnd,
    todayIst
  );

  const [dataAvailableDays, profiles, cancellations, passes, guests] = await Promise.all([
    getDataAvailableDays(todayIst),
    prisma.studentProfile.findMany({
      where: {
        approvalStatus: { in: [ApprovalStatus.APPROVED, ApprovalStatus.SUSPENDED] },
      },
      include: {
        user: { select: { name: true } },
        subscriptions: {
          where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.CLOSED] } },
        },
      },
      orderBy: { messId: "asc" },
    }),
    prisma.cancellation.findMany({
      where: {
        mealDate: { gte: startDate, lte: endDate },
        status: CancellationStatus.CANCELLED,
      },
    }),
    prisma.qrPass.findMany({
      where: {
        mealDate: { gte: startDate, lte: endDate },
      },
    }),
    prisma.guest.findMany({
      where: {
        mealDate: { gte: startDate, lte: endDate },
      },
    }),
  ]);

  const rowsMap = new Map<string, ReportRowMetric>();
  const ensureRow = (key: string, label: string): ReportRowMetric => {
    let row = rowsMap.get(key);
    if (!row) {
      row = {
        key,
        label,
        booked: 0,
        served: 0,
        cancelled: 0,
        noShow: 0,
        refundCreditPaise: 0,
        guests: 0,
      };
      rowsMap.set(key, row);
    }
    return row;
  };

  // Pre-seed meal rows when view=meal
  if (input.view === "meal") {
    for (const m of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
      ensureRow(m, m);
    }
  }

  // Compute booked student-meals accurately over subscription date overlaps (clipped to endDate <= todayIst or range)
  const daySpan = diffIstDays(startDate, endDate) + 1;
  const dayStrings = Array.from({ length: Math.max(0, daySpan) }, (_, i) =>
    addIstDays(startDate, i)
  );
  for (const profile of profiles) {
    const intervals = profile.subscriptions.map((s) => ({
      startDate: s.startDate,
      graceEndDate: addIstDays(s.endDate, s.graceDays),
    }));
    let activeDaysInRange = 0;
    for (const d of dayStrings) {
      const covered = intervals.some((s) => s.startDate <= d && d <= s.graceEndDate);
      if (covered) {
        activeDaysInRange++;
        if (input.view === "day") {
          ensureRow(d, d).booked += 3;
        }
      }
    }

    if (input.view === "student" && activeDaysInRange > 0) {
      const row = ensureRow(
        profile.id,
        `${profile.user.name} (${profile.messId ?? profile.usn ?? "N/A"})`
      );
      row.booked += activeDaysInRange * 3;
    } else if (input.view === "meal" && activeDaysInRange > 0) {
      for (const m of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
        ensureRow(m, m).booked += activeDaysInRange;
      }
    }
  }

  const profileLabelMap = new Map(
    profiles.map((p) => [p.id, `${p.user.name} (${p.messId ?? p.usn ?? "N/A"})`])
  );

  for (const c of cancellations) {
    const key =
      input.view === "student" ? c.studentId : input.view === "meal" ? c.mealType : c.mealDate;
    const label =
      input.view === "student"
        ? (profileLabelMap.get(c.studentId) ?? c.studentId)
        : input.view === "meal"
          ? c.mealType
          : c.mealDate;
    const row = ensureRow(key, label);
    row.cancelled += 1;
    row.refundCreditPaise += c.refundPaise;
  }

  for (const p of passes) {
    const key =
      input.view === "student" ? p.studentId : input.view === "meal" ? p.mealType : p.mealDate;
    const label =
      input.view === "student"
        ? (profileLabelMap.get(p.studentId) ?? p.studentId)
        : input.view === "meal"
          ? p.mealType
          : p.mealDate;
    const row = ensureRow(key, label);
    if (p.status === QrPassStatus.SERVED) {
      row.served += 1;
    } else if (p.status === QrPassStatus.NO_SHOW) {
      row.noShow += 1;
    }
  }

  for (const g of guests) {
    if (input.view === "student") {
      if (g.hostStudentId) {
        const row = ensureRow(
          g.hostStudentId,
          profileLabelMap.get(g.hostStudentId) ?? g.hostStudentId
        );
        row.guests += g.guestCount;
      } else {
        ensureRow("walk-in-unhosted", "Walk-in Guests (No Host)").guests += g.guestCount;
      }
    } else {
      const key = input.view === "meal" ? g.mealType : g.mealDate;
      ensureRow(key, key).guests += g.guestCount;
    }
  }

  const rows = Array.from(rowsMap.values()).sort((a, b) => a.label.localeCompare(b.label));

  const totals: ReportTotals = rows.reduce(
    (acc, r) => ({
      booked: acc.booked + r.booked,
      served: acc.served + r.served,
      cancelled: acc.cancelled + r.cancelled,
      noShow: acc.noShow + r.noShow,
      refundCreditPaise: acc.refundCreditPaise + r.refundCreditPaise,
      guests: acc.guests + r.guests,
    }),
    { booked: 0, served: 0, cancelled: 0, noShow: 0, refundCreditPaise: 0, guests: 0 }
  );

  const insights = buildReportInsights({
    startDate,
    endDate,
    view: input.view,
    rows,
    totals,
    dataAvailableDays,
  });

  return {
    range: input.range,
    view: input.view,
    startDate,
    endDate,
    dataAvailableDays,
    rows,
    totals,
    insights,
  };
}

export async function getSpecialReports(
  startDate: string,
  endDate: string,
  todayIst: string = toIstDateString()
) {
  const [guestRows, profiles] = await Promise.all([
    prisma.guest.findMany({
      where: { mealDate: { gte: startDate, lte: endDate } },
      include: {
        hostStudent: {
          select: {
            messId: true,
            user: { select: { name: true } },
          },
        },
      },
      orderBy: [{ mealDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.APPROVED },
      include: {
        user: { select: { name: true, email: true } },
        subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
      },
      orderBy: { messId: "asc" },
    }),
  ]);

  const recordedByIds = Array.from(new Set(guestRows.map((g) => g.recordedById).filter(Boolean)));
  const recorders =
    recordedByIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: recordedByIds } },
          select: { id: true, name: true, role: true },
        })
      : [];
  const recorderMap = new Map(recorders.map((u) => [u.id, `${u.name} (${u.role})`]));

  const guestPayments = guestRows.map((g) => ({
    id: g.id,
    mealDate: g.mealDate,
    mealType: g.mealType,
    hostLabel: g.hostStudent
      ? `${g.hostStudent.user.name} (${g.hostStudent.messId ?? "N/A"})`
      : "Counter Walk-in",
    isWalkIn: g.isWalkIn,
    guestCount: g.guestCount,
    amountPaise: g.amountPaise,
    paymentMode: g.paymentMode,
    recordedBy: recorderMap.get(g.recordedById) ?? g.recordedById,
  }));

  const guestTotals = guestPayments.reduce(
    (acc, g) => ({
      totalGuests: acc.totalGuests + g.guestCount,
      totalPaise: acc.totalPaise + g.amountPaise,
      cashPaise: acc.cashPaise + (g.paymentMode === PaymentMode.CASH ? g.amountPaise : 0),
      upiPaise: acc.upiPaise + (g.paymentMode === PaymentMode.UPI ? g.amountPaise : 0),
    }),
    { totalGuests: 0, totalPaise: 0, cashPaise: 0, upiPaise: 0 }
  );

  const expiringPlans = profiles
    .map((p) => {
      const sub = selectEffectiveSubscription(p.subscriptions, todayIst);
      const lc = computePlanLifecycleState(sub, todayIst);
      return {
        studentProfileId: p.id,
        messId: p.messId,
        name: p.user.name,
        email: p.user.email,
        planType: sub?.planType ?? null,
        endDate: sub?.endDate ?? null,
        graceEndDate: lc.graceEndDate,
        lifecycleState: lc.state,
        daysUntilEnd: lc.daysUntilEnd,
        renewalRequestedAt: p.renewalRequestedAt,
      };
    })
    .filter(
      (x) =>
        x.lifecycleState === "GRACE" ||
        x.lifecycleState === "EXPIRED" ||
        (x.daysUntilEnd !== null && x.daysUntilEnd <= 7)
    );

  let refundList: Awaited<ReturnType<typeof getTermRefundSummary>> | null = null;
  try {
    refundList = await getTermRefundSummary();
  } catch {
    refundList = null;
  }

  return {
    guestPayments,
    guestTotals,
    expiringPlans,
    refundList,
  };
}

export async function getAdminDashboardSummary(now: Date = new Date()) {
  const todayIst = toIstDateString(now);

  const [
    pendingProfiles,
    approvedProfiles,
    rejectedStudentsCount,
    suspendedStudentsCount,
    unreadComplaintsCount,
    settingsDesc,
  ] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.PENDING },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { submittedAt: "asc" },
    }),
    prisma.studentProfile.findMany({
      where: { approvalStatus: ApprovalStatus.APPROVED },
      include: {
        user: { select: { name: true } },
        subscriptions: { where: { status: SubscriptionStatus.ACTIVE } },
      },
    }),
    prisma.studentProfile.count({ where: { approvalStatus: ApprovalStatus.REJECTED } }),
    prisma.studentProfile.count({ where: { approvalStatus: ApprovalStatus.SUSPENDED } }),
    prisma.complaint.count({ where: { isReadByAdmin: false } }),
    prisma.mealSetting.findMany({ orderBy: { effectiveFrom: "desc" } }),
  ]);

  const todayCounts = await Promise.all([
    getMealCountsAndEnsureSnapshot(todayIst, MealType.BREAKFAST, now, {
      approvedProfiles,
      settingsDesc,
    }),
    getMealCountsAndEnsureSnapshot(todayIst, MealType.LUNCH, now, {
      approvedProfiles,
      settingsDesc,
    }),
    getMealCountsAndEnsureSnapshot(todayIst, MealType.DINNER, now, {
      approvedProfiles,
      settingsDesc,
    }),
  ]);

  const pendingOver24hCount = pendingProfiles.filter((p) =>
    isPendingOver24Hours(p.submittedAt, now)
  ).length;

  const lifecycleList = approvedProfiles.map((p) => {
    const sub = selectEffectiveSubscription(p.subscriptions, todayIst);
    const lc = computePlanLifecycleState(sub, todayIst);
    return {
      studentProfileId: p.id,
      name: p.user.name,
      messId: p.messId,
      endDate: sub?.endDate ?? null,
      lifecycleState: lc.state,
      daysUntilEnd: lc.daysUntilEnd,
      renewalRequested: Boolean(p.renewalRequestedAt),
    };
  });

  const expiringWithin5DaysCount = lifecycleList.filter(
    (x) =>
      x.lifecycleState === "ACTIVE" &&
      x.daysUntilEnd !== null &&
      x.daysUntilEnd >= 0 &&
      x.daysUntilEnd <= 5
  ).length;
  const inGraceCount = lifecycleList.filter((x) => x.lifecycleState === "GRACE").length;
  const expiredPastGraceCount = lifecycleList.filter((x) => x.lifecycleState === "EXPIRED").length;

  const expiringSoon = lifecycleList.filter(
    (x) =>
      x.lifecycleState === "GRACE" ||
      x.lifecycleState === "EXPIRED" ||
      (x.daysUntilEnd !== null && x.daysUntilEnd <= 5)
  );

  const totalStudentsCount =
    pendingProfiles.length +
    approvedProfiles.length +
    rejectedStudentsCount +
    suspendedStudentsCount;

  return {
    todayIst,
    totalStudentsCount,
    approvedStudentsCount: approvedProfiles.length,
    rejectedStudentsCount,
    suspendedStudentsCount,
    pendingApprovalsCount: pendingProfiles.length,
    pendingOver24hCount,
    unreadComplaintsCount,
    expiringWithin5DaysCount,
    inGraceCount,
    expiredPastGraceCount,
    todayCounts,
    expiringSoon,
  };
}
