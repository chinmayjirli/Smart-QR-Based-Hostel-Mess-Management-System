"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PaymentMode, PlanType } from "@prisma/client";
import { RefreshCw } from "lucide-react";
import { AdminShell, type AdminRuntimeStatus } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr, paiseToRupeesString } from "@/lib/money/paise";
import { formatIstDateTime, toIstDateString } from "@/lib/time/ist";

interface PendingStudentItem {
  id: string;
  name: string;
  email: string;
  usn: string | null;
  roomNumber: string;
  submittedAt: string;
  isPendingOver24h: boolean;
  photoThumbUrl: string;
}

interface PlanRecord {
  id: string;
  type: PlanType;
  name: string;
  durationDays: number;
  feePaise: number;
}

interface DashboardSummaryDto {
  todayIst: string;
  totalStudentsCount?: number;
  approvedStudentsCount?: number;
  rejectedStudentsCount?: number;
  suspendedStudentsCount?: number;
  pendingApprovalsCount: number;
  pendingOver24hCount: number;
  unreadComplaintsCount: number;
  expiringWithin5DaysCount?: number;
  inGraceCount?: number;
  expiredPastGraceCount?: number;
  todayCounts: Array<{
    mealType: string;
    eligibleCount: number;
    cancelledCount: number;
    prebookedGuests: number;
    walkInBuffer: number;
    prepCount: number;
    lateCancellations: number;
    lateAdditions: number;
    walkInActual: number;
    effectiveServeCount: number;
  }>;
  expiringSoon: Array<{
    studentProfileId: string;
    name: string;
    messId: string | null;
    endDate: string | null;
    lifecycleState: string;
    daysUntilEnd: number | null;
    renewalRequested: boolean;
  }>;
}

