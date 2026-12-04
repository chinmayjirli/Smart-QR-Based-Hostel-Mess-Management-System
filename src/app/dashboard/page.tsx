"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApprovalStatus, PlanType, SubscriptionStatus } from "@prisma/client";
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

export default function StudentDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<StudentPortalPayload | null>(null);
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

  return (
    <StudentShell
      approved={isApproved}
      userLabel={data ? `${data.name}${data.messId ? ` (${data.messId})` : ""}` : undefined}
    >
      {loading ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Loading your mess status...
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
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Application Status: Pending Approval</CardTitle>
                  <Badge variant="warning">Pending</Badge>
                </div>
                <CardDescription>
                  Your mess registration is awaiting offline payment verification and admin
                  approval.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  <strong>USN:</strong> {data.usn ?? "—"} &middot; <strong>Room:</strong>{" "}
                  {data.roomNumber}
                </p>
                <p>
                  <strong>Preferred Plan:</strong> {data.preferredPlanType}
                </p>
                <p className="text-muted-foreground">
                  Submitted: {formatIstDateTime(new Date(data.submittedAt))}
                </p>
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
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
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
                  <strong>{formatInr(data.refundBalancePaise)}</strong> is preserved pending admin
                  settlement.
                </CardContent>
              </Card>
            </div>
          )}

          {data.approvalStatus === ApprovalStatus.APPROVED && (
            <>
              <div className="grid gap-6 md:grid-cols-3">
                <Card className="md:col-span-2">
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <CardTitle className="text-xl">{data.name}</CardTitle>
                        <CardDescription>
                          MESS ID: <strong>{data.messId}</strong> &middot; USN: {data.usn} &middot;
                          Room {data.roomNumber}
                        </CardDescription>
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
                      <div className="rounded-lg border bg-muted/30 p-4 space-y-1.5">
                        <p>
                          <strong>Plan:</strong> {activeSub.planType} ({activeSub.paymentMode})
                        </p>
                        <p>
                          <strong>Fee Paid:</strong> {formatInr(activeSub.amountPaidPaise)}
                        </p>
                        <p>
                          <strong>Validity (IST):</strong> {activeSub.startDate} to{" "}
                          {activeSub.endDate} (Grace until {data.lifecycle.graceEndDate})
                        </p>
                      </div>
                    ) : (
                      <Alert variant="warning">No active subscription found.</Alert>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">
                          Refund Credit Balance (End-of-Term)
                        </p>
                        <p className="text-xl font-bold text-emerald-800">
                          {formatInr(data.refundBalancePaise)}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Capped at {formatInr(data.feePaidCapPaise)} paid
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Link
                        href="/qr"
                        className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
                      >
                        Open Meal QR Pass
                      </Link>
                      <Link
                        href="/meals"
                        className="inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium hover:bg-accent"
                      >
                        Menu &amp; Cancellations
                      </Link>
                      <Link
                        href="/guests"
                        className="inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium hover:bg-accent"
                      >
                        Book Guests
                      </Link>
                      {(data.lifecycle.state === "GRACE" ||
                        data.lifecycle.state === "EXPIRED" ||
                        (data.lifecycle.daysUntilEnd !== null &&
                          data.lifecycle.daysUntilEnd <= 5)) && (
                        <Button
                          size="sm"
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

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Counter Photo &amp; Alerts</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={data.photoThumbUrl}
                      alt={`${data.name} verified profile photo`}
                      className="h-36 w-36 rounded-xl border object-cover"
                    />
                    <Link href="/notifications" className="text-xs text-primary hover:underline">
                      {data.unreadNotifications} unread notification(s)
                    </Link>
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </div>
      ) : null}
    </StudentShell>
  );
}
