"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApprovalStatus, PlanType, SubscriptionStatus } from "@prisma/client";
import {
  Bell,
  CalendarX,
  CheckCircle2,
  Clock,
  QrCode,
  Users,
  Utensils,
  Wallet,
} from "lucide-react";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money/paise";
import { formatIstDateTime } from "@/lib/time/ist";

interface StudentPortalPayload {
  id: string;
  name: string;
  email: string;
  usn: string | null;
  releasedUsn: string | null;
  messId: string | null;
  roomNumber: string;
  preferredPlanType: PlanType;
  approvalStatus: ApprovalStatus;
  rejectionReason: string | null;
  suspensionReason: string | null;
  submittedAt: string;
  renewalRequestedAt: string | null;
  photoThumbUrl: string;
  refundBalancePaise: number;
  feePaidCapPaise: number;
  unreadNotifications: number;
  lifecycle: {
    state: "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";
    daysUntilEnd: number | null;
    graceEndDate: string | null;
    canViewAndEat: boolean;
    canCancel: boolean;
  };
  subscriptions: Array<{
    id: string;
    planType: PlanType;
    amountPaidPaise: number;
    paymentMode: string;
    referenceNote: string | null;
    startDate: string;
    endDate: string;
    graceDays: number;
    status: SubscriptionStatus;
  }>;
}

interface TodayMenuMeal {
  mealType: string;
  dishes: string[];
  isMealClosed: boolean;
}

