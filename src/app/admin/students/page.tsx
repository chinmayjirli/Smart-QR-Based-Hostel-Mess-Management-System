"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApprovalStatus, PaymentMode, PlanType } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr, paiseToRupeesString } from "@/lib/money/paise";

interface StudentRow {
  id: string;
  name: string;
  email: string;
  usn: string | null;
  releasedUsn: string | null;
  messId: string | null;
  roomNumber: string;
  approvalStatus: ApprovalStatus;
  rejectionReason: string | null;
  suspensionReason: string | null;
  photoThumbUrl: string;
  activeSubscription: {
    id: string;
    planType: PlanType;
    amountPaidPaise: number;
    paymentMode: PaymentMode;
    referenceNote: string | null;
    startDate: string;
    endDate: string;
  } | null;
}

export default function AdminStudentsPage() {
  const router = useRouter();
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(true);

  const [emailModalStudentId, setEmailModalStudentId] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [emailReason, setEmailReason] = useState("");
  const [lostRecovery, setLostRecovery] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");

  const [voidModal, setVoidModal] = useState<{ studentId: string; subId: string } | null>(null);
  const [voidReason, setVoidReason] = useState("");

  const [editModal, setEditModal] = useState<{
    studentId: string;
    subId: string;
    planType: PlanType;
    amount: string;
    mode: PaymentMode;
    startDate: string;
    refNote: string;
  } | null>(null);

  const loadStudents = useCallback(async () => {
    setLoadingStudents(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`/api/admin/students?${params.toString()}`);
      if (res.status === 401 || res.status === 403) {
        router.push("/admin/login");
        return;
      }
      const json = (await res.json()) as { students?: StudentRow[] };
      setStudents(json.students ?? []);
      setPage(1);
    } finally {
      setLoadingStudents(false);
    }
  }, [router, search, statusFilter]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const handleSuspend = async (id: string) => {
    const reason = window.prompt("Enter suspension reason:");
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    const res = await fetch(`/api/admin/students/${id}/suspend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to suspend.");
    setMessage("Student suspended.");
    await loadStudents();
  };

  const handleUnsuspend = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/admin/students/${id}/unsuspend`, { method: "POST" });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to unsuspend.");
    setMessage("Student unsuspended.");
    await loadStudents();
  };

  const handleReverseRejection = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/admin/students/${id}/reverse-rejection`, { method: "POST" });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to reverse rejection.");
    setMessage("Rejection reversed. Student moved back to Pending Queue.");
    await loadStudents();
  };

  const handleRenewPlan = async (s: StudentRow) => {
    const amount = window.prompt("Enter renewal fee paid (₹):", "3000.00");
    if (!amount) return;
    const planType = (
      window.prompt(
        "Plan type (MONTHLY, SEMESTER, YEAR):",
        s.activeSubscription?.planType ?? "MONTHLY"
      ) ?? "MONTHLY"
    )
      .trim()
      .toUpperCase() as PlanType;
    const paymentMode = (window.prompt("Payment mode (UPI or CASH):", "UPI") ?? "UPI")
      .trim()
      .toUpperCase() as PaymentMode;
    setError(null);
    const res = await fetch(`/api/admin/students/${s.id}/renew`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planType, amountPaidRupees: amount, paymentMode }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Renewal failed.");
    setMessage("Plan renewed / extended.");
    await loadStudents();
  };

  const handleMidPlanLeave = async (id: string) => {
    const ref = window.prompt("Enter refund reference note for mid-plan leave:");
    if (!ref || ref.trim().length < 2) return;
    setError(null);
    const res = await fetch(`/api/admin/students/${id}/mid-plan-leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ referenceNote: ref }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Mid-plan leave failed.");
    setMessage("Student account closed with mid-plan leave refund.");
    await loadStudents();
  };

  const handleEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailModalStudentId) return;
    setError(null);
    const res = await fetch(`/api/admin/students/${emailModalStudentId}/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newEmail,
        reason: emailReason,
        isLostEmailRecovery: lostRecovery,
        adminPassword,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Email update failed.");
    setMessage("Student email updated and logged.");
    setEmailModalStudentId(null);
    setAdminPassword("");
    setNewEmail("");
    setEmailReason("");
    await loadStudents();
  };

  const handleVoidApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidModal) return;
    setError(null);
    const res = await fetch(`/api/admin/students/${voidModal.studentId}/void-approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscriptionId: voidModal.subId,
        reason: voidReason,
        newStatus: ApprovalStatus.PENDING,
        adminPassword,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Void failed.");
    setMessage("Approval voided and logged.");
    setVoidModal(null);
    setAdminPassword("");
    setVoidReason("");
    await loadStudents();
  };

  const handleEditApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    setError(null);
    const res = await fetch(`/api/admin/students/${editModal.studentId}/edit-approval`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscriptionId: editModal.subId,
        planType: editModal.planType,
        amountPaidRupees: editModal.amount,
        paymentMode: editModal.mode,
        referenceNote: editModal.refNote || undefined,
        startDate: editModal.startDate,
        adminPassword,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Edit failed.");
    setMessage("Approval subscription updated and logged.");
    setEditModal(null);
    setAdminPassword("");
    await loadStudents();
  };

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
          "subscription.updated",
          "refund.paid",
        ]}
        onEvent={() => void loadStudents()}
        onResync={() => void loadStudents()}
      />
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              Student Management &amp; Recovery
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Search by Name, USN, MESS ID, or Email (phone numbers are encrypted and never
              searchable).
            </p>
          </div>
          <span className="rounded-full bg-light-success-container px-3 py-1 font-label text-xs font-semibold text-light-on-success-container tabular-nums">
            {students.length} Shown
          </span>
        </header>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Input
            className="w-full sm:max-w-xs"
            placeholder="Search name, USN, MESS ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="h-10 w-full sm:w-auto rounded-md border border-input bg-background px-3 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value={ApprovalStatus.PENDING}>Pending</option>
            <option value={ApprovalStatus.APPROVED}>Approved</option>
            <option value={ApprovalStatus.REJECTED}>Rejected</option>
            <option value={ApprovalStatus.SUSPENDED}>Suspended</option>
          </select>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}
        {message && <Alert variant="success">{message}</Alert>}

        <div className="grid gap-4">
          {loadingStudents && students.length === 0 && (
            <div className="space-y-4">
              <div className="h-32 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
              <div className="h-32 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
              <div className="h-32 animate-pulse rounded-lg border border-light-outline-variant bg-light-surface" />
            </div>
          )}
          {students.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => (
            <Card key={s.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={s.photoThumbUrl}
                      alt={s.name}
                      className="h-12 w-12 rounded-lg border object-cover"
                    />
                    <div>
                      <CardTitle className="text-base">
                        {s.name} {s.messId ? `(${s.messId})` : ""}
                      </CardTitle>
                      <CardDescription>
                        USN: {s.usn ?? `Released (${s.releasedUsn ?? "N/A"})`} &middot; Room{" "}
                        {s.roomNumber} &middot; {s.email}
                      </CardDescription>
                      {s.activeSubscription && (
                        <p className="text-xs text-muted-foreground">
                          {s.activeSubscription.planType} &middot;{" "}
                          {formatInr(s.activeSubscription.amountPaidPaise)} (
                          {s.activeSubscription.paymentMode}) &middot;{" "}
                          {s.activeSubscription.startDate} to {s.activeSubscription.endDate}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        s.approvalStatus === ApprovalStatus.APPROVED
                          ? "success"
                          : s.approvalStatus === ApprovalStatus.REJECTED ||
                              s.approvalStatus === ApprovalStatus.SUSPENDED
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {s.approvalStatus}
                    </Badge>
                    {s.approvalStatus === ApprovalStatus.APPROVED && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => handleRenewPlan(s)}>
                          Renew Plan
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleMidPlanLeave(s.id)}
                        >
                          Mid-Plan Leave
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleSuspend(s.id)}>
                          Suspend
                        </Button>
                      </>
                    )}
                    {s.approvalStatus === ApprovalStatus.SUSPENDED && (
                      <Button size="sm" variant="outline" onClick={() => handleUnsuspend(s.id)}>
                        Unsuspend
                      </Button>
                    )}
                    {s.approvalStatus === ApprovalStatus.REJECTED && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleReverseRejection(s.id)}
                      >
                        Reverse Rejection
                      </Button>
                    )}
                    {s.activeSubscription && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setEditModal({
                              studentId: s.id,
                              subId: s.activeSubscription!.id,
                              planType: s.activeSubscription!.planType,
                              amount: paiseToRupeesString(s.activeSubscription!.amountPaidPaise),
                              mode: s.activeSubscription!.paymentMode,
                              startDate: s.activeSubscription!.startDate,
                              refNote: s.activeSubscription!.referenceNote ?? "",
                            })
                          }
                        >
                          Edit Approval
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() =>
                            setVoidModal({ studentId: s.id, subId: s.activeSubscription!.id })
                          }
                        >
                          Void Approval
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEmailModalStudentId(s.id);
                        setNewEmail(s.email);
                      }}
                    >
                      Change / Recover Email
                    </Button>
                  </div>
                </div>
              </CardHeader>

              {emailModalStudentId === s.id && (
                <CardContent className="border-t pt-4">
                  <form onSubmit={handleEmailChange} className="grid gap-3 sm:grid-cols-4">
                    <div>
                      <Label>New Email</Label>
                      <Input
                        type="email"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Label>Reason</Label>
                      <Input
                        placeholder="Lost access / typo"
                        value={emailReason}
                        onChange={(e) => setEmailReason(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Label>Admin Password Re-entry</Label>
                      <Input
                        type="password"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex flex-col justify-end gap-2">
                      <label className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={lostRecovery}
                          onChange={(e) => setLostRecovery(e.target.checked)}
                        />
                        Lost-email recovery
                      </label>
                      <div className="flex gap-2">
                        <Button type="submit" size="sm">
                          Save Email
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setEmailModalStudentId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  </form>
                </CardContent>
              )}

              {voidModal?.studentId === s.id && (
                <CardContent className="border-t pt-4">
                  <form onSubmit={handleVoidApproval} className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <Label>Void Reason</Label>
                      <Input
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Label>Admin Password Re-entry</Label>
                      <Input
                        type="password"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <Button type="submit" size="sm" variant="destructive">
                        Confirm Void
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setVoidModal(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              )}

              {editModal?.studentId === s.id && (
                <CardContent className="border-t pt-4">
                  <form onSubmit={handleEditApproval} className="grid gap-3 sm:grid-cols-5">
                    <div>
                      <Label>Plan</Label>
                      <select
                        className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                        value={editModal.planType}
                        onChange={(e) =>
                          setEditModal({ ...editModal, planType: e.target.value as PlanType })
                        }
                      >
                        <option value={PlanType.MONTHLY}>MONTHLY</option>
                        <option value={PlanType.SEMESTER}>SEMESTER</option>
                        <option value={PlanType.YEAR}>YEAR</option>
                      </select>
                    </div>
                    <div>
                      <Label>Amount (₹)</Label>
                      <Input
                        value={editModal.amount}
                        onChange={(e) => setEditModal({ ...editModal, amount: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <Label>Start Date (IST)</Label>
                      <Input
                        type="date"
                        value={editModal.startDate}
                        onChange={(e) => setEditModal({ ...editModal, startDate: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <Label>Admin Password</Label>
                      <Input
                        type="password"
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        required
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <Button type="submit" size="sm">
                        Save Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEditModal(null)}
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

        {students.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-light-outline-variant bg-light-surface px-4 py-3 text-xs">
            <span className="font-body text-light-on-surface-variant tabular-nums">
              Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, students.length)} of{" "}
              {students.length} students
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="font-label font-semibold tabular-nums">
                Page {page} of {Math.ceil(students.length / PAGE_SIZE)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page >= Math.ceil(students.length / PAGE_SIZE)}
                onClick={() =>
                  setPage((p) => Math.min(Math.ceil(students.length / PAGE_SIZE), p + 1))
                }
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
