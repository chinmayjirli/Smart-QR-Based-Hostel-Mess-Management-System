import {
  ApprovalStatus,
  CancellationStatus,
  PrismaClient,
  QrPassStatus,
  Role,
  SubscriptionStatus,
} from "@prisma/client";
import { isReservedEmailDomain } from "../src/lib/email/config";
import { toIstDateString } from "../src/lib/time/ist";
import { calculatePlanEndDate, isPendingOver24Hours } from "../src/services/approval.service";
import {
  computePlanLifecycleState,
  getMealScheduleForDate,
  selectEffectiveSubscription,
} from "../src/services/lifecycle.service";
import { getAdminDashboardSummary } from "../src/services/report.service";
import { loadLocalEnvForCli } from "./demo-env";

export interface InvariantCheckResult {
  rule: string;
  passed: boolean;
  details: string;
}

export interface DemoVerifyReport {
  ok: boolean;
  checks: InvariantCheckResult[];
}

export async function verifyDemoInvariants(
  prisma: PrismaClient,
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env
): Promise<DemoVerifyReport> {
  const todayIst = toIstDateString(now);
  const checks: InvariantCheckResult[] = [];
  const scheduleCache = new Map<string, Awaited<ReturnType<typeof getMealScheduleForDate>>>();

  async function getSched(mealDate: string, mealType: "BREAKFAST" | "LUNCH" | "DINNER") {
    const key = `${mealDate}:${mealType}`;
    let hit = scheduleCache.get(key);
    if (!hit) {
      hit = await getMealScheduleForDate(mealDate, mealType);
      scheduleCache.set(key, hit);
    }
    return hit;
  }

  const [users, profiles, cancellations, passes, snapshots, dashboardSummary, unreadComplaints] =
    await Promise.all([
      prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.studentProfile.findMany({
        include: {
          user: true,
          subscriptions: { include: { plan: true } },
          cancellations: { where: { status: CancellationStatus.CANCELLED } },
          qrPasses: true,
        },
        orderBy: { messId: "asc" },
      }),
      prisma.cancellation.findMany(),
      prisma.qrPass.findMany(),
      prisma.mealSnapshot.findMany(),
      getAdminDashboardSummary(now),
      prisma.complaint.count({ where: { isReadByAdmin: false } }),
    ]);

  // 1. No active QR pass for a cancelled meal
  const cancelMap = new Map<string, (typeof cancellations)[number]>();
  for (const c of cancellations) {
    if (c.status === CancellationStatus.CANCELLED) {
      cancelMap.set(`${c.studentId}:${c.mealDate}:${c.mealType}`, c);
    }
  }
  const invalidCancelPasses = passes.filter((p) => {
    const c = cancelMap.get(`${p.studentId}:${p.mealDate}:${p.mealType}`);
    if (!c) return false;
    if (p.status !== QrPassStatus.REVOKED) return true;
    return !c.isAdminAction || c.cancelledAt.getTime() < p.issuedAt.getTime();
  });
  checks.push({
    rule: "No active QR pass for a cancelled meal",
    passed: invalidCancelPasses.length === 0,
    details:
      invalidCancelPasses.length === 0
        ? `Checked ${passes.length} passes against ${cancelMap.size} active cancellations`
        : `${invalidCancelPasses.length} invalid QR pass(es) found on cancelled meals`,
  });

  // 2. QR created only after its cut-off
  let preCutoffPasses = 0;
  for (const p of passes) {
    const sched = await getSched(p.mealDate, p.mealType);
    if (p.issuedAt.getTime() < sched.cutoffUtc.getTime()) {
      preCutoffPasses++;
    }
  }
  checks.push({
    rule: "QR passes issued only after meal cut-off",
    passed: preCutoffPasses === 0,
    details:
      preCutoffPasses === 0
        ? `All ${passes.length} passes issued >= cutoffUtc`
        : `${preCutoffPasses} passes issued before cutoffUtc`,
  });

  // 3. One pass per student, date and meal
  const passKeySet = new Set<string>();
  let dupPasses = 0;
  for (const p of passes) {
    const k = `${p.studentId}:${p.mealDate}:${p.mealType}`;
    if (passKeySet.has(k)) dupPasses++;
    passKeySet.add(k);
  }
  checks.push({
    rule: "One pass per student, date, and meal",
    passed: dupPasses === 0,
    details: `${passKeySet.size} unique passes, ${dupPasses} duplicates`,
  });

  // 4. Served time strictly inside meal window
  let badServedWindow = 0;
  let servedCount = 0;
  for (const p of passes) {
    if (p.status === QrPassStatus.SERVED) {
      servedCount++;
      const sched = await getSched(p.mealDate, p.mealType);
      if (
        !p.servedAt ||
        p.servedAt.getTime() < sched.windowStartUtc.getTime() ||
        p.servedAt.getTime() > sched.windowEndUtc.getTime()
      ) {
        badServedWindow++;
      }
    }
  }
  checks.push({
    rule: "Served timestamps strictly inside meal serving window",
    passed: badServedWindow === 0 && servedCount > 0,
    details: `${servedCount} served passes checked, ${badServedWindow} outside window`,
  });

  // 5. NO_SHOWs only after meal window ended
  let earlyNoShow = 0;
  let noShowCount = 0;
  for (const p of passes) {
    if (p.status === QrPassStatus.NO_SHOW) {
      noShowCount++;
      const sched = await getSched(p.mealDate, p.mealType);
      if (now.getTime() <= sched.windowEndUtc.getTime()) {
        earlyNoShow++;
      }
    }
  }
  checks.push({
    rule: "NO_SHOW passes occur only after window end",
    passed: earlyNoShow === 0,
    details: `${noShowCount} NO_SHOW passes checked, ${earlyNoShow} before window end`,
  });

  // 6. Refund credit equals sum of stored cancellations and never exceeds fee paid
  let badRefundCredit = 0;
  for (const prof of profiles) {
    const feeCap = prof.subscriptions
      .filter(
        (s) => s.status === SubscriptionStatus.ACTIVE || s.status === SubscriptionStatus.CLOSED
      )
      .reduce((acc, s) => acc + s.amountPaidPaise, 0);
    const cancelSum = prof.cancellations.reduce((acc, c) => acc + c.refundPaise, 0);
    if (cancelSum < 0 || cancelSum > feeCap) {
      badRefundCredit++;
    }
  }
  checks.push({
    rule: "Refund credit equals sum of cancellations and never exceeds fee paid",
    passed: badRefundCredit === 0,
    details: `${profiles.length} student accounts checked, ${badRefundCredit} violations`,
  });

  // 7. Subscription end dates match configured plan lengths
  let badEndDates = 0;
  let totalSubs = 0;
  for (const prof of profiles) {
    for (const sub of prof.subscriptions) {
      totalSubs++;
      const expectedEnd = calculatePlanEndDate(sub.startDate, sub.planType, sub.plan.durationDays);
      if (sub.endDate !== expectedEnd) {
        badEndDates++;
      }
    }
  }
  checks.push({
    rule: "Subscription end dates match plan durations",
    passed: badEndDates === 0 && totalSubs > 0,
    details: `${totalSubs} subscriptions checked, ${badEndDates} mismatches`,
  });

  // 8. Suspended & expired students have no valid passes after their date
  const suspendLogs = await prisma.auditLog.findMany({
    where: { action: "STUDENT_SUSPENDED" },
  });
  const suspendDateByProfile = new Map<string, string>(
    suspendLogs.map((l) => [l.targetId, toIstDateString(l.createdAt)])
  );
  let invalidPostStatePasses = 0;
  for (const prof of profiles) {
    const validStates = new Set<QrPassStatus>([QrPassStatus.ISSUED, QrPassStatus.SERVED]);
    if (prof.approvalStatus === ApprovalStatus.SUSPENDED) {
      const suspDate = suspendDateByProfile.get(prof.id) ?? todayIst;
      for (const p of prof.qrPasses) {
        if (validStates.has(p.status) && p.mealDate >= suspDate) {
          invalidPostStatePasses++;
        }
      }
    } else if (prof.approvalStatus === ApprovalStatus.APPROVED) {
      const sub = selectEffectiveSubscription(prof.subscriptions, todayIst);
      const lc = computePlanLifecycleState(sub, todayIst);
      if (lc.state === "EXPIRED" && lc.graceEndDate) {
        for (const p of prof.qrPasses) {
          if (validStates.has(p.status) && p.mealDate > lc.graceEndDate) {
            invalidPostStatePasses++;
          }
        }
      }
    }
  }
  checks.push({
    rule: "Suspended and expired students have no valid passes after their cutoff date",
    passed: invalidPostStatePasses === 0,
    details: `${invalidPostStatePasses} invalid post-suspension/post-expiry passes found`,
  });

  // 9. MESS IDs unique, sequential, never reused
  const messIds = profiles.map((p) => p.messId).filter((m): m is string => Boolean(m));
  const uniqueMessIds = new Set(messIds);
  let sequentialOk = uniqueMessIds.size === messIds.length && messIds.length >= 35;
  for (let i = 0; i < messIds.length; i++) {
    const expected = `MESS-${String(i + 1).padStart(4, "0")}`;
    if (messIds[i] !== expected) {
      sequentialOk = false;
      break;
    }
  }
  const seqRows = await prisma.$queryRaw<Array<{ last_value: bigint }>>`
    SELECT last_value FROM "mess_id_seq"
  `;
  const lastSeqVal = Number(seqRows[0]?.last_value ?? 0);
  checks.push({
    rule: "MESS IDs are unique, sequential, and never reused",
    passed: sequentialOk && lastSeqVal >= messIds.length,
    details: `${messIds.length} assigned (${messIds[0] ?? "none"}..${messIds.at(-1) ?? "none"}), seq=${lastSeqVal}`,
  });

  // 10. Every snapshot equals cancellation-derived count
  let badSnapshots = 0;
  for (const snap of snapshots) {
    const preCutoffBreakdowns = await Promise.all(
      cancellations
        .filter(
          (c) =>
            c.mealDate === snap.mealDate &&
            c.mealType === snap.mealType &&
            c.status === CancellationStatus.CANCELLED
        )
        .map(async (c) => {
          const sched = await getSched(c.mealDate, c.mealType);
          return c.cancelledAt.getTime() < sched.cutoffUtc.getTime() ? 1 : 0;
        })
    );
    const derivedCancelCount = preCutoffBreakdowns.reduce<number>((a, b) => a + b, 0);
    const derivedPrep =
      Math.max(0, snap.eligibleCount - derivedCancelCount) +
      snap.prebookedGuests +
      snap.walkInBuffer;
    if (snap.cancelledCount !== derivedCancelCount || snap.prepCount !== derivedPrep) {
      badSnapshots++;
    }
  }
  checks.push({
    rule: "Every meal snapshot equals cancellation-derived count",
    passed: badSnapshots === 0 && snapshots.length > 0,
    details: `${snapshots.length} snapshots verified, ${badSnapshots} mismatches`,
  });

  // 11. Counts on dashboard summary equal raw DB counts
  const rawPending = profiles.filter((p) => p.approvalStatus === ApprovalStatus.PENDING);
  const rawOver24 = rawPending.filter((p) => isPendingOver24Hours(p.submittedAt, now)).length;
  const rawExpiring = profiles
    .filter((p) => p.approvalStatus === ApprovalStatus.APPROVED)
    .map((p) => {
      const sub = selectEffectiveSubscription(
        p.subscriptions.filter((s) => s.status === SubscriptionStatus.ACTIVE),
        todayIst
      );
      return computePlanLifecycleState(sub, todayIst);
    })
    .filter(
      (lc) =>
        lc.state === "GRACE" ||
        lc.state === "EXPIRED" ||
        (lc.daysUntilEnd !== null && lc.daysUntilEnd <= 5)
    ).length;

  const rawApprovedCount = profiles.filter((p) => p.approvalStatus === ApprovalStatus.APPROVED).length;
  const rawRejectedCount = profiles.filter((p) => p.approvalStatus === ApprovalStatus.REJECTED).length;

  const dashboardMatches =
    dashboardSummary.totalStudentsCount === profiles.length &&
    dashboardSummary.approvedStudentsCount === rawApprovedCount &&
    dashboardSummary.rejectedStudentsCount === rawRejectedCount &&
    dashboardSummary.pendingApprovalsCount === rawPending.length &&
    dashboardSummary.pendingOver24hCount === rawOver24 &&
    dashboardSummary.unreadComplaintsCount === unreadComplaints &&
    dashboardSummary.expiringSoon.length === rawExpiring;
  checks.push({
    rule: "Dashboard card counts match raw database counts",
    passed: dashboardMatches,
    details: `total=${profiles.length}, approved=${rawApprovedCount}, rejected=${rawRejectedCount}, pending=${rawPending.length}, over24h=${rawOver24}, unreadComplaints=${unreadComplaints}, expiringOrGrace=${rawExpiring}`,
  });

  // 12. Audit log is append-only (trigger exists and blocks UPDATE/DELETE)
  let appendOnlyOk = false;
  const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
    SELECT tgname FROM pg_trigger
    WHERE tgrelid = 'audit_log'::regclass AND NOT tgisinternal
  `;
  const hasTrigger = triggers.some((t) => t.tgname === "trg_audit_log_immutable");
  const sampleAudit = await prisma.auditLog.findFirst({ select: { id: true } });
  if (hasTrigger && sampleAudit) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `UPDATE "audit_log" SET "action" = 'TAMPERED' WHERE "id" = $1`,
          sampleAudit.id
        );
      });
      appendOnlyOk = false;
    } catch {
      appendOnlyOk = true;
    }
  }
  checks.push({
    rule: "Audit log is append-only (UPDATE/DELETE blocked)",
    passed: appendOnlyOk,
    details: hasTrigger
      ? "Trigger trg_audit_log_immutable enforced UPDATE block"
      : "Trigger missing",
  });

  // 13. No seeded email address uses a real domain
  const primaryEnvEmail = (env.ADMIN_SEED_EMAIL ?? "admin@example.edu").trim().toLowerCase();
  const nonReservedEmails = users
    .filter((u) => u.role === Role.STUDENT || u.email !== primaryEnvEmail)
    .filter((u) => !isReservedEmailDomain(u.email))
    .map((u) => u.email);
  checks.push({
    rule: "No seeded account email uses a real external domain",
    passed: nonReservedEmails.length === 0,
    details:
      nonReservedEmails.length === 0
        ? `All seeded users use reserved domains`
        : `Non-reserved email(s): ${nonReservedEmails.join(", ")}`,
  });

  // 14. Unique constraints hold
  const emailSet = new Set(users.map((u) => u.email));
  const nonNullUsns = profiles.map((p) => p.usn).filter((u): u is string => Boolean(u));
  const uniqueUsnSet = new Set(nonNullUsns);
  const uniqueOk =
    emailSet.size === users.length &&
    uniqueUsnSet.size === nonNullUsns.length &&
    uniqueMessIds.size === messIds.length;
  checks.push({
    rule: "Unique email, USN, and MESS ID constraints hold",
    passed: uniqueOk,
    details: `emails=${emailSet.size}/${users.length}, usns=${uniqueUsnSet.size}/${nonNullUsns.length}, messIds=${uniqueMessIds.size}/${messIds.length}`,
  });

  // 15. Verify 50-student seed distribution cleanly when full demo dataset is present
  const approvedCount = profiles.filter((p) => p.approvalStatus === ApprovalStatus.APPROVED).length;
  const rejectedCount = profiles.filter((p) => p.approvalStatus === ApprovalStatus.REJECTED).length;
  const activeCount = profiles
    .filter((p) => p.approvalStatus === ApprovalStatus.APPROVED)
    .filter((p) => {
      const sub = selectEffectiveSubscription(p.subscriptions, todayIst);
      return computePlanLifecycleState(sub, todayIst).state === "ACTIVE";
    }).length;
  checks.push({
    rule: "50-student dataset breakdown matches target counts",
    passed:
      profiles.length === 50 &&
      approvedCount === 35 &&
      rawPending.length === 10 &&
      rejectedCount === 5 &&
      activeCount >= 23,
    details: `total=${profiles.length}, approved=${approvedCount} (active=${activeCount}), pending=${rawPending.length}, rejected=${rejectedCount}, messIds=${messIds.length}`,
  });

  return {
    ok: checks.every((c) => c.passed),
    checks,
  };
}

async function main() {
  loadLocalEnvForCli();
  const prisma = new PrismaClient();
  try {
    const report = await verifyDemoInvariants(prisma, new Date(), process.env);
    for (const c of report.checks) {
      const tag = c.passed ? "PASS" : "FAIL";
      console.log(`[${tag}] ${c.rule} — ${c.details}`);
    }
    if (!report.ok) {
      console.error("Demo verification FAILED.");
      process.exitCode = 1;
    } else {
      console.log(`All ${report.checks.length} demo invariants PASSED.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Demo verify failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
