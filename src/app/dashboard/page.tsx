"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApprovalStatus, MealType, PlanType, SubscriptionStatus } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { formatInr } from "@/lib/money/paise";
import { formatIstDateTime, formatIstMinutes, nowIst, toIstDateString } from "@/lib/time/ist";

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
  mealType: MealType;
  dishes: string[];
  isMealClosed: boolean;
}

interface TodayMealStatus {
  mealDate: string;
  mealType: MealType;
  cutoffUtc: string;
  isCancelled: boolean;
  refundPaise: number;
}

const PLAN_LABELS: Record<PlanType, string> = {
  MONTHLY: "Full Mess (Monthly · B / L / D)",
  SEMESTER: "Full Mess (Semester · B / L / D)",
  YEAR: "Full Mess (Annual · B / L / D)",
};

function resolveActiveMealWindow(minutesOfDay: number): {
  meal: MealType;
  label: string;
  timing: string;
} {
  if (minutesOfDay >= 450 && minutesOfDay <= 630) {
    return { meal: MealType.BREAKFAST, label: "Breakfast Active", timing: "7:30 – 10:30 AM IST" };
  }
  if (minutesOfDay >= 750 && minutesOfDay <= 900) {
    return { meal: MealType.LUNCH, label: "Lunch Active", timing: "12:30 – 3:00 PM IST" };
  }
  if (minutesOfDay >= 1200 && minutesOfDay <= 1290) {
    return { meal: MealType.DINNER, label: "Dinner Active", timing: "8:00 – 9:30 PM IST" };
  }
  if (minutesOfDay < 750) {
    return { meal: MealType.LUNCH, label: "Next: Lunch", timing: "12:30 – 3:00 PM IST" };
  }
  return { meal: MealType.DINNER, label: "Next: Dinner", timing: "8:00 – 9:30 PM IST" };
}

