"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApprovalStatus, MealType, PlanType, SubscriptionStatus } from "@prisma/client";
import { AnimatePresence, motion } from "motion/react";
import { StudentShell } from "@/components/layout/student-shell";
import {
  DashboardSkeleton,
  DishVisualThumb,
  HeroFoodArtwork,
  MM_EASE,
  MM_SPRING,
} from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { formatInr } from "@/lib/money/paise";
import {
  clearAllAccountOfflineData,
  readStudentDashboardSnapshot,
  saveStudentDashboardSnapshot,
} from "@/lib/pwa/offline-cache";
import { formatIstDateTime, formatIstMinutes, nowIst, toIstDateString } from "@/lib/time/ist";

interface StudentPortalPayload {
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

function resolveActiveMealWindow(minutesOfDay: number): {
  meal: MealType;
  label: string;
  timing: string;
  isActiveNow: boolean;
  progressPct: number | null;
  icon: string;
} {
  if (minutesOfDay >= 450 && minutesOfDay <= 630) {
    return {
      meal: MealType.BREAKFAST,
      label: "Breakfast Active",
      timing: "7:30 – 10:30 AM IST",
      isActiveNow: true,
      progressPct: Math.min(100, Math.max(0, Math.round(((minutesOfDay - 450) / 180) * 100))),
      icon: "bakery_dining",
    };
  }
  if (minutesOfDay >= 750 && minutesOfDay <= 900) {
    return {
      meal: MealType.LUNCH,
      label: "Lunch Active",
      timing: "12:30 – 3:00 PM IST",
      isActiveNow: true,
      progressPct: Math.min(100, Math.max(0, Math.round(((minutesOfDay - 750) / 150) * 100))),
      icon: "lunch_dining",
    };
  }
  if (minutesOfDay >= 1200 && minutesOfDay <= 1290) {
    return {
      meal: MealType.DINNER,
      label: "Dinner Active",
      timing: "8:00 – 9:30 PM IST",
      isActiveNow: true,
      progressPct: Math.min(100, Math.max(0, Math.round(((minutesOfDay - 1200) / 90) * 100))),
      icon: "dinner_dining",
    };
  }
  if (minutesOfDay < 750) {
    return {
      meal: MealType.LUNCH,
      label: "Next: Lunch",
      timing: "12:30 – 3:00 PM IST",
      isActiveNow: false,
      progressPct: null,
      icon: "lunch_dining",
    };
  }
  return {
    meal: MealType.DINNER,
    label: "Next: Dinner",
    timing: "8:00 – 9:30 PM IST",
    isActiveNow: false,
    progressPct: null,
    icon: "dinner_dining",
  };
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
  const [offlineSnapshotAt, setOfflineSnapshotAt] = useState<number | null>(null);
  const activeUserIdRef = useRef<string | null>(null);

  const [reapplyName, setReapplyName] = useState("");
  const [reapplyUsn, setReapplyUsn] = useState("");
  const [reapplyRoom, setReapplyRoom] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cancellingMeal, setCancellingMeal] = useState<MealType | null>(null);

  const loadProfile = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const res = await fetch("/api/student/profile");
      if (res.status === 401) {
        clearAllAccountOfflineData();
        setOfflineSnapshotAt(null);
        router.push("/login?expired=1");
        return;
      }
      if (res.status === 403) {
        clearAllAccountOfflineData();
        setOfflineSnapshotAt(null);
        router.push("/login");
        return;
      }
      const json = (await res.json()) as StudentPortalPayload & { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to load student status.");
        return;
      }
      if (json.approvalStatus !== ApprovalStatus.APPROVED) {
        clearAllAccountOfflineData();
        setOfflineSnapshotAt(null);
        router.replace("/pending");
        return;
      }

      // Clear any leftover offline snapshot belonging to another account
      readStudentDashboardSnapshot({ expectedUserId: json.id });
      activeUserIdRef.current = json.id;
      setOfflineSnapshotAt(null);
      setError(null);
      setData(json);
      setReapplyName(json.name);
      setReapplyUsn(json.usn ?? json.releasedUsn ?? "");
      setReapplyRoom(json.roomNumber);
      setLastChecked(formatIstDateTime(new Date()));

