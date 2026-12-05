"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PaymentMode, PlanType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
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
  preferredPlanType: PlanType;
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
  pendingApprovalsCount: number;
  pendingOver24hCount: number;
  unreadComplaintsCount: number;
  todayCounts: Array<{
    mealType: string;
    prepCount: number;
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
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedApproveId, setSelectedApproveId] = useState<string | null>(null);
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
      const [studentsRes, plansRes, dashRes] = await Promise.all([
        fetch("/api/admin/students?status=PENDING"),
        fetch("/api/admin/plans"),
        fetch("/api/admin/dashboard"),
      ]);
      if (studentsRes.status === 401 || studentsRes.status === 403) {
        router.push("/admin/login");
        return;
      }
      const studentsJson = (await studentsRes.json()) as { students?: PendingStudentItem[] };
      const plansJson = (await plansRes.json()) as { plans?: PlanRecord[] };
      const dashJson = (await dashRes.json()) as DashboardSummaryDto;
      setStudents(studentsJson.students ?? []);
      setPlans(plansJson.plans ?? []);
      if (dashRes.ok) setDashboard(dashJson);
    } catch {
      setError("Failed to load approval queue.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const openApprove = (s: PendingStudentItem) => {
    setSelectedRejectId(null);
    setSelectedApproveId(s.id);
    setApprovePlan(s.preferredPlanType);
    const matchingPlan = plans.find((p) => p.type === s.preferredPlanType);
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

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              MessMate Live Operations
            </h1>
            <p className="text-sm text-light-on-surface-variant">
              Pending student verification queue, daily meal prep counts, and plan renewals.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-light-success-container px-3 py-1.5 text-xs font-semibold text-light-on-success-container shadow-sm">
            <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden="true">
              <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-light-success" />
            </span>
            <span>IST Read-Time Active</span>
          </span>
        </div>

        {dashboard && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Pending Approvals</CardDescription>
                <CardTitle className="flex items-center gap-2 font-mono text-2xl tabular-nums">
                  {dashboard.pendingApprovalsCount}
                  {dashboard.pendingOver24hCount > 0 && (
                    <Badge variant="warning">{dashboard.pendingOver24hCount} &gt;24h</Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-light-on-surface-variant">
                Unread complaints: {dashboard.unreadComplaintsCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Today&apos;s Counts ({dashboard.todayIst})</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-xs">
                {dashboard.todayCounts.map((c) => (
                  <div key={c.mealType} className="flex justify-between">
                    <span>{c.mealType}</span>
                    <strong>
                      Prep: {c.prepCount} (Effective: {c.effectiveServeCount})
                    </strong>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Plans Expiring Soon / Grace</CardDescription>
                <CardTitle className="text-2xl">{dashboard.expiringSoon.length}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs text-muted-foreground">
                {dashboard.expiringSoon.slice(0, 3).map((e) => (
                  <p key={e.studentProfileId}>
                    {e.name} ({e.messId ?? "—"}) &middot; {e.lifecycleState}
                  </p>
                ))}
                {dashboard.expiringSoon.length === 0 && <p>All active plans healthy.</p>}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Pending Approval Queue</h1>
            <p className="text-sm text-muted-foreground">
              Verify offline Cash/UPI payments before approving. Items older than 24 hours are
              highlighted.
            </p>
          </div>
          <Badge variant="outline">{students.length} Pending</Badge>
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
                className={s.isPendingOver24h ? "border-amber-400 bg-amber-50/40" : undefined}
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
                          Preferred: {s.preferredPlanType} &middot; Submitted:{" "}
                          {formatIstDateTime(new Date(s.submittedAt))}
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
