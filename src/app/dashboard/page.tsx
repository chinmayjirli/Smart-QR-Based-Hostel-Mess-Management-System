"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApprovalStatus, MealType, PlanType, SubscriptionStatus } from "@prisma/client";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, RotateCcw, X } from "lucide-react";
import { StudentShell } from "@/components/layout/student-shell";
import { MealQrAvailabilityCard } from "@/components/qr/meal-qr-availability-card";
import {
  DashboardSkeleton,
  DishVisualThumb,
  HeroFoodArtwork,
  MM_EASE,
  MM_SPRING,
} from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { LiveIstClock } from "@/components/time/live-ist-clock";
import { Alert } from "@/components/ui/alert";
import { formatInr } from "@/lib/money/paise";
import {
  clearAllAccountOfflineData,
  readStudentDashboardSnapshot,
  saveStudentDashboardSnapshot,
} from "@/lib/pwa/offline-cache";
import { formatIstDateTime, toIstDateString, toIstMinutesOfDay } from "@/lib/time/ist";
import {
  DEFAULT_MEAL_WINDOWS,
  buildMealWindowsFromSchedules,
  resolveCurrentMealTarget,
} from "@/lib/time/meal-state";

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
  windowStartUtc?: string;
  windowEndUtc?: string;
  isCancelled: boolean;
  refundPaise: number;
}

const MEAL_ICON_MAP: Record<MealType, string> = {
  BREAKFAST: "bakery_dining",
  LUNCH: "lunch_dining",
  DINNER: "dinner_dining",
};