export default function StudentDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<StudentPortalPayload | null>(null);
  const [todayMenu, setTodayMenu] = useState<TodayMenuMeal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [reapplyName, setReapplyName] = useState("");
  const [reapplyUsn, setReapplyUsn] = useState("");
  const [reapplyRoom, setReapplyRoom] = useState("");
  const [reapplyPlan, setReapplyPlan] = useState<PlanType>(PlanType.MONTHLY);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/student/profile");
      if (res.status === 401 || res.status === 403) {
        router.push("/login");
        return;
      }
      const json = (await res.json()) as StudentPortalPayload & { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to load student status.");
        return;
      }
      setData(json);
      setReapplyName(json.name);
      setReapplyUsn(json.usn ?? json.releasedUsn ?? "");
      setReapplyRoom(json.roomNumber);
      setReapplyPlan(json.preferredPlanType);

      if (json.approvalStatus === ApprovalStatus.APPROVED) {
        fetch("/api/student/menu?days=1")
          .then((r) => (r.ok ? r.json() : null))
          .then((menuJson: { days?: Array<{ meals?: TodayMenuMeal[] }> } | null) => {
            setTodayMenu(menuJson?.days?.[0]?.meals ?? []);
          })
          .catch(() => undefined);
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleReapply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    const res = await fetch("/api/student/reapply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: reapplyName,
        usn: reapplyUsn || undefined,
        roomNumber: reapplyRoom,
        preferredPlanType: reapplyPlan,
      }),
    });
    const json = (await res.json()) as { message?: string; error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Re-application failed.");
      return;
    }
    setStatusMessage(json.message ?? "Re-submitted.");
    await loadProfile();
  };

  const handleRequestRenewal = async () => {
    setError(null);
    const res = await fetch("/api/student/renewal-request", { method: "POST" });
    if (!res.ok) {
      setError("Could not submit renewal request.");
      return;
    }
    setStatusMessage("Renewal request sent to admin. Complete offline payment at the mess office.");
    await loadProfile();
  };

  const activeSub = data?.subscriptions.find((s) => s.status === SubscriptionStatus.ACTIVE);
  const isApproved = data?.approvalStatus === ApprovalStatus.APPROVED;
  const firstName = data?.name.split(" ")[0] ?? "";

  return (
    <StudentShell
      approved={isApproved}
      userLabel={data ? `${data.name}${data.messId ? ` · ${data.messId}` : ""}` : undefined}
    >
      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-light-on-surface-variant">
            Loading your MessMate status...
          </CardContent>
        </Card>
      ) : error && !data ? (
        <Alert variant="destructive">{error}</Alert>
      ) : data ? (
        <div className="space-y-6">
          {error && <Alert variant="destructive">{error}</Alert>}
          {statusMessage && <Alert variant="success">{statusMessage}</Alert>}

          {data.approvalStatus === ApprovalStatus.PENDING && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-xl">Application Status: Pending Approval</CardTitle>
                    <CardDescription>
                      Your registration is awaiting offline Cash/UPI fee verification by the mess
                      admin.
                    </CardDescription>
                  </div>
                  <Badge variant="warning">Pending Verification</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 text-sm">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="flex items-start gap-2.5 rounded-lg border border-light-success/40 bg-light-success-container/60 p-3">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-light-success" />
                    <div>
                      <div className="text-xs font-bold text-light-on-success-container">
                        1. Email OTP Verified
                      </div>
                      <div className="text-xs text-light-on-success-container/80">{data.email}</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-lg border border-light-warning/40 bg-light-warning-container/70 p-3">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-light-warning" />
                    <div>
                      <div className="text-xs font-bold text-light-on-warning-container">
                        2. Admin Fee Check
                      </div>
                      <div className="text-xs text-light-on-warning-container/80">
                        Pay Cash/UPI at mess office
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle p-3">
                    <QrCode className="mt-0.5 h-4 w-4 shrink-0 text-light-on-surface-variant" />
                    <div>
                      <div className="text-xs font-bold text-light-on-surface">
                        3. MESS ID &amp; QR Pass
                      </div>
                      <div className="text-xs text-light-on-surface-variant">
                        Activates upon approval
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-light-outline-variant bg-light-surface-subtle p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={data.photoThumbUrl}
                    alt={`${data.name} registration photo`}
                    className="h-16 w-16 rounded-lg border border-light-outline-variant object-cover"
                  />
                  <div className="space-y-1">
                    <p className="font-semibold text-light-on-surface">
                      {data.name} · <span className="font-mono">{data.usn ?? "—"}</span>
                    </p>
                    <p className="text-xs text-light-on-surface-variant">
                      Room {data.roomNumber} · Preferred Plan: {data.preferredPlanType}
                    </p>
                    <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                      Submitted: {formatIstDateTime(new Date(data.submittedAt))}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {data.approvalStatus === ApprovalStatus.REJECTED && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Application Rejected</CardTitle>
                  <Badge variant="destructive">Rejected</Badge>
                </div>
                <CardDescription>
                  Reason: {data.rejectionReason ?? "No reason provided."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleReapply} className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="rName">Full Name</Label>
                      <Input
                        id="rName"
                        value={reapplyName}
                        onChange={(e) => setReapplyName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rUsn">USN</Label>
                      <Input
                        id="rUsn"
                        value={reapplyUsn}
                        onChange={(e) => setReapplyUsn(e.target.value)}
                        disabled={Boolean(data.usn)}
                        required
                      />
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="rRoom">Room Number</Label>
                      <Input
                        id="rRoom"
                        value={reapplyRoom}
                        onChange={(e) => setReapplyRoom(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rPlan">Preferred Plan</Label>
                      <select
                        id="rPlan"
                        className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                        value={reapplyPlan}
                        onChange={(e) => setReapplyPlan(e.target.value as PlanType)}
                      >
                        <option value={PlanType.MONTHLY}>Monthly</option>
                        <option value={PlanType.SEMESTER}>Semester</option>
                        <option value={PlanType.YEAR}>Year</option>
                      </select>
                    </div>
                  </div>
                  <Button type="submit">Re-apply for Approval</Button>
                </form>
              </CardContent>
            </Card>
          )}

          {data.approvalStatus === ApprovalStatus.SUSPENDED && (
            <div className="space-y-4">
              <Alert variant="destructive">
                <strong>Account Suspended:</strong>{" "}
                {data.suspensionReason ?? "Contact the mess administrator."}
              </Alert>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Accumulated Refund Credit</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  Your earned cancellation refund credit of{" "}
                  <strong className="font-mono">{formatInr(data.refundBalancePaise)}</strong> is
                  preserved pending admin settlement.
                </CardContent>
              </Card>
            </div>
          )}

          {data.approvalStatus === ApprovalStatus.APPROVED && (
            <div className="space-y-6">
              {/* Top Hero Split (MessMate Student Dashboard Desktop/Mobile) */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <Card className="lg:col-span-8">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h1 className="font-display text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
                          Welcome back, {firstName}
                        </h1>
                        <p className="text-sm text-light-on-surface-variant">
                          MESS ID:{" "}
                          <span className="font-mono font-semibold text-light-on-surface tabular-nums">
                            {data.messId}
                          </span>{" "}
                          · USN {data.usn} · Room {data.roomNumber}
                        </p>
                      </div>
                      <Badge
                        variant={
                          data.lifecycle.state === "ACTIVE"
                            ? "success"
                            : data.lifecycle.state === "GRACE"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        Plan: {data.lifecycle.state}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 text-sm">
                    {activeSub ? (
                      <div className="grid gap-3 rounded-xl border border-light-outline-variant bg-light-surface-subtle p-4 sm:grid-cols-3">
                        <div>
                          <span className="text-xs text-light-on-surface-variant">Mess Plan</span>
                          <p className="font-semibold text-light-on-surface">
                            {activeSub.planType} ({activeSub.paymentMode})
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-light-on-surface-variant">Fee Paid</span>
                          <p className="font-mono font-semibold text-light-on-surface tabular-nums">
                            {formatInr(activeSub.amountPaidPaise)}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-light-on-surface-variant">
                            Valid Dates (IST)
                          </span>
                          <p className="font-mono text-xs font-semibold text-light-on-surface tabular-nums">
                            {activeSub.startDate} to {activeSub.endDate}
                          </p>
                          <p className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                            Grace until {data.lifecycle.graceEndDate}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <Alert variant="warning">No active subscription found.</Alert>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-light-success/30 bg-light-success-container/60 p-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-light-success text-light-on-success">
                          <Wallet className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-light-on-success-container">
                            Refund Credit Balance
                          </p>
                          <p className="font-mono text-xl font-bold text-light-on-success-container tabular-nums">
                            {formatInr(data.refundBalancePaise)}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs text-light-on-success-container/80 tabular-nums">
                        Capped at {formatInr(data.feePaidCapPaise)} paid
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Link
                        href="/qr"
                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-light-primary px-4 text-sm font-semibold text-light-on-primary shadow-sm transition hover:bg-light-primary-container"
                      >
                        <QrCode className="h-4 w-4" />
                        Open Meal QR Pass
                      </Link>
                      <Link
                        href="/meals"
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-light-outline-variant bg-light-surface px-4 text-sm font-semibold text-light-on-surface shadow-sm hover:bg-light-surface-container-low"
                      >
                        <CalendarX className="h-4 w-4 text-light-primary" />
                        Menu &amp; Cancellations
                      </Link>
                      <Link
                        href="/guests"
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-light-outline-variant bg-light-surface px-4 text-sm font-semibold text-light-on-surface shadow-sm hover:bg-light-surface-container-low"
                      >
                        <Users className="h-4 w-4 text-light-on-surface-variant" />
                        Book Guests
                      </Link>
                      {(data.lifecycle.state === "GRACE" ||
                        data.lifecycle.state === "EXPIRED" ||
                        (data.lifecycle.daysUntilEnd !== null &&
                          data.lifecycle.daysUntilEnd <= 5)) && (
                        <Button
                          variant="secondary"
                          onClick={handleRequestRenewal}
                          disabled={Boolean(data.renewalRequestedAt)}
                        >
                          {data.renewalRequestedAt ? "Renewal Requested" : "Request Renewal"}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Right Counter Card */}
                <Card className="flex flex-col justify-between lg:col-span-4">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">Counter Identity</CardTitle>
                      <Badge variant="success">Verified</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col items-center justify-between gap-4 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={data.photoThumbUrl}
                      alt={`${data.name} verified profile photo`}
                      className="h-32 w-32 rounded-xl border border-light-outline-variant object-cover shadow-sm"
                    />
                    <div className="space-y-1">
                      <p className="font-mono text-sm font-bold text-light-on-surface">
                        {data.messId}
                      </p>
                      <p className="text-xs text-light-on-surface-variant">
                        Shown on counter scanner at check-in
                      </p>
                    </div>
                    <Link
                      href="/notifications"
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-3 py-2 text-xs font-semibold text-light-primary hover:bg-light-surface-container-low"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      {data.unreadNotifications} unread notification(s)
                    </Link>
                  </CardContent>
                </Card>
              </div>

              {/* Today's Veg Menu Preview */}
              {todayMenu.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Utensils className="h-4 w-4 text-light-primary" />
                        Today&apos;s Pure Vegetarian Menu
                      </CardTitle>
                      <Link
                        href="/meals"
                        className="text-xs font-semibold text-light-primary hover:underline"
                      >
                        Manage 7-Day Meals →
                      </Link>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-3 sm:grid-cols-3">
                      {todayMenu.map((m) => (
                        <div
                          key={m.mealType}
                          className="rounded-xl border border-light-outline-variant bg-light-surface-subtle p-3.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-display text-sm font-bold text-light-on-surface">
                              {m.mealType}
                            </span>
                            {m.isMealClosed && <Badge variant="destructive">Closed</Badge>}
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-light-on-surface-variant">
                            {m.dishes.length > 0 ? m.dishes.join(", ") : "Menu not published yet."}
                          </p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
      ) : null}
    </StudentShell>
  );
}