export default function StudentDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<StudentPortalPayload | null>(null);
  const [todayMenu, setTodayMenu] = useState<TodayMenuMeal[]>([]);
  const [todayStatuses, setTodayStatuses] = useState<TodayMealStatus[]>([]);
  const [activeMenuTab, setActiveMenuTab] = useState<MealType>(MealType.LUNCH);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [lastChecked, setLastChecked] = useState<string>("");

  const [reapplyName, setReapplyName] = useState("");
  const [reapplyUsn, setReapplyUsn] = useState("");
  const [reapplyRoom, setReapplyRoom] = useState("");
  const [reapplyPlan, setReapplyPlan] = useState<PlanType>(PlanType.MONTHLY);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cancellingMeal, setCancellingMeal] = useState<MealType | null>(null);

  const loadProfile = useCallback(async () => {
    setCheckingStatus(true);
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
      setLastChecked(formatIstDateTime(new Date()));

      if (json.approvalStatus === ApprovalStatus.APPROVED) {
        const today = toIstDateString();
        const [menuRes, mealsRes] = await Promise.all([
          fetch("/api/student/menu?days=1"),
          fetch("/api/student/meals?days=1"),
        ]);
        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as { days?: Array<{ meals?: TodayMenuMeal[] }> };
          setTodayMenu(menuJson.days?.[0]?.meals ?? []);
        }
        if (mealsRes.ok) {
          const mealsJson = (await mealsRes.json()) as { meals?: TodayMealStatus[] };
          setTodayStatuses((mealsJson.meals ?? []).filter((m) => m.mealDate === today));
        }
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
      setCheckingStatus(false);
    }
  }, [router]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleToggleMeal = async (mealType: MealType, isCancelled: boolean) => {
    setError(null);
    setStatusMessage(null);
    setCancellingMeal(mealType);
    const today = toIstDateString();
    try {
      const res = await fetch(
        isCancelled ? "/api/student/cancellations/uncancel" : "/api/student/cancellations",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isCancelled ? { mealDate: today, mealType } : { dates: [today], meals: [mealType] }
          ),
        }
      );
      const json = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not update meal status.");
        return;
      }
      setStatusMessage(
        isCancelled
          ? `${mealType} restored for today.`
          : `${mealType} cancelled · saved 1 plate and added refund credit.`
      );
      await loadProfile();
    } finally {
      setCancellingMeal(null);
    }
  };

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
  const isPending = data?.approvalStatus === ApprovalStatus.PENDING;
  const firstName = data?.name.split(" ")[0] ?? "";
  const ist = nowIst();
  const mealWindow = resolveActiveMealWindow(ist.minutesOfDay);
  const statusMap = new Map(todayStatuses.map((m) => [m.mealType, m]));
  const selectedDishes = todayMenu.find((m) => m.mealType === activeMenuTab)?.dishes ?? [];

  return (
    <StudentShell
      approved={isApproved}
      refundBalancePaise={data?.refundBalancePaise}
      mobileBg={isPending ? "/images/pending-mobile-bg.png" : "/images/dashboard-mobile-bg.png"}
      desktopBg={isPending ? "/images/pending-desktop-bg.png" : "/images/dashboard-desktop-bg.png"}
    >
      {loading ? (
        <div className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg text-center font-body text-body-md text-light-on-surface-variant shadow-sm">
          Loading your MessMate status...
        </div>
      ) : error && !data ? (
        <Alert variant="destructive">{error}</Alert>
      ) : data ? (
        <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg">
          {error && <Alert variant="destructive">{error}</Alert>}
          {statusMessage && <Alert variant="success">{statusMessage}</Alert>}

          {/* PENDING APPROVAL (Stitch messmate_pending_approval_mobile / desktop) */}
          {data.approvalStatus === ApprovalStatus.PENDING && (
            <div className="flex flex-col lg:items-center gap-gutter-md lg:gap-gutter-xl my-auto">
              <section className="max-w-2xl w-full lg:mx-auto flex flex-col items-start lg:items-center lg:text-center gap-gutter-xs lg:gap-gutter-sm">
                <span
                  role="status"
                  className="inline-flex items-center gap-gutter-xs px-3 py-1 lg:py-1.5 rounded-full bg-light-warning-container text-light-on-warning-container font-label text-label-md shadow-sm"
                >
                  <span
                    className="relative flex h-2 w-2 items-center justify-center"
                    aria-hidden="true"
                  >
                    <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-warning" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-light-warning" />
                  </span>
                  <span>Awaiting Warden Approval</span>
                </span>

                <span className="sr-only">Application Status: Pending Approval</span>

                <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
                  <span className="mm-word" style={{ ["--mm-i" as string]: 0 }}>
                    Account
                  </span>{" "}
                  <span className="mm-word" style={{ ["--mm-i" as string]: 1 }}>
                    Under
                  </span>{" "}
                  <span className="mm-word-accent-stagger" style={{ ["--mm-i" as string]: 2 }}>
                    Review
                  </span>
                </h1>
                <p className="font-body text-body-md lg:text-body-lg text-light-on-surface max-w-prose text-pretty mm-subtitle-glide">
                  Your email OTP is verified. Complete offline Cash/UPI verification so the hostel
                  warden can activate your MessMate QR pass.
                </p>
              </section>

              <section className="w-full max-w-2xl mx-auto">
                <article className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md animate-surface-enter">
                  <header className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                    <div className="flex items-center gap-gutter-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.photoThumbUrl}
                        alt={`${data.name} registration photo`}
                        className="w-11 h-11 rounded object-cover border border-light-outline-variant shrink-0"
                      />
                      <div className="flex flex-col">
                        <span className="font-headline text-headline-sm text-light-on-surface">
                          {data.name}
                        </span>
                        <span className="font-mono text-mono-md text-light-primary tabular-nums">
                          {data.usn ?? "Pending USN"}
                        </span>
                      </div>
                    </div>
                    <span className="font-label text-label-md px-2.5 lg:px-3 py-1 rounded-full bg-light-surface-container text-light-on-surface-variant">
                      Room {data.roomNumber}
                    </span>
                  </header>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs lg:gap-gutter-sm rounded bg-light-surface-subtle border border-light-outline-variant p-gutter-sm lg:p-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Verified Student Email
                      </span>
                      <span className="font-body text-body-md text-light-on-surface truncate">
                        {data.email}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Selected Meal Plan
                      </span>
                      <span className="font-label text-label-md lg:text-label-lg text-light-on-surface">
                        {PLAN_LABELS[data.preferredPlanType]}
                      </span>
                    </div>
                  </div>

                  {/* 3-Step Approval Timeline */}
                  <ul className="grid grid-cols-1 gap-gutter-sm">
                    <li className="flex items-center justify-between gap-gutter-sm px-3 lg:px-gutter-md py-2 lg:py-2.5 rounded bg-light-surface-subtle border border-light-outline-variant">
                      <div className="flex items-center gap-gutter-sm">
                        <span
                          className="material-symbols-outlined text-body-lg text-light-success"
                          aria-hidden="true"
                        >
                          check_circle
                        </span>
                        <span className="font-label text-label-lg text-light-on-surface">
                          Registration Details Submitted
                        </span>
                      </div>
                      <span className="font-label text-label-md px-2 lg:px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container">
                        Completed
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-gutter-sm px-3 lg:px-gutter-md py-2 lg:py-2.5 rounded bg-light-surface-subtle border border-light-outline-variant">
                      <div className="flex items-center gap-gutter-sm">
                        <span
                          className="material-symbols-outlined text-body-lg text-light-success"
                          aria-hidden="true"
                        >
                          mark_email_read
                        </span>
                        <span className="font-label text-label-lg text-light-on-surface">
                          Student Email OTP Verified
                        </span>
                      </div>
                      <span className="font-label text-label-md px-2 lg:px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container">
                        Verified
                      </span>
                    </li>
                    <li className="flex items-center justify-between gap-gutter-sm px-3 lg:px-gutter-md py-2.5 lg:py-3 rounded bg-light-warning-container border border-light-warning">
                      <div className="flex items-center gap-gutter-sm">
                        <span
                          className="material-symbols-outlined text-body-lg text-light-on-warning-container"
                          aria-hidden="true"
                        >
                          hourglass_top
                        </span>
                        <span className="font-label text-label-lg text-light-on-warning-container">
                          Hostel Warden Approval
                        </span>
                      </div>
                      <span className="font-label text-label-md px-2 lg:px-2.5 py-0.5 rounded-full bg-light-warning text-light-on-warning">
                        In Review
                      </span>
                    </li>
                  </ul>

                  <div className="flex flex-col sm:flex-row items-center justify-between gap-gutter-sm pt-gutter-xs">
                    <button
                      id="btn-refresh-status"
                      type="button"
                      onClick={() => void loadProfile()}
                      disabled={checkingStatus}
                      className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98]"
                    >
                      <span
                        className={`material-symbols-outlined text-body-lg ${
                          checkingStatus ? "animate-spin-icon" : ""
                        }`}
                        aria-hidden="true"
                      >
                        refresh
                      </span>
                      <span>Check Approval Status</span>
                    </button>
                    <span
                      id="last-checked-label"
                      className="font-label text-label-md text-light-on-surface-variant tabular-nums shrink-0"
                    >
                      Last checked: {lastChecked || "Just now"}
                    </span>
                  </div>
                </article>
              </section>
            </div>
          )}

          {/* REJECTED */}
          {data.approvalStatus === ApprovalStatus.REJECTED && (
            <section className="max-w-2xl w-full mx-auto bg-light-surface border border-light-error rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                <h1 className="font-headline text-headline-md text-light-on-surface">
                  Application Rejected
                </h1>
                <span className="px-2.5 py-1 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                  Rejected
                </span>
              </div>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Reason: {data.rejectionReason ?? "No reason provided."}
              </p>
              <form onSubmit={handleReapply} className="grid gap-gutter-sm">
                <div className="grid gap-gutter-sm sm:grid-cols-2">
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rName"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      Full Name
                    </label>
                    <input
                      id="rName"
                      value={reapplyName}
                      onChange={(e) => setReapplyName(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md"
                    />
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rUsn"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      USN
                    </label>
                    <input
                      id="rUsn"
                      value={reapplyUsn}
                      onChange={(e) => setReapplyUsn(e.target.value)}
                      disabled={Boolean(data.usn)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-mono text-mono-md disabled:bg-light-surface-container"
                    />
                  </div>
                </div>
                <div className="grid gap-gutter-sm sm:grid-cols-2">
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rRoom"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      Room Number
                    </label>
                    <input
                      id="rRoom"
                      value={reapplyRoom}
                      onChange={(e) => setReapplyRoom(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md"
                    />
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rPlan"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      Preferred Plan
                    </label>
                    <select
                      id="rPlan"
                      value={reapplyPlan}
                      onChange={(e) => setReapplyPlan(e.target.value as PlanType)}
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md"
                    >
                      <option value={PlanType.MONTHLY}>Monthly</option>
                      <option value={PlanType.SEMESTER}>Semester</option>
                      <option value={PlanType.YEAR}>Year</option>
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center px-gutter-lg py-3 rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition"
                >
                  Re-apply for Approval
                </button>
              </form>
            </section>
          )}

          {/* SUSPENDED */}
          {data.approvalStatus === ApprovalStatus.SUSPENDED && (
            <section className="max-w-2xl w-full mx-auto bg-light-surface border border-light-error rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
              <Alert variant="destructive">
                <strong>Account Suspended:</strong>{" "}
                {data.suspensionReason ?? "Contact the mess administrator."}
              </Alert>
              <p className="font-body text-body-md text-light-on-surface">
                Your earned cancellation refund credit of{" "}
                <strong className="font-mono text-mono-md">
                  {formatInr(data.refundBalancePaise)}
                </strong>{" "}
                is preserved pending admin settlement.
              </p>
            </section>
          )}

          {/* APPROVED DASHBOARD (Stitch messmate_student_dashboard_mobile / desktop) */}
          {data.approvalStatus === ApprovalStatus.APPROVED && (
            <>
              {/* Hero Split: Welcome + Quick QR Pass */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
                {/* Left Hero Summary */}
                <div className="lg:col-span-8 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm lg:gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface">
                        <span className="lg:hidden">Hi, {firstName}</span>
                        <span className="hidden lg:inline">Welcome back, {firstName}</span>
                      </h1>
                      <p className="font-body text-body-md lg:text-body-lg text-light-on-surface-variant">
                        MESS ID{" "}
                        <span className="font-mono text-mono-md text-light-on-surface tabular-nums">
                          {data.messId}
                        </span>{" "}
                        · Room {data.roomNumber} ·{" "}
                        {activeSub ? `${activeSub.planType} Plan` : data.preferredPlanType}
                      </p>
                    </div>

                    <div
                      className={`flex items-center gap-gutter-xs px-gutter-md py-2 rounded-md border ${
                        data.lifecycle.state === "ACTIVE"
                          ? "bg-light-success-container border-light-success text-light-on-success-container"
                          : data.lifecycle.state === "GRACE"
                            ? "bg-light-warning-container border-light-warning text-light-on-warning-container"
                            : "bg-light-error-container border-light-error text-light-on-error-container"
                      }`}
                    >
                      <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                        lunch_dining
                      </span>
                      <div className="flex flex-col">
                        <span className="font-label text-label-lg">{mealWindow.label}</span>
                        <span className="font-label text-label-md tabular-nums">
                          {mealWindow.timing}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Subscription Dates & Counter Identity Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
                    <div className="flex items-center gap-gutter-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.photoThumbUrl}
                        alt={`${data.name} verified profile photo`}
                        className="w-10 h-10 rounded object-cover border border-light-outline-variant shrink-0"
                      />
                      <div className="flex flex-col text-xs">
                        <span className="font-label text-label-md text-light-on-surface">
                          {data.name} · {data.usn}
                        </span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                          {activeSub
                            ? `Valid ${activeSub.startDate} to ${activeSub.endDate} · Cap ${formatInr(data.feePaidCapPaise)}`
                            : "No active subscription"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      <Link
                        href="/guests"
                        className="px-2.5 py-1 rounded bg-light-surface-subtle border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
                      >
                        Guests
                      </Link>
                      <Link
                        href="/notifications"
                        className="px-2.5 py-1 rounded bg-light-surface-subtle border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
                      >
                        Alerts ({data.unreadNotifications})
                      </Link>
                      {(data.lifecycle.state === "GRACE" ||
                        data.lifecycle.state === "EXPIRED" ||
                        (data.lifecycle.daysUntilEnd !== null &&
                          data.lifecycle.daysUntilEnd <= 5)) && (
                        <button
                          type="button"
                          onClick={handleRequestRenewal}
                          disabled={Boolean(data.renewalRequestedAt)}
                          className="px-2.5 py-1 rounded bg-light-warning-container border border-light-warning font-label text-label-md text-light-on-warning-container disabled:opacity-60"
                        >
                          {data.renewalRequestedAt ? "Renewal Requested" : "Request Renewal"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Quick QR Pass Card */}
                <div className="lg:col-span-4 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col items-center justify-between gap-gutter-sm text-center">
                  <div className="w-full flex items-center justify-between">
                    <span className="font-label text-label-lg text-light-on-surface">
                      Live Mess QR
                    </span>
                    <span className="font-label text-label-md px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container">
                      {data.messId}
                    </span>
                  </div>

                  <div className="hidden lg:block p-3 rounded-md bg-light-surface border border-light-outline">
                    <svg
                      className="w-24 h-24 text-charcoal"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-label="MessMate QR Pass"
                    >
                      <path d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm10 0h2v2h-2v-2zm4 0h2v2h-2v-2zm-4 4h2v2h-2v-2zm2-2h2v2h-2v-2zm2 2h2v2h-2v-2zm-6-6h2v2h-2v-2z" />
                    </svg>
                  </div>

                  <Link
                    id="btn-open-qr"
                    href="/qr"
                    className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-3 lg:py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg lg:text-label-md shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98]"
                  >
                    <span
                      className="material-symbols-outlined text-body-lg lg:text-body-md"
                      aria-hidden="true"
                    >
                      qr_code_2
                    </span>
                    <span className="lg:hidden">Show Mess QR Pass</span>
                    <span className="hidden lg:inline">Open Rotating QR Pass</span>
                  </Link>
                </div>
              </section>

              {/* Two-Column Core: Today's Meal Service + Today's Menu Preview */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
                {/* Left: Today's Meal Service */}
                <article className="lg:col-span-7 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                  <header className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <div className="flex items-center gap-gutter-xs">
                      <span
                        className="material-symbols-outlined text-body-lg text-light-primary"
                        aria-hidden="true"
                      >
                        schedule
                      </span>
                      <h2 className="font-headline text-headline-sm text-light-on-surface mm-headline-slide">
                        Today&apos;s Meal Service
                      </h2>
                    </div>
                    <span className="font-mono text-mono-md text-light-on-surface-variant tabular-nums">
                      {formatIstMinutes(ist.minutesOfDay)} IST
                    </span>
                  </header>

                  <div className="grid grid-cols-1 gap-gutter-sm">
                    {[
                      {
                        type: MealType.BREAKFAST,
                        title: "Breakfast · 7:30 – 10:30 AM",
                        icon: "bakery_dining",
                      },
                      {
                        type: MealType.LUNCH,
                        title: "Lunch · 12:30 – 3:00 PM",
                        icon: "lunch_dining",
                      },
                      {
                        type: MealType.DINNER,
                        title: "Dinner · 8:00 – 9:30 PM",
                        icon: "dinner_dining",
                      },
                    ].map((row) => {
                      const mealStatus = statusMap.get(row.type);
                      const isCurrent = mealWindow.meal === row.type;
                      const isCancelled = Boolean(mealStatus?.isCancelled);
                      const canCancel =
                        mealStatus && new Date(mealStatus.cutoffUtc).getTime() > Date.now();
                      return (
                        <div
                          key={row.type}
                          className={`flex items-center justify-between gap-gutter-sm px-3 lg:px-gutter-md py-2.5 rounded border transition ${
                            isCancelled
                              ? "bg-light-warning-container border-light-warning"
                              : isCurrent
                                ? "bg-light-success-container border-light-success"
                                : "bg-light-surface-subtle border-light-outline-variant"
                          }`}
                        >
                          <div className="flex items-center gap-gutter-sm min-w-0">
                            <span
                              className={`material-symbols-outlined text-body-lg ${
                                isCurrent
                                  ? "text-light-on-success-container"
                                  : "text-light-on-surface-variant"
                              }`}
                              aria-hidden="true"
                            >
                              {row.icon}
                            </span>
                            <div className="flex flex-col min-w-0">
                              <span className="font-label text-label-lg text-light-on-surface">
                                {row.title}
                              </span>
                              <span className="font-label text-label-md text-light-on-surface-variant tabular-nums">
                                {isCancelled
                                  ? `Cancelled (+${formatInr(mealStatus?.refundPaise ?? 0)})`
                                  : mealStatus
                                    ? `Cut-off ${formatIstDateTime(new Date(mealStatus.cutoffUtc))}`
                                    : "Scheduled"}
                              </span>
                            </div>
                          </div>

                          {canCancel ? (
                            <button
                              type="button"
                              disabled={cancellingMeal === row.type}
                              onClick={() => void handleToggleMeal(row.type, isCancelled)}
                              className={
                                isCancelled
                                  ? "px-2.5 lg:px-3 py-1 lg:py-1.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-label text-label-md shrink-0"
                                  : "px-2.5 lg:px-3 py-1 lg:py-1.5 rounded bg-light-primary-soft text-light-on-primary-soft font-label text-label-md hover:bg-light-error-container shrink-0"
                              }
                            >
                              {isCancelled ? "Undo" : "Cancel"}
                            </button>
                          ) : (
                            <span className="font-label text-label-sm lg:text-label-md px-2.5 py-0.5 rounded-full bg-light-surface text-light-on-surface shrink-0">
                              {isCancelled ? "Cancelled" : isCurrent ? "Active" : "Closed"}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>

                {/* Right: Today's Menu Preview */}
                <article className="lg:col-span-5 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                  <header className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <h2 className="font-headline text-headline-sm text-light-on-surface mm-headline-slide">
                      Today&apos;s Menu
                    </h2>
                    <div className="inline-flex rounded bg-light-surface-subtle p-0.5 border border-light-outline-variant">
                      {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setActiveMenuTab(m)}
                          className={
                            activeMenuTab === m
                              ? "px-2.5 py-0.5 rounded bg-light-surface text-light-on-surface font-label text-label-sm shadow-sm"
                              : "px-2.5 py-0.5 rounded text-light-on-surface-variant font-label text-label-sm"
                          }
                        >
                          {m.charAt(0) + m.slice(1).toLowerCase()}
                        </button>
                      ))}
                    </div>
                  </header>

                  <ul className="grid grid-cols-1 gap-gutter-xs flex-1">
                    {selectedDishes.length > 0 ? (
                      selectedDishes.map((dish, idx) => (
                        <li
                          key={idx}
                          className="px-3 py-2 rounded bg-light-surface-subtle border border-light-outline-variant font-body text-body-md text-light-on-surface flex items-center justify-between"
                        >
                          <span>{dish}</span>
                          <span className="font-label text-label-sm text-light-success">Veg</span>
                        </li>
                      ))
                    ) : (
                      <li className="px-3 py-4 rounded bg-light-surface-subtle border border-light-outline-variant font-body text-body-md text-light-on-surface-variant text-center">
                        Menu not published yet for this meal.
                      </li>
                    )}
                  </ul>

                  <Link
                    href="/menu"
                    className="inline-flex items-center justify-center gap-gutter-xs px-3 py-2 rounded border border-light-outline-variant bg-light-surface-subtle font-label text-label-md text-light-primary hover:bg-light-surface-container-low"
                  >
                    <span>View Full 7-Day Weekly Menu</span>
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                </article>
              </section>
            </>
          )}
        </div>
      ) : null}
    </StudentShell>
  );
}