      if (json.approvalStatus === ApprovalStatus.APPROVED) {
        const today = toIstDateString();
        const [menuRes, mealsRes] = await Promise.all([
          fetch("/api/student/menu?days=1"),
          fetch("/api/student/meals?days=1"),
        ]);
        let loadedTodayMenu: TodayMenuMeal[] = [];
        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as { days?: Array<{ meals?: TodayMenuMeal[] }> };
          loadedTodayMenu = menuJson.days?.[0]?.meals ?? [];
          setTodayMenu(loadedTodayMenu);
        }
        if (mealsRes.ok) {
          const mealsJson = (await mealsRes.json()) as { meals?: TodayMealStatus[] };
          setTodayStatuses((mealsJson.meals ?? []).filter((m) => m.mealDate === today));
        }
        const currentActiveSub =
          json.subscriptions.find((s) => s.status === SubscriptionStatus.ACTIVE) ?? null;
        saveStudentDashboardSnapshot({
          userId: json.id,
          name: json.name,
          messId: json.messId,
          roomNumber: json.roomNumber,
          approvalStatus: json.approvalStatus,
          planType: currentActiveSub?.planType ?? null,
          planStartDate: currentActiveSub?.startDate ?? null,
          planEndDate: currentActiveSub?.endDate ?? null,
          lifecycleState: json.lifecycle.state,
          todayMenu: loadedTodayMenu,
        });
      }
    } catch {
      const snapshot = readStudentDashboardSnapshot({ expectedUserId: activeUserIdRef.current });
      if (snapshot) {
        activeUserIdRef.current = snapshot.userId;
        setOfflineSnapshotAt(snapshot.cachedAt);
        setError(null);
        setTodayMenu(snapshot.todayMenu);
        setTodayStatuses([]);
        setData({
          id: snapshot.userId,
          name: snapshot.name,
          email: "",
          usn: null,
          releasedUsn: null,
          messId: snapshot.messId,
          roomNumber: snapshot.roomNumber,
          approvalStatus: ApprovalStatus.APPROVED,
          rejectionReason: null,
          suspensionReason: null,
          submittedAt: new Date(snapshot.cachedAt).toISOString(),
          renewalRequestedAt: null,
          photoThumbUrl: "",
          refundBalancePaise: 0,
          feePaidCapPaise: 0,
          unreadNotifications: 0,
          lifecycle: {
            state: snapshot.lifecycleState,
            daysUntilEnd: null,
            graceEndDate: null,
            canViewAndEat: false,
            canCancel: false,
          },
          subscriptions:
            snapshot.planType && snapshot.planStartDate && snapshot.planEndDate
              ? [
                  {
                    id: "offline-snapshot",
                    planType: snapshot.planType,
                    amountPaidPaise: 0,
                    paymentMode: "OFFLINE",
                    referenceNote: null,
                    startDate: snapshot.planStartDate,
                    endDate: snapshot.planEndDate,
                    graceDays: 5,
                    status: SubscriptionStatus.ACTIVE,
                  },
                ]
              : [],
        });
      } else {
        setOfflineSnapshotAt(null);
        setError("Network error.");
      }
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
  const isOfflineSnapshot = offlineSnapshotAt !== null;
  const isApproved = data?.approvalStatus === ApprovalStatus.APPROVED;
  const isPending = data?.approvalStatus === ApprovalStatus.PENDING;
  const firstName = data?.name.split(" ")[0] ?? "";
  const ist = nowIst();
  const mealWindow = resolveActiveMealWindow(ist.minutesOfDay);
  const statusMap = new Map(todayStatuses.map((m) => [m.mealType, m]));
  const selectedDishes = todayMenu.find((m) => m.mealType === activeMenuTab)?.dishes ?? [];

  return (
    <StudentShell
      userLabel={data?.id}
      approved={isApproved}
      refundBalancePaise={isOfflineSnapshot ? undefined : data?.refundBalancePaise}
      mobileBg={isPending ? "/images/pending-mobile-bg.png" : "/images/dashboard-mobile-bg.png"}
      desktopBg={isPending ? "/images/pending-desktop-bg.png" : "/images/dashboard-desktop-bg.png"}
    >
      <RealtimeBridge
        events={[
          "student.approved",
          "student.rejected",
          "student.rejection_reversed",
          "student.suspended",
          "student.unsuspended",
          "subscription.updated",
          "menu.daily_updated",
          "menu.template_updated",
          "menu.cycle_updated",
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "qr.served",
          "refund.paid",
          "settings.updated",
        ]}
        onEvent={() => void loadProfile()}
        onResync={() => void loadProfile()}
      />
      {loading ? (
        <DashboardSkeleton />
      ) : error && !data ? (
        <Alert variant="destructive">{error}</Alert>
      ) : data ? (
        <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg">
          {offlineSnapshotAt !== null && (
            <Alert variant="warning">
              Offline mode — showing basic snapshot from{" "}
              <strong className="font-mono">{formatIstDateTime(new Date(offlineSnapshotAt))}</strong>{" "}
              (valid for 24 hours). Live QR passes, cancellations, refund balances, and plan
              eligibility require an internet connection.
            </Alert>
          )}
          <AnimatePresence>
            {error && (
              <motion.div
                key="dash-error"
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.2, ease: MM_EASE }}
              >
                <Alert variant="destructive">{error}</Alert>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {statusMessage && (
              <motion.div
                key={`dash-status-${statusMessage}`}
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.22, ease: MM_EASE }}
              >
                <Alert variant="success">{statusMessage}</Alert>
              </motion.div>
            )}
          </AnimatePresence>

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
                <p className="font-body text-body-md lg:text-body-lg text-light-on-surface max-w-prose mm-subtitle-glide">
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
                        Application Status
                      </span>
                      <span className="font-label text-label-md lg:text-label-lg text-light-on-surface">
                        Awaiting Warden Review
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
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.34, ease: MM_EASE }}
                  className="relative overflow-hidden lg:col-span-8 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md transition-shadow hover:shadow-md"
                >
                  <HeroFoodArtwork />
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-gutter-sm lg:gap-gutter-md">
                    <motion.div
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.36, delay: 0.06, ease: MM_EASE }}
                      className="flex flex-col gap-gutter-xs"
                    >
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
                        {activeSub ? `${activeSub.planType} Plan` : "Active Mess Plan"}
                      </p>
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      whileHover={{ y: -2, scale: 1.02 }}
                      transition={{ duration: 0.28, delay: 0.12, ease: MM_EASE }}
                      className={`relative flex items-center gap-gutter-xs px-gutter-md py-2 rounded-md border shadow-sm ${
                        data.lifecycle.state === "ACTIVE"
                          ? "bg-light-success-container border-light-success text-light-on-success-container"
                          : data.lifecycle.state === "GRACE"
                            ? "bg-light-warning-container border-light-warning text-light-on-warning-container"
                            : "bg-light-error-container border-light-error text-light-on-error-container"
                      }`}
                    >
                      <motion.span
                        className="material-symbols-outlined text-body-lg"
                        aria-hidden="true"
                        animate={
                          mealWindow.isActiveNow
                            ? { rotate: [0, -8, 8, 0], scale: [1, 1.08, 1] }
                            : undefined
                        }
                        transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                      >
                        {mealWindow.icon}
                      </motion.span>
                      <div className="flex flex-col">
                        <span className="inline-flex items-center gap-1.5 font-label text-label-lg">
                          {mealWindow.isActiveNow && (
                            <span
                              className="relative flex h-2 w-2 items-center justify-center"
                              aria-hidden="true"
                            >
                              <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                              <span className="relative inline-flex h-2 w-2 rounded-full bg-light-success" />
                            </span>
                          )}
                          <span>{mealWindow.label}</span>
                        </span>
                        <span className="font-label text-label-md tabular-nums">
                          {mealWindow.timing}
                        </span>
                      </div>
                    </motion.div>
                  </div>

                  {/* Subscription Dates & Counter Identity Bar */}
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.32, delay: 0.14, ease: MM_EASE }}
                    className="relative z-10 flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant"
                  >
                    <div className="flex items-center gap-gutter-sm group">
                      <div className="w-10 h-10 rounded overflow-hidden border border-light-outline-variant shrink-0 bg-light-surface-subtle flex items-center justify-center">
                        {data.photoThumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={data.photoThumbUrl}
                            alt={`${data.name} verified profile photo`}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <span className="font-label text-label-md text-light-primary">
                            {firstName.slice(0, 2).toUpperCase() || "MM"}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col text-xs">
                        <span className="font-label text-label-md text-light-on-surface">
                          {data.usn ? `${data.name} · ${data.usn}` : data.name}
                        </span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                          {activeSub
                            ? isOfflineSnapshot
                              ? `Valid ${activeSub.startDate} to ${activeSub.endDate} · Offline snapshot`
                              : `Valid ${activeSub.startDate} to ${activeSub.endDate} · Cap ${formatInr(data.feePaidCapPaise)}`
                            : "No active subscription"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-gutter-xs">
                      <Link
                        href="/guests"
                        className="px-2.5 py-1 rounded bg-light-surface-subtle border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition duration-150 hover:-translate-y-0.5 active:scale-[0.97]"
                      >
                        Guests
                      </Link>
                      <Link
                        href="/notifications"
                        className="px-2.5 py-1 rounded bg-light-surface-subtle border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition duration-150 hover:-translate-y-0.5 active:scale-[0.97]"
                      >
                        {isOfflineSnapshot ? "Alerts" : `Alerts (${data.unreadNotifications})`}
                      </Link>
                      {!isOfflineSnapshot &&
                        (data.lifecycle.state === "GRACE" ||
                          data.lifecycle.state === "EXPIRED" ||
                          (data.lifecycle.daysUntilEnd !== null &&
                            data.lifecycle.daysUntilEnd <= 5)) && (
                          <motion.button
                            type="button"
                            whileHover={{ y: -1 }}
                            whileTap={{ scale: 0.96 }}
                            onClick={handleRequestRenewal}
                            disabled={Boolean(data.renewalRequestedAt)}
                            className="px-2.5 py-1 rounded bg-light-warning-container border border-light-warning font-label text-label-md text-light-on-warning-container disabled:opacity-60 transition"
                          >
                            {data.renewalRequestedAt ? "Renewal Requested" : "Request Renewal"}
                          </motion.button>
                        )}
                    </div>
                  </motion.div>
                </motion.div>

                {/* Right Quick QR Pass Card */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.34, delay: 0.08, ease: MM_EASE }}
                  className="lg:col-span-4 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col items-center justify-between gap-gutter-sm text-center transition-shadow hover:shadow-md"
                >
                  <div className="w-full flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-on-surface">
                      <span
                        className="relative flex h-2 w-2 items-center justify-center"
                        aria-hidden="true"
                      >
                        {!isOfflineSnapshot && (
                          <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                        )}
                        <span
                          className={`relative inline-flex h-2 w-2 rounded-full ${
                            isOfflineSnapshot ? "bg-light-warning" : "bg-light-success"
                          }`}
                        />
                      </span>
                      <span>{isOfflineSnapshot ? "QR Offline" : "Live Mess QR"}</span>
                    </span>
                    <span className="font-label text-label-md px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container">
                      {data.messId}
                    </span>
                  </div>

                  <div className="hidden lg:block relative p-3 rounded-md bg-light-surface border border-light-outline overflow-hidden group">
                    <span
                      className="pointer-events-none absolute top-1.5 left-1.5 w-2.5 h-2.5 border-t-2 border-l-2 border-light-primary/60 rounded-tl-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-1.5 right-1.5 w-2.5 h-2.5 border-t-2 border-r-2 border-light-primary/60 rounded-tr-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-1.5 left-1.5 w-2.5 h-2.5 border-b-2 border-l-2 border-light-primary/60 rounded-bl-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-1.5 right-1.5 w-2.5 h-2.5 border-b-2 border-r-2 border-light-primary/60 rounded-br-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="mm-qr-card-beam pointer-events-none absolute inset-x-2 top-2 h-0.5 bg-gradient-to-r from-transparent via-light-primary to-transparent"
                      aria-hidden="true"
                    />
                    <svg
                      className="w-24 h-24 text-charcoal transition-transform duration-300 group-hover:scale-105"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-label="MessMate QR Pass"
                    >
                      <path d="M3 3h8v8H3V3zm2 2v4h4V5H5zm8-2h8v8h-8V3zm2 2v4h4V5h-4zM3 13h8v8H3v-8zm2 2v4h4v-4H5zm10 0h2v2h-2v-2zm4 0h2v2h-2v-2zm-4 4h2v2h-2v-2zm2-2h2v2h-2v-2zm2 2h2v2h-2v-2zm-6-6h2v2h-2v-2z" />
                    </svg>
                  </div>

                  <motion.div
                    className="w-full"
                    whileHover={isOfflineSnapshot ? undefined : { scale: 1.015 }}
                    whileTap={isOfflineSnapshot ? undefined : { scale: 0.97 }}
                    transition={MM_SPRING}
                  >
                    {isOfflineSnapshot ? (
                      <button
                        id="btn-open-qr"
                        type="button"
                        disabled
                        className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-3 lg:py-2.5 rounded bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant font-label text-label-lg lg:text-label-md opacity-70 cursor-not-allowed"
                      >
                        <span className="material-symbols-outlined text-body-lg lg:text-body-md" aria-hidden="true">
                          wifi_off
                        </span>
                        <span>QR Pass Requires Internet</span>
                      </button>
                    ) : (
                      <Link
                        id="btn-open-qr"
                        href="/qr"
                        className="group w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-3 lg:py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg lg:text-label-md shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container"
                      >
                        <span
                          className="material-symbols-outlined text-body-lg lg:text-body-md transition-transform duration-200 group-hover:rotate-6"
                          aria-hidden="true"
                        >
                          qr_code_2
                        </span>
                        <span className="lg:hidden">Show Mess QR Pass</span>
                        <span className="hidden lg:inline">Open Rotating QR Pass</span>
                      </Link>
                    )}
                  </motion.div>
                </motion.div>
              </section>

              {/* Two-Column Core: Today's Meal Service + Today's Menu Preview */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
                {/* Left: Today's Meal Service */}
                <motion.article
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.34, delay: 0.14, ease: MM_EASE }}
                  className="lg:col-span-7 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md"
                >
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
                    ].map((row, idx) => {
                      const mealStatus = statusMap.get(row.type);
                      const isCurrent = mealWindow.meal === row.type;
                      const showLiveTimeline =
                        isCurrent && mealWindow.isActiveNow && mealWindow.progressPct !== null;
                      const isCancelled = Boolean(mealStatus?.isCancelled);
                      const canCancel =
                        !isOfflineSnapshot &&
                        mealStatus &&
                        new Date(mealStatus.cutoffUtc).getTime() > Date.now();
                      return (
                        <motion.div
                          key={row.type}
                          layout
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          whileHover={{ y: -2 }}
                          transition={{
                            layout: { duration: 0.24, ease: MM_EASE },
                            duration: 0.28,
                            delay: 0.18 + idx * 0.06,
                            ease: MM_EASE,
                          }}
                          className={`flex flex-col gap-1.5 px-3 lg:px-gutter-md py-2.5 rounded border transition-colors duration-200 hover:shadow-sm ${
                            isCancelled
                              ? "bg-light-warning-container border-light-warning"
                              : isCurrent
                                ? "bg-light-success-container border-light-success"
                                : "bg-light-surface-subtle border-light-outline-variant"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <div className="flex items-center gap-gutter-sm min-w-0">
                              <motion.span
                                className={`material-symbols-outlined text-body-lg ${
                                  isCurrent
                                    ? "text-light-on-success-container"
                                    : "text-light-on-surface-variant"
                                }`}
                                aria-hidden="true"
                                animate={
                                  showLiveTimeline && !isCancelled
                                    ? { scale: [1, 1.1, 1] }
                                    : undefined
                                }
                                transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                              >
                                {row.icon}
                              </motion.span>
                              <div className="flex flex-col min-w-0">
                                <span className="font-label text-label-lg text-light-on-surface inline-flex items-center gap-1.5">
                                  <span>{row.title}</span>
                                  {showLiveTimeline && !isCancelled && (
                                    <span className="text-[11px] font-semibold text-light-success">
                                      • Live
                                    </span>
                                  )}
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
                              <motion.button
                                type="button"
                                whileHover={{ scale: 1.03 }}
                                whileTap={{ scale: 0.95 }}
                                disabled={cancellingMeal === row.type}
                                onClick={() => void handleToggleMeal(row.type, isCancelled)}
                                className={
                                  isCancelled
                                    ? "inline-flex items-center gap-1 px-2.5 lg:px-3 py-1 lg:py-1.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-label text-label-md shrink-0 shadow-xs transition"
                                    : "inline-flex items-center gap-1 px-2.5 lg:px-3 py-1 lg:py-1.5 rounded bg-light-primary-soft text-light-on-primary-soft font-label text-label-md hover:bg-light-error-container shrink-0 transition"
                                }
                              >
                                {cancellingMeal === row.type && (
                                  <span
                                    className="material-symbols-outlined text-body-md animate-spin-icon"
                                    aria-hidden="true"
                                  >
                                    progress_activity
                                  </span>
                                )}
                                <span>{isCancelled ? "Undo" : "Cancel"}</span>
                              </motion.button>
                            ) : (
                              <span className="font-label text-label-sm lg:text-label-md px-2.5 py-0.5 rounded-full bg-light-surface text-light-on-surface shrink-0">
                                {isOfflineSnapshot
                                  ? "Offline"
                                  : isCancelled
                                    ? "Cancelled"
                                    : showLiveTimeline
                                      ? "Active"
                                      : "Closed"}
                              </span>
                            )}
                          </div>

                          {showLiveTimeline && !isCancelled && (
                            <div
                              className="h-1 w-full overflow-hidden rounded-full bg-light-surface/70"
                              aria-label={`${row.type.toLowerCase()} serving window progress`}
                            >
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${mealWindow.progressPct}%` }}
                                transition={{ duration: 0.8, ease: MM_EASE }}
                                className="h-full rounded-full bg-light-success"
                              />
                            </div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                </motion.article>

                {/* Right: Today's Menu Preview */}
                <motion.article
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.34, delay: 0.2, ease: MM_EASE }}
                  className="lg:col-span-5 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md"
                >
                  <header className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <h2 className="font-headline text-headline-sm text-light-on-surface mm-headline-slide">
                      Today&apos;s Menu
                    </h2>
                    <div className="inline-flex rounded bg-light-surface-subtle p-0.5 border border-light-outline-variant">
                      {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => {
                        const selected = activeMenuTab === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setActiveMenuTab(m)}
                            className={`relative px-2.5 py-0.5 rounded font-label text-label-sm transition-colors duration-200 ${
                              selected
                                ? "text-light-on-surface"
                                : "text-light-on-surface-variant hover:text-light-on-surface"
                            }`}
                          >
                            {selected && (
                              <motion.span
                                layoutId="dashboard-menu-tab-pill"
                                transition={MM_SPRING}
                                className="absolute inset-0 rounded bg-light-surface shadow-sm"
                                aria-hidden="true"
                              />
                            )}
                            <span className="relative z-10">
                              {m.charAt(0) + m.slice(1).toLowerCase()}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </header>

                  <div className="flex-1">
                    <AnimatePresence mode="wait">
                      <motion.ul
                        key={activeMenuTab}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: MM_EASE }}
                        className="grid grid-cols-1 gap-gutter-xs"
                      >
                        {selectedDishes.length > 0 ? (
                          selectedDishes.map((dish, idx) => (
                            <motion.li
                              key={`${activeMenuTab}-${dish}`}
                              initial={{ opacity: 0, x: -6 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: idx * 0.04, duration: 0.2, ease: MM_EASE }}
                              whileHover={{ x: 2, y: -1 }}
                              className="group px-3 py-2 rounded bg-light-surface-subtle border border-light-outline-variant font-body text-body-md text-light-on-surface flex items-center justify-between gap-2 transition-shadow hover:shadow-xs hover:bg-light-surface"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <DishVisualThumb dishName={dish} />
                                <span className="truncate">{dish}</span>
                              </div>
                              <span className="font-label text-label-sm text-light-success shrink-0">
                                Veg
                              </span>
                            </motion.li>
                          ))
                        ) : (
                          <li className="px-3 py-4 rounded bg-light-surface-subtle border border-light-outline-variant font-body text-body-md text-light-on-surface-variant text-center">
                            Menu not published yet for this meal.
                          </li>
                        )}
                      </motion.ul>
                    </AnimatePresence>
                  </div>

                  <motion.div
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.985 }}
                    transition={MM_SPRING}
                  >
                    <Link
                      href="/menu"
                      className="group w-full inline-flex items-center justify-center gap-gutter-xs px-3 py-2 rounded border border-light-outline-variant bg-light-surface-subtle font-label text-label-md text-light-primary hover:bg-light-surface-container-low transition"
                    >
                      <span>View Full 14-Day Rotating Menu</span>
                      <span
                        className="material-symbols-outlined text-body-md transition-transform duration-200 group-hover:translate-x-1"
                        aria-hidden="true"
                      >
                        arrow_forward
                      </span>
                    </Link>
                  </motion.div>
                </motion.article>
              </section>
            </>
          )}
        </div>
      ) : null}
    </StudentShell>
  );
}