export default function AdminApprovalQueuePage() {
  const router = useRouter();
  const [students, setStudents] = useState<PendingStudentItem[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [dashboard, setDashboard] = useState<DashboardSummaryDto | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<AdminRuntimeStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedApproveId, setSelectedApproveId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [defaultPlanType, setDefaultPlanType] = useState<PlanType>(PlanType.MONTHLY);
  const [approvePlan, setApprovePlan] = useState<PlanType>(PlanType.MONTHLY);
  const [approveAmount, setApproveAmount] = useState("3000.00");
  const [approveMode, setApproveMode] = useState<PaymentMode>(PaymentMode.UPI);
  const [approveRef, setApproveRef] = useState("");
  const [approveStartDate, setApproveStartDate] = useState(() => toIstDateString());

  const [selectedRejectId, setSelectedRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [releaseUsn, setReleaseUsn] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [studentsRes, plansRes, dashRes, settingsRes] = await Promise.all([
        fetch("/api/admin/students?status=PENDING"),
        fetch("/api/admin/plans"),
        fetch("/api/admin/dashboard"),
        fetch("/api/admin/settings"),
      ]);
      if (studentsRes.status === 401 || studentsRes.status === 403) {
        router.push("/admin/login");
        return;
      }
      const studentsJson = (await studentsRes.json()) as { students?: PendingStudentItem[] };
      const plansJson = (await plansRes.json()) as { plans?: PlanRecord[] };
      const dashJson = (await dashRes.json()) as DashboardSummaryDto;
      const settingsJson = (await settingsRes.json()) as {
        active?: { defaultPlanType?: PlanType };
      };
      setStudents(studentsJson.students ?? []);
      setPlans(plansJson.plans ?? []);
      if (dashRes.ok) setDashboard(dashJson);
      if (settingsRes.ok && settingsJson.active?.defaultPlanType) {
        setDefaultPlanType(settingsJson.active.defaultPlanType);
      }
    } catch {
      setError("Failed to load approval queue.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadQueue();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const hl = params.get("highlight");
      if (hl) setHighlightedId(hl);
    }
    const onQueueRefresh = () => {
      void loadQueue();
    };
    const onAdminStatus = (e: Event) => {
      const detail = (e as CustomEvent<AdminRuntimeStatus>).detail;
      if (detail) setRuntimeStatus(detail);
    };
    if (typeof window !== "undefined") {
      const initialStatus = (window as unknown as { __messmateAdminStatus?: AdminRuntimeStatus })
        .__messmateAdminStatus;
      if (initialStatus) setRuntimeStatus(initialStatus);
    }
    window.addEventListener("messmate:admin-queue-refresh", onQueueRefresh);
    window.addEventListener("messmate:admin-status", onAdminStatus);
    return () => {
      window.removeEventListener("messmate:admin-queue-refresh", onQueueRefresh);
      window.removeEventListener("messmate:admin-status", onAdminStatus);
    };
  }, [loadQueue]);

  const openApprove = (s: PendingStudentItem) => {
    setSelectedRejectId(null);
    setSelectedApproveId(s.id);
    setApprovePlan(defaultPlanType);
    const matchingPlan = plans.find((p) => p.type === defaultPlanType);
    setApproveAmount(matchingPlan ? paiseToRupeesString(matchingPlan.feePaise) : "3000.00");
    setApproveRef("");
    setApproveStartDate(toIstDateString());
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApproveId) return;
    setError(null);
    setStatusMsg(null);
    const res = await fetch(`/api/admin/students/${selectedApproveId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planType: approvePlan,
        amountPaidRupees: approveAmount,
        paymentMode: approveMode,
        referenceNote: approveRef || undefined,
        startDate: approveStartDate,
      }),
    });
    const json = (await res.json()) as { messId?: string; error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Approval failed.");
      return;
    }
    setStatusMsg(`Approved successfully. Assigned MESS ID: ${json.messId}`);
    setSelectedApproveId(null);
    await loadQueue();
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRejectId) return;
    setError(null);
    setStatusMsg(null);
    const res = await fetch(`/api/admin/students/${selectedRejectId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: rejectReason,
        releaseUsn,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Rejection failed.");
      return;
    }
    setStatusMsg(releaseUsn ? "Student rejected and USN released." : "Student rejected.");
    setSelectedRejectId(null);
    setRejectReason("");
    setReleaseUsn(false);
    await loadQueue();
  };

  const totalExpected = dashboard?.todayCounts.reduce((acc, c) => acc + c.prepCount, 0) ?? 0;
  const totalEffective =
    dashboard?.todayCounts.reduce((acc, c) => acc + c.effectiveServeCount, 0) ?? 0;
  const totalCancelled =
    dashboard?.todayCounts.reduce(
      (acc, c) => acc + (c.cancelledCount ?? 0) + (c.lateCancellations ?? 0),
      0
    ) ?? 0;
  const effectivePct = totalExpected > 0 ? Math.round((totalEffective / totalExpected) * 100) : 100;
  const ringCircumference = 314;
  const ringOffset = ringCircumference - Math.min(1, effectivePct / 100) * ringCircumference;

  const isLiveOk = runtimeStatus?.pollState === "live" && runtimeStatus?.healthOk !== false;
  const isChecking = !runtimeStatus || runtimeStatus.pollState === "checking";

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "student.registered",
          "student.email_verified",
          "student.reapplied",
          "student.approved",
          "student.rejected",
          "student.rejection_reversed",
          "student.suspended",
          "student.unsuspended",
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "guest.booked",
          "guest.served",
          "qr.served",
          "complaint.submitted",
          "complaint.updated",
          "subscription.updated",
          "refund.paid",
        ]}
        onEvent={(evt) => {
          if (
            evt.eventType === "student.registered" ||
            evt.eventType === "student.reapplied"
          ) {
            setHighlightedId(evt.entityId);
            setTimeout(() => setHighlightedId(null), 5000);
          }
          void loadQueue();
        }}
        onResync={() => void loadQueue()}
      />
      <div className="space-y-6">
        {/* Stitch Top Command Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              MessMate Live Operations
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              {dashboard ? `${dashboard.todayIst} (IST) · ` : ""}Pending student verification queue,
              daily meal prep counts, and plan renewals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="admin-live-status-pill"
              title="Reflects real database connectivity and polling freshness"
              className={
                isChecking
                  ? "inline-flex items-center gap-1.5 rounded-full bg-light-surface-container px-3 py-1.5 font-label text-xs font-semibold text-light-on-surface-variant shadow-sm"
                  : isLiveOk
                    ? "inline-flex items-center gap-1.5 rounded-full bg-light-success-container px-3 py-1.5 font-label text-xs font-semibold text-light-on-success-container shadow-sm"
                    : "inline-flex items-center gap-1.5 rounded-full bg-light-warning-container px-3 py-1.5 font-label text-xs font-semibold text-light-on-warning-container shadow-sm"
              }
            >
              <span
                className="relative flex h-2 w-2 items-center justify-center"
                aria-hidden="true"
              >
                {isLiveOk && (
                  <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                )}
                <span
                  className={
                    isChecking
                      ? "relative inline-flex h-2 w-2 rounded-full bg-light-outline"
                      : isLiveOk
                        ? "relative inline-flex h-2 w-2 rounded-full bg-light-success"
                        : "relative inline-flex h-2 w-2 rounded-full bg-light-warning"
                  }
                />
              </span>
              <span>
                {isChecking
                  ? "Connecting..."
                  : isLiveOk
                    ? `Live${runtimeStatus?.istTime ? ` · ${runtimeStatus.istTime}` : ""}`
                    : "Reconnecting"}
              </span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadQueue()}
              className="gap-1.5 bg-light-surface shadow-sm"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </header>

        {!dashboard && loading && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-gutter-md lg:grid-cols-4">
              <div className="h-20 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
              <div className="h-20 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
              <div className="h-20 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
              <div className="h-20 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
            </div>
            <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-3">
              <div className="h-44 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
              <div className="h-44 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
              <div className="h-44 animate-pulse rounded-md border border-light-outline-variant bg-light-surface" />
            </div>
          </div>
        )}

        {dashboard && (
          <>
            {/* Student Registry Summary Strip (Database-Driven) */}
            <section
              aria-label="Student account breakdown"
              className="grid grid-cols-2 gap-gutter-md lg:grid-cols-4"
            >
              <Link
                href="/admin/students"
                className="rounded-md border border-light-outline-variant bg-light-surface p-4 shadow-sm transition-colors hover:bg-light-surface-container/60"
              >
                <p className="font-label text-xs uppercase tracking-wider text-light-on-surface-variant">
                  Total Students
                </p>
                <p
                  data-testid="dashboard-total-students"
                  className="mt-1 font-headline text-2xl font-bold text-light-on-surface tabular-nums"
                >
                  {dashboard.totalStudentsCount ?? 0}
                </p>
              </Link>
              <Link
                href="/admin/students"
                className="rounded-md border border-light-outline-variant bg-light-surface p-4 shadow-sm transition-colors hover:bg-light-surface-container/60"
              >
                <p className="font-label text-xs uppercase tracking-wider text-light-on-surface-variant">
                  Approved Students
                </p>
                <p
                  data-testid="dashboard-approved-students"
                  className="mt-1 font-headline text-2xl font-bold text-light-success tabular-nums"
                >
                  {dashboard.approvedStudentsCount ?? 0}
                </p>
              </Link>
              <a
                href="#approval-queue"
                className="rounded-md border border-light-outline-variant bg-light-surface p-4 shadow-sm transition-colors hover:bg-light-surface-container/60"
              >
                <p className="font-label text-xs uppercase tracking-wider text-light-on-surface-variant">
                  Pending Approval
                </p>
                <p
                  data-testid="dashboard-pending-students"
                  className="mt-1 font-headline text-2xl font-bold text-light-warning tabular-nums"
                >
                  {dashboard.pendingApprovalsCount}
                </p>
              </a>
              <Link
                href="/admin/students"
                className="rounded-md border border-light-outline-variant bg-light-surface p-4 shadow-sm transition-colors hover:bg-light-surface-container/60"
              >
                <p className="font-label text-xs uppercase tracking-wider text-light-on-surface-variant">
                  Rejected Students
                </p>
                <p
                  data-testid="dashboard-rejected-students"
                  className="mt-1 font-headline text-2xl font-bold text-light-error tabular-nums"
                >
                  {dashboard.rejectedStudentsCount ?? 0}
                </p>
              </Link>
            </section>

            {/* Row 1: Mess Pulse Radial + Attention Center + Kitchen Prep */}
            <section className="grid grid-cols-1 gap-gutter-md lg:grid-cols-12 items-stretch">
              {/* Mess Pulse Radial Card (4 cols) */}
              <div className="lg:col-span-4 rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                <div className="flex items-center justify-between">
                  <h2
                    className="font-headline text-headline-sm text-light-on-surface"
                    title="Ratio of today's effective serves to kitchen prep base across Breakfast, Lunch & Dinner"
                  >
                    Mess Pulse
                  </h2>
                  <span className="rounded-full bg-light-success-container px-2.5 py-0.5 font-label text-label-sm text-light-on-success-container tabular-nums">
                    {dashboard.todayIst}
                  </span>
                </div>
                <div className="flex items-center justify-center gap-gutter-lg">
                  <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                    <svg className="h-28 w-28 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                      <circle
                        cx="60"
                        cy="60"
                        r="50"
                        fill="none"
                        stroke="#ECEEF1"
                        strokeWidth="10"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r="50"
                        fill="none"
                        stroke="#15803D"
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="font-headline text-headline-md text-light-on-surface tabular-nums">
                        {effectivePct}%
                      </span>
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Active
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <div
                      className="flex flex-col"
                      title="Eligible students minus pre-cutoff cancellations, plus pre-booked guests & walk-in buffer"
                    >
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Prep Base
                      </span>
                      <span className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                        {totalExpected}
                      </span>
                    </div>
                    <div
                      className="flex flex-col"
                      title="Prep base adjusted for post-cutoff admin changes and recorded walk-ins"
                    >
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Effective Serve
                      </span>
                      <span className="font-headline text-headline-sm text-light-success tabular-nums">
                        {totalEffective}
                      </span>
                    </div>
                    <div
                      className="flex flex-col"
                      title="Total student meal cancellations recorded today (pre-cutoff + admin late-cancels)"
                    >
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Cancelled
                      </span>
                      <span className="font-headline text-headline-sm text-light-primary tabular-nums">
                        {totalCancelled}
                      </span>
                    </div>
                  </div>
                </div>
                <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                  Combined Breakfast, Lunch &amp; Dinner counts
                </span>
              </div>

              {/* Things That Need Your Attention (5 cols) */}
              <div className="lg:col-span-5 rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between border-b border-light-outline-variant pb-gutter-xs">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Things That Need Your Attention
                  </h2>
                  <Badge
                    variant={dashboard.pendingOver24hCount > 0 ? "warning" : "outline"}
                    className="tabular-nums"
                  >
                    {dashboard.pendingApprovalsCount +
                      dashboard.unreadComplaintsCount +
                      dashboard.expiringSoon.length}{" "}
                    Items
                  </Badge>
                </div>

                <div className="flex flex-col gap-gutter-xs">
                  <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-gutter-sm flex items-center justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-light-warning"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-light-on-surface tabular-nums">
                          {dashboard.pendingApprovalsCount} Pending Approvals
                        </span>
                        <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                          {dashboard.pendingOver24hCount > 0
                            ? `${dashboard.pendingOver24hCount} waiting over 24h`
                            : "Student registrations awaiting review below"}
                        </span>
                      </div>
                    </div>
                    <a
                      href="#approval-queue"
                      className="rounded bg-light-primary px-2.5 py-1 font-label text-label-sm text-light-on-primary shrink-0"
                    >
                      Review
                    </a>
                  </div>

                  <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-gutter-sm flex items-center justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-light-error"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-light-on-surface tabular-nums">
                          Unread Complaints: {dashboard.unreadComplaintsCount}
                        </span>
                        <span className="font-label text-label-sm text-light-on-surface-variant">
                          Feedback &amp; hygiene reports from hostel residents
                        </span>
                      </div>
                    </div>
                    <Link
                      href="/admin/complaints"
                      className="rounded border border-light-outline-variant bg-light-surface px-2.5 py-1 font-label text-label-sm text-light-on-surface shrink-0 hover:bg-light-surface-container-low"
                    >
                      Inspect
                    </Link>
                  </div>

                  <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-gutter-sm flex items-center justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-light-primary"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="font-label text-label-md text-light-on-surface tabular-nums">
                          Plans Expiring / Grace / Expired: {dashboard.expiringSoon.length}
                        </span>
                        <span className="font-label text-label-sm text-light-on-surface-variant truncate tabular-nums">
                          {dashboard.expiringSoon.length > 0
                            ? `${dashboard.expiringWithin5DaysCount ?? 0} expiring <=5d · ${dashboard.inGraceCount ?? 0} grace · ${dashboard.expiredPastGraceCount ?? 0} expired`
                            : "All active plans healthy."}
                        </span>
                      </div>
                    </div>
                    <Link
                      href="/admin/students"
                      className="rounded border border-light-outline-variant bg-light-surface px-2.5 py-1 font-label text-label-sm text-light-on-surface shrink-0 hover:bg-light-surface-container-low"
                    >
                      Students
                    </Link>
                  </div>
                </div>
              </div>

              {/* Today's Meal Breakdown (3 cols) */}
              <div className="lg:col-span-3 rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-sm">
                <div className="flex items-center justify-between">
                  <h2 className="font-headline text-headline-sm text-light-on-surface">
                    Today&apos;s Counts
                  </h2>
                  <Link
                    href="/admin/scanner"
                    className="rounded bg-light-primary-soft px-2 py-0.5 font-label text-label-sm text-light-on-primary-soft hover:bg-light-error-container"
                  >
                    Scanner
                  </Link>
                </div>
                <div className="flex flex-col gap-2">
                  {dashboard.todayCounts.map((c) => (
                    <div
                      key={c.mealType}
                      className="rounded border border-light-outline-variant bg-light-surface-subtle p-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-label font-semibold text-light-on-surface">
                        {c.mealType}
                      </span>
                      <span className="font-mono text-light-on-surface-variant tabular-nums">
                        Prep: <strong className="text-light-on-surface">{c.prepCount}</strong> ·
                        Eff: <strong className="text-light-success">{c.effectiveServeCount}</strong>
                      </span>
                    </div>
                  ))}
                </div>
                <Link
                  href="/admin/counts"
                  className="text-center rounded border border-light-outline-variant bg-light-surface-subtle py-1.5 font-label text-label-sm text-light-primary hover:bg-light-primary-soft"
                >
                  Open Meal Management
                </Link>
              </div>
            </section>
          </>
        )}

        <div id="approval-queue" className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div>
            <h2 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface">
              Pending Approval Queue
            </h2>
            <p className="text-sm text-light-on-surface-variant">
              Verify offline Cash/UPI payments before approving. Items older than 24 hours are
              highlighted.
            </p>
          </div>
          <Badge variant="outline" className="tabular-nums">
            {students.length} Pending
          </Badge>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}
        {statusMsg && <Alert variant="success">{statusMsg}</Alert>}

        {loading ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Loading pending applications...
            </CardContent>
          </Card>
        ) : students.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No pending student applications in the queue.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {students.map((s) => (
              <Card
                key={s.id}
                id={`pending-student-${s.id}`}
                className={
                  highlightedId === s.id
                    ? "border-2 border-light-primary bg-light-primary-soft/30"
                    : s.isPendingOver24h
                      ? "border-amber-400 bg-amber-50/40"
                      : undefined
                }
              >
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={s.photoThumbUrl}
                        alt={s.name}
                        className="h-14 w-14 rounded-lg border object-cover"
                      />
                      <div>
                        <CardTitle className="text-base">{s.name}</CardTitle>
                        <CardDescription>
                          USN: <strong>{s.usn ?? "Released"}</strong> &middot; Room {s.roomNumber}{" "}
                          &middot; {s.email}
                        </CardDescription>
                        <p className="text-xs text-muted-foreground">
                          Submitted: {formatIstDateTime(new Date(s.submittedAt))}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {s.isPendingOver24h && <Badge variant="warning">Over 24h</Badge>}
                      <Button size="sm" onClick={() => openApprove(s)}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setSelectedApproveId(null);
                          setSelectedRejectId(s.id);
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                {selectedApproveId === s.id && (
                  <CardContent className="border-t pt-4">
                    <form onSubmit={handleApproveSubmit} className="grid gap-3 sm:grid-cols-5">
                      <div>
                        <Label>Plan</Label>
                        <select
                          required
                          className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                          value={approvePlan}
                          onChange={(e) => {
                            const nextPlan = e.target.value as PlanType;
                            setApprovePlan(nextPlan);
                            const found = plans.find((p) => p.type === nextPlan);
                            if (found) setApproveAmount(paiseToRupeesString(found.feePaise));
                          }}
                        >
                          {plans.map((p) => (
                            <option key={p.id} value={p.type}>
                              {p.type} ({formatInr(p.feePaise)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label>Amount Paid (₹)</Label>
                        <Input
                          className="mt-1"
                          value={approveAmount}
                          onChange={(e) => setApproveAmount(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <Label>Mode</Label>
                        <select
                          required
                          className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                          value={approveMode}
                          onChange={(e) => setApproveMode(e.target.value as PaymentMode)}
                        >
                          <option value={PaymentMode.UPI}>UPI</option>
                          <option value={PaymentMode.CASH}>CASH</option>
                        </select>
                      </div>
                      <div>
                        <Label>Start Date (IST)</Label>
                        <Input
                          className="mt-1"
                          type="date"
                          value={approveStartDate}
                          onChange={(e) => setApproveStartDate(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <Label>Ref Note (Optional)</Label>
                        <Input
                          className="mt-1"
                          placeholder="UPI txn / receipt #"
                          value={approveRef}
                          onChange={(e) => setApproveRef(e.target.value)}
                        />
                      </div>
                      <div className="flex gap-2 sm:col-span-5">
                        <Button type="submit" size="sm">
                          Confirm Approval &amp; Issue MESS ID
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedApproveId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                )}

                {selectedRejectId === s.id && (
                  <CardContent className="border-t pt-4">
                    <form onSubmit={handleRejectSubmit} className="space-y-3">
                      <div>
                        <Label>Mandatory Rejection Reason</Label>
                        <Input
                          className="mt-1"
                          placeholder="e.g., Blurred photo or payment not received"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          required
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={releaseUsn}
                          onChange={(e) => setReleaseUsn(e.target.checked)}
                        />
                        <span>
                          Reject and release USN (allows another registration with this USN)
                        </span>
                      </label>
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" variant="destructive">
                          Confirm Rejection
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedRejectId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    </AdminShell>
  );
}