export default function StudentDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<StudentPortalPayload | null>(null);
  const [todayMenu, setTodayMenu] = useState<TodayMenuMeal[]>([]);
  const [tomorrowMenu, setTomorrowMenu] = useState<TodayMenuMeal[]>([]);
  const [todayStatuses, setTodayStatuses] = useState<TodayMealStatus[]>([]);
  const [activeMenuTab, setActiveMenuTab] = useState<MealType>(() => resolveCurrentMealTarget().meal);
  const [manualMenuOverride, setManualMenuOverride] = useState(false);
  const [mealPeriodNonce, setMealPeriodNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [lastChecked, setLastChecked] = useState<string>("");
  const [offlineSnapshotAt, setOfflineSnapshotAt] = useState<number | null>(null);
  const activeUserIdRef = useRef<string | null>(null);
  const lastSyncedPeriodKeyRef = useRef<string | null>(null);

  const [reapplyName, setReapplyName] = useState("");
  const [reapplyUsn, setReapplyUsn] = useState("");
  const [reapplyRoom, setReapplyRoom] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cancellingMeal, setCancellingMeal] = useState<MealType | null>(null);
  const [qrRefreshKey, setQrRefreshKey] = useState(0);

  const loadProfile = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const today = toIstDateString();
      const [res, menuRes, mealsRes] = await Promise.all([
        fetch("/api/student/profile"),
        fetch("/api/student/menu?days=2"),
        fetch("/api/student/meals?days=2"),
      ]);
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
        setQrRefreshKey((k) => k + 1);
        let loadedTodayMenu: TodayMenuMeal[] = [];
        if (menuRes.ok) {
          const menuJson = (await menuRes.json()) as { days?: Array<{ meals?: TodayMenuMeal[] }> };
          loadedTodayMenu = menuJson.days?.[0]?.meals ?? [];
          setTodayMenu(loadedTodayMenu);
          setTomorrowMenu(menuJson.days?.[1]?.meals ?? []);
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
    if (cancellingMeal) return;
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
          ? `${mealType.charAt(0) + mealType.slice(1).toLowerCase()} restored for today.`
          : `${mealType.charAt(0) + mealType.slice(1).toLowerCase()} cancelled · refund credit updated.`
      );
      await loadProfile();
    } catch {
      setError("Network error while updating meal status.");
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
  const todayIst = toIstDateString();

  const mealWindows = useMemo(
    () => buildMealWindowsFromSchedules(todayStatuses, todayIst),
    [todayIst, todayStatuses]
  );

  // Recompute shared meal target on initial render or whenever IST period/mealWindows change
  const mealWindow = useMemo(() => {
    void mealPeriodNonce;
    return resolveCurrentMealTarget(new Date(), mealWindows);
  }, [mealPeriodNonce, mealWindows]);

  // Auto-select menu tab when entering a new IST meal period, without fighting manual picks
  useEffect(() => {
    if (lastSyncedPeriodKeyRef.current !== mealWindow.periodKey) {
      lastSyncedPeriodKeyRef.current = mealWindow.periodKey;
      setManualMenuOverride(false);
      setActiveMenuTab(mealWindow.meal);
    }
  }, [mealWindow.meal, mealWindow.periodKey]);

  // Auto-dismiss transient confirmation toast cleanly
  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4500);
    return () => clearTimeout(t);
  }, [statusMessage]);

  const statusMap = new Map(todayStatuses.map((m) => [m.mealType, m]));
  const useTomorrowMenuForTab =
    mealWindow.isTomorrow && !manualMenuOverride && activeMenuTab === mealWindow.meal && tomorrowMenu.length > 0;
  const menuSourceForTab = useTomorrowMenuForTab ? tomorrowMenu : todayMenu;
  const selectedMealEntry = menuSourceForTab.find((m) => m.mealType === activeMenuTab);
  const selectedDishes = selectedMealEntry?.dishes ?? [];
  const currentMinutesOfDay = toIstMinutesOfDay(new Date());

  return (
    <StudentShell
      userLabel={data?.id}
      approved={isApproved}
      refundBalancePaise={isOfflineSnapshot ? undefined : data?.refundBalancePaise}
      mobileBg={
        isPending
          ? "/images/backgrounds/campus-courtyard.webp"
          : "/images/backgrounds/dining-hall-sunlit.webp"
      }
      desktopBg={
        isPending
          ? "/images/backgrounds/campus-courtyard.webp"
          : "/images/backgrounds/dining-hall-sunlit.webp"
      }
      tone={isPending ? "subtle" : "balanced"}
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
                            ? { rotate: [0, -6, 6, 0], scale: [1, 1.06, 1] }
                            : undefined
                        }
                        transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                      >
                        {MEAL_ICON_MAP[mealWindow.meal]}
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

                {/* Right Meal-Aware QR Availability Card */}
                <MealQrAvailabilityCard
                  messId={data.messId}
                  studentName={data.name}
                  isOfflineSnapshot={isOfflineSnapshot}
                  refreshKey={qrRefreshKey}
                  targetMealDate={mealWindow.isTomorrow ? mealWindow.mealDate : undefined}
                  targetMealType={mealWindow.meal}
                  periodKey={mealWindow.periodKey}
                />
              </section>

              {/* Two-Column Core: Today's Meal Service + Today's Menu Preview */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
                {/* Left: Today's Meal Service */}
                <article className="lg:col-span-7 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                  <header className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <div className="flex items-center gap-gutter-xs">
                      <span
                        className="material-symbols-outlined text-body-lg text-light-success"
                        aria-hidden="true"
                      >
                        schedule
                      </span>
                      <h2 className="font-headline text-headline-sm text-light-on-surface">
                        Today&apos;s Meal Service
                      </h2>
                    </div>
                    <LiveIstClock
                      mealWindows={mealWindows}
                      onMealPeriodChange={() => setMealPeriodNonce((n) => n + 1)}
                      className="text-mono-md text-light-on-surface-variant"
                    />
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
                      const windowCfg =
                        mealWindows.find((w) => w.mealType === row.type) ??
                        DEFAULT_MEAL_WINDOWS.find((w) => w.mealType === row.type)!;
                      const menuRow = todayMenu.find((m) => m.mealType === row.type);
                      const isClosedByAdmin = Boolean(menuRow?.isMealClosed);
                      const isCurrentActive =
                        mealWindow.isActiveNow && mealWindow.meal === row.type && !isClosedByAdmin;
                      const hasEndedToday = currentMinutesOfDay > windowCfg.endMin;
                      const isCancelled = Boolean(mealStatus?.isCancelled);
                      const canCancel =
                        !isOfflineSnapshot &&
                        !isClosedByAdmin &&
                        mealStatus &&
                        new Date(mealStatus.cutoffUtc).getTime() > Date.now();

                      const rowClass = isCancelled
                        ? "bg-light-warning-container/45 border-light-warning/55"
                        : isCurrentActive
                          ? "bg-light-success-container/35 border-light-success/55"
                          : isClosedByAdmin || hasEndedToday
                            ? "bg-light-surface-container-low/75 border-light-outline-variant text-light-on-surface-variant"
                            : "bg-light-surface-subtle border-light-outline-variant";

                      const statusBadgeLabel = isOfflineSnapshot
                        ? "Offline"
                        : isClosedByAdmin
                          ? "Closed"
                          : isCancelled
                            ? "Cancelled"
                            : isCurrentActive
                              ? "Active"
                              : hasEndedToday
                                ? "Ended"
                                : "Scheduled";

                      return (
                        <div
                          key={row.type}
                          className={`flex flex-col gap-1.5 px-3 lg:px-gutter-md py-2.5 rounded border transition-colors duration-200 ${rowClass}`}
                        >
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <div className="flex items-center gap-gutter-sm min-w-0">
                              <span
                                className={`material-symbols-outlined text-body-lg ${
                                  isCurrentActive && !isCancelled
                                    ? "text-light-success"
                                    : "text-light-on-surface-variant"
                                }`}
                                aria-hidden="true"
                              >
                                {row.icon}
                              </span>
                              <div className="flex flex-col min-w-0">
                                <span className="font-label text-label-lg text-light-on-surface inline-flex items-center gap-1.5 flex-wrap">
                                  <span>{row.title}</span>
                                  {isCurrentActive && !isCancelled && (
                                    <span className="rounded-full bg-light-success-container px-2 py-0.5 text-[11px] font-semibold text-light-on-success-container">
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
                                whileTap={{ scale: 0.96 }}
                                transition={{ duration: 0.16, ease: MM_EASE }}
                                disabled={cancellingMeal === row.type}
                                onClick={() => void handleToggleMeal(row.type, isCancelled)}
                                className={
                                  isCancelled
                                    ? "inline-flex items-center gap-1 px-2.5 lg:px-3 py-1.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-label text-label-sm lg:text-label-md shrink-0 shadow-xs transition hover:bg-light-surface-container-low disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    : "inline-flex items-center gap-1 px-2.5 lg:px-3 py-1.5 rounded bg-light-surface border border-light-outline text-light-on-primary-soft font-label text-label-sm lg:text-label-md hover:bg-light-primary-soft shrink-0 transition disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                <span>{isCancelled ? "Restore Meal" : "Cancel Meal"}</span>
                              </motion.button>
                            ) : (
                              <AnimatePresence mode="popLayout" initial={false}>
                                <motion.span
                                  key={statusBadgeLabel}
                                  initial={{ opacity: 0, scale: 0.92 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.92 }}
                                  transition={{ duration: 0.18, ease: MM_EASE }}
                                  className={`font-label text-label-sm px-2.5 py-0.5 rounded-full shrink-0 border ${
                                    isCancelled
                                      ? "bg-light-warning-container text-light-on-warning-container border-light-warning/40"
                                      : isCurrentActive
                                        ? "bg-light-success-container text-light-on-success-container border-light-success/35"
                                        : "bg-light-surface text-light-on-surface-variant border-light-outline-variant"
                                  }`}
                                >
                                  {statusBadgeLabel}
                                </motion.span>
                              </AnimatePresence>
                            )}
                          </div>

                          {isCurrentActive && !isCancelled && mealWindow.progressPct !== null && (
                            <div
                              className="h-1 w-full overflow-hidden rounded-full bg-light-surface/80"
                              aria-label={`${row.type.toLowerCase()} serving window progress`}
                            >
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${mealWindow.progressPct}%` }}
                                transition={{ duration: 0.6, ease: MM_EASE }}
                                className="h-full rounded-full bg-light-success"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>

                {/* Right: Today's Menu Preview */}
                <article className="lg:col-span-5 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-gutter-xs lg:pb-gutter-sm">
                    <div className="flex items-center gap-2">
                      <h2 className="font-headline text-headline-sm text-light-on-surface">
                        Today&apos;s Menu
                      </h2>
                      {useTomorrowMenuForTab && (
                        <span className="rounded-full bg-light-success-container px-2 py-0.5 font-label text-[10px] font-semibold text-light-on-success-container">
                          Tomorrow
                        </span>
                      )}
                    </div>
                    <div className="inline-flex rounded bg-light-surface-subtle p-0.5 border border-light-outline-variant">
                      {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => {
                        const selected = activeMenuTab === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setManualMenuOverride(true);
                              setActiveMenuTab(m);
                            }}
                            className={`relative min-h-[38px] sm:min-h-0 px-3 py-1 sm:py-0.5 rounded font-label text-label-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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

                  {manualMenuOverride && (
                    <div className="flex items-center justify-between rounded bg-light-surface-subtle border border-light-outline-variant px-2.5 py-1 text-xs">
                      <span className="text-light-on-surface-variant">
                        Showing {activeMenuTab.charAt(0) + activeMenuTab.slice(1).toLowerCase()} manually
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setManualMenuOverride(false);
                          setActiveMenuTab(mealWindow.meal);
                        }}
                        className="inline-flex items-center gap-1 font-label font-semibold text-light-success hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Follow current meal</span>
                      </button>
                    </div>
                  )}

                  <div className="flex-1">
                    <AnimatePresence mode="wait">
                      <motion.ul
                        key={`${activeMenuTab}-${useTomorrowMenuForTab ? "tmrw" : "today"}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: MM_EASE }}
                        className="grid grid-cols-1 gap-gutter-xs"
                      >
                        {selectedDishes.length > 0 ? (
                          selectedDishes.map((dish, idx) => (
                            <motion.li
                              key={`${activeMenuTab}-${dish}`}
                              initial={{ opacity: 0, y: 12 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: idx * 0.04, duration: 0.22, ease: MM_EASE }}
                              className="group px-3 py-2 rounded-md bg-light-surface-subtle border border-light-outline-variant font-body text-body-md text-light-on-surface flex items-center justify-between gap-2.5 transition-shadow hover:shadow-xs hover:bg-light-surface"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <DishVisualThumb dishName={dish} />
                                <span className="truncate font-medium">{dish}</span>
                              </div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-light-success-container px-2 py-0.5 font-label text-label-sm text-light-on-success-container shrink-0">
                                <span className="h-1.5 w-1.5 rounded-full bg-light-success" aria-hidden="true" />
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
                    whileTap={{ scale: 0.96 }}
                    transition={{ duration: 0.16, ease: MM_EASE }}
                  >
                    <Link
                      href="/menu"
                      className="group w-full inline-flex items-center justify-center gap-gutter-xs px-3 py-2 rounded border border-light-outline-variant bg-light-surface-subtle font-label text-label-md text-light-primary hover:bg-light-surface-container-low transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                </article>
              </section>
            </>
          )}
        </div>
      ) : null}

      {/* Accessible Slide-Up Bottom Confirmation Toast (above sticky mobile nav) */}
      <AnimatePresence>
        {statusMessage && (
          <motion.div
            key={`bottom-toast-${statusMessage}`}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.2, ease: MM_EASE }}
            className="fixed bottom-20 md:bottom-6 right-4 z-40 max-w-sm rounded-lg border border-light-success/40 bg-light-surface px-4 py-3 shadow-lg flex items-center gap-2.5"
          >
            <CheckCircle2 className="h-4 w-4 text-light-success shrink-0" aria-hidden="true" />
            <span className="font-body text-xs sm:text-sm text-light-on-surface flex-1">
              {statusMessage}
            </span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setStatusMessage(null)}
              className="text-light-on-surface-variant hover:text-light-on-surface"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </StudentShell>
  );
}
