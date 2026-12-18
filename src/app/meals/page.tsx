"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Home,
  PiggyBank,
  Sun,
  X,
} from "lucide-react";
import { StudentShell } from "@/components/layout/student-shell";
import { CalendarRangePanel } from "@/components/meals/calendar-range-panel";
import { MealCard } from "@/components/meals/meal-card";
import { RateTodayMealPanel } from "@/components/meals/rate-meal-card";
import {
  CancelConfirmationSheet,
  MealsSummaryBar,
  UndoBatchToast,
} from "@/components/meals/summary-bar-and-sheet";
import {
  type CancelledSlotOutcome,
  type ExplicitMealSlot,
  type FailedSlotOutcome,
  type HydratedMealSlot,
  MEAL_LABELS,
  MEAL_ORDER,
  type MealsWorkspaceMeta,
  type MenuDayDto,
  type UpcomingMealDto,
  type ViewMode,
  computeCutoffBadge,
  enumerateIstDateRange,
  formatIstShortDate,
  getUpcomingWeekendRangeIst,
  makeSlotKey,
  shouldConfirmBeforeSwipeCancel,
} from "@/components/meals/types";
import { MM_EASE, MM_SPRING } from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { computeCappedRefundAddition, computeSequentialCappedRefund, formatInr } from "@/lib/money/paise";
import { addIstDays, toIstDateString } from "@/lib/time/ist";

const EMPTY_META: MealsWorkspaceMeta = {
  todayIst: "",
  serverTimeMs: 0,
  refundPerMealPaise: 4000,
  refundBalancePaise: 0,
  feePaidCapPaise: 0,
  platesSavedThisMonth: 0,
  cutoffMinutesBefore: 240,
  canCancelPlan: true,
  demoBypassCutoff: false,
};

export default function StudentMealsPage() {
  const reducedMotion = useReducedMotion();
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [menuDays, setMenuDays] = useState<MenuDayDto[]>([]);
  const [upcomingMeals, setUpcomingMeals] = useState<UpcomingMealDto[]>([]);
  const [meta, setMeta] = useState<MealsWorkspaceMeta>(() => ({
    ...EMPTY_META,
    todayIst: toIstDateString(),
    serverTimeMs: Date.now(),
  }));
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Explicit selected slot keys (NEVER pre-selected in 1 Day / 1 Week)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [activeShortcut, setActiveShortcut] = useState<"tomorrow" | "weekend" | "home" | null>(null);

  // Calendar state (30 days ahead IST)
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(null);
  const [rangeMealsShown, setRangeMealsShown] = useState(false);

  // Confirm sheet & gesture state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [overrideSheetSlots, setOverrideSheetSlots] = useState<HydratedMealSlot[] | null>(null);
  const [swipeUrgentPrompt, setSwipeUrgentPrompt] = useState(false);

  // Action feedback, double-submit protection, partial errors & scoped "Undo all" batch
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [failedSlots, setFailedSlots] = useState<FailedSlotOutcome[]>([]);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [lastBatchCancelled, setLastBatchCancelled] = useState<CancelledSlotOutcome[]>([]);

  const loadData = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setLoadError(null);
    try {
      const [menuRes, mealsRes] = await Promise.all([
        fetch("/api/student/menu?days=31", { cache: "no-store" }),
        fetch("/api/student/meals?days=31", { cache: "no-store" }),
      ]);
      if (!menuRes.ok || !mealsRes.ok) {
        const failedRes = !menuRes.ok ? menuRes : mealsRes;
        const errJson = (await failedRes.json().catch(() => ({}))) as {
          error?: { message: string };
        };
        setLoadError(errJson.error?.message ?? "Unable to load meal schedule right now.");
        return;
      }

      const menuJson = (await menuRes.json()) as { days?: MenuDayDto[] };
      const mealsJson = (await mealsRes.json()) as {
        meals?: UpcomingMealDto[];
        meta?: MealsWorkspaceMeta;
      };

      setMenuDays(menuJson.days ?? []);
      setUpcomingMeals(mealsJson.meals ?? []);
      if (mealsJson.meta) {
        setMeta(mealsJson.meta);
        const offset = mealsJson.meta.serverTimeMs - Date.now();
        setServerOffsetMs(offset);
        setNowMs(Date.now() + offset);
      }
    } catch {
      setLoadError("Network error while loading your meal schedule.");
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // 15-second live ticker so countdown rings stay responsive without causing heavy re-renders
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 15_000);
    return () => clearInterval(timer);
  }, [serverOffsetMs]);

  const todayIst = meta.todayIst || toIstDateString(new Date(nowMs));

  const hydratedSlots = useMemo(() => {
    const menuMap = new Map<string, MenuDayDto["meals"][number]>();
    for (const day of menuDays) {
      for (const meal of day.meals) {
        menuMap.set(makeSlotKey(day.mealDate, meal.mealType), meal);
      }
    }

    const list: HydratedMealSlot[] = [];
    for (const u of upcomingMeals) {
      const key = makeSlotKey(u.mealDate, u.mealType);
      const menuMeal = menuMap.get(key);
      const isMealClosed = Boolean(u.isMealClosed || menuMeal?.isMealClosed);
      const closedReason = u.closedReason ?? menuMeal?.closedReason ?? null;
      const planCoversDate = u.planCoversDate ?? meta.canCancelPlan;
      const badge = computeCutoffBadge(u.cutoffUtc, nowMs, meta.demoBypassCutoff);
      const isOpen = !u.isCancelled && !isMealClosed && !badge.isExpired && planCoversDate;

      list.push({
        key,
        mealDate: u.mealDate,
        mealType: u.mealType,
        dishes: menuMeal?.dishes ?? [],
        isPublished: menuMeal?.isPublished ?? false,
        isMealClosed,
        closedReason,
        isCancelled: u.isCancelled,
        refundPaise: u.refundPaise,
        estimatedRefundPaise: u.estimatedRefundPaise ?? meta.refundPerMealPaise,
        planCoversDate,
        cutoffUtc: u.cutoffUtc,
        windowStartUtc: u.windowStartUtc ?? null,
        remainingMs: badge.remainingMs,
        isCutoffPassed: badge.isExpired,
        isLastHour: badge.isLastHour,
        isOpen,
      });
    }
    return list;
  }, [
    menuDays,
    meta.canCancelPlan,
    meta.demoBypassCutoff,
    meta.refundPerMealPaise,
    nowMs,
    upcomingMeals,
  ]);

  const slotMap = useMemo(() => {
    const map = new Map<string, HydratedMealSlot>();
    for (const slot of hydratedSlots) {
      map.set(slot.key, slot);
    }
    return map;
  }, [hydratedSlots]);

  // Prune any selected slot that has since closed or been cancelled
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (slotMap.get(k)?.isOpen) {
          next.add(k);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [slotMap]);

  const selectedSlotsList = useMemo(() => {
    return Array.from(selectedKeys)
      .map((k) => slotMap.get(k))
      .filter((s): s is HydratedMealSlot => Boolean(s && s.isOpen))
      .sort((a, b) =>
        a.mealDate !== b.mealDate
          ? a.mealDate.localeCompare(b.mealDate)
          : MEAL_ORDER.indexOf(a.mealType) - MEAL_ORDER.indexOf(b.mealType)
      );
  }, [selectedKeys, slotMap]);

  const sheetTargetSlots = overrideSheetSlots ?? selectedSlotsList;

  const summaryRefundCalc = useMemo(() => {
    return computeSequentialCappedRefund({
      currentBalancePaise: meta.refundBalancePaise,
      feePaidCapPaise: meta.feePaidCapPaise,
      perSlotEstimatedRefundPaise: selectedSlotsList.map((s) => s.estimatedRefundPaise),
    });
  }, [meta.feePaidCapPaise, meta.refundBalancePaise, selectedSlotsList]);

  const sheetRefundCalc = useMemo(() => {
    return computeSequentialCappedRefund({
      currentBalancePaise: meta.refundBalancePaise,
      feePaidCapPaise: meta.feePaidCapPaise,
      perSlotEstimatedRefundPaise: sheetTargetSlots.map((s) => s.estimatedRefundPaise),
    });
  }, [meta.feePaidCapPaise, meta.refundBalancePaise, sheetTargetSlots]);

  const previewCardCreditMap = useMemo(() => {
    const map = new Map<string, number>();
    selectedSlotsList.forEach((slot, idx) => {
      map.set(slot.key, summaryRefundCalc.perSlotCreditsPaise[idx] ?? 0);
    });
    const usedBalance = meta.refundBalancePaise + summaryRefundCalc.totalRefundPaise;
    for (const slot of hydratedSlots) {
      if (!slot.isOpen || map.has(slot.key)) continue;
      map.set(
        slot.key,
        computeCappedRefundAddition(
          usedBalance,
          slot.estimatedRefundPaise,
          meta.feePaidCapPaise
        )
      );
    }
    return map;
  }, [
    hydratedSlots,
    meta.feePaidCapPaise,
    meta.refundBalancePaise,
    selectedSlotsList,
    summaryRefundCalc.perSlotCreditsPaise,
    summaryRefundCalc.totalRefundPaise,
  ]);

  const toggleSlotSelection = useCallback((slot: HydratedMealSlot) => {
    if (!slot.isOpen) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(slot.key)) next.delete(slot.key);
      else next.add(slot.key);
      return next;
    });
  }, []);

  const handleModeSwitch = (mode: ViewMode) => {
    setViewMode(mode);
    setActiveShortcut(null);
    setErrorBanner(null);
    setFailedSlots([]);
    if (mode !== "calendar") {
      // Requirement: In 1 Day and 1 Week, nothing is pre-selected
      setSelectedKeys(new Set());
      setRangeMealsShown(false);
    }
  };

  const handleQuickChip = (chip: "tomorrow" | "weekend" | "home") => {
    setErrorBanner(null);
    setFailedSlots([]);
    setActiveShortcut(chip);

    if (chip === "home") {
      setViewMode("calendar");
      setRangeMealsShown(false);
      setSelectedKeys(new Set());
      return;
    }

    const targetDates =
      chip === "tomorrow"
        ? [addIstDays(todayIst, 1)]
        : (() => {
            const wk = getUpcomingWeekendRangeIst(todayIst);
            return enumerateIstDateRange(wk.start, wk.end, 7);
          })();

    if (viewMode === "calendar") {
      const start = targetDates[0]!;
      const end = targetDates[targetDates.length - 1]!;
      setRangeStart(start);
      setRangeEnd(end);
      setRangeMealsShown(false);
      return;
    }

    setViewMode("week");
    const nextKeys = new Set<string>();
    for (const d of targetDates) {
      for (const m of MEAL_ORDER) {
        const slot = slotMap.get(makeSlotKey(d, m));
        if (slot?.isOpen) nextKeys.add(slot.key);
      }
    }
    setSelectedKeys(nextKeys);
  };

  const handleCalendarShowMeals = () => {
    if (!rangeStart) return;
    const effectiveEnd = rangeEnd ?? rangeStart;
    const dates = enumerateIstDateRange(rangeStart, effectiveEnd, 31);
    const nextKeys = new Set<string>();
    for (const d of dates) {
      for (const m of MEAL_ORDER) {
        const slot = slotMap.get(makeSlotKey(d, m));
        if (slot?.isOpen) nextKeys.add(slot.key);
      }
    }
    setSelectedKeys(nextKeys);
    setRangeMealsShown(true);
  };

  const executeExplicitCancellation = async (slotsToSend: HydratedMealSlot[]) => {
    if (submitLockRef.current || slotsToSend.length === 0) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setErrorBanner(null);
    setInfoMessage(null);
    setFailedSlots([]);

    const payloadSlots: ExplicitMealSlot[] = slotsToSend.map((s) => ({
      mealDate: s.mealDate,
      mealType: s.mealType,
    }));

    try {
      const res = await fetch("/api/student/cancellations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slots: payloadSlots, partialOk: true }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        cancelled?: CancelledSlotOutcome[];
        alreadyCancelled?: CancelledSlotOutcome[];
        failed?: FailedSlotOutcome[];
        refundBalancePaise?: number;
        feePaidCapPaise?: number;
        platesSavedThisMonth?: number;
        error?: { message: string };
      };

      const cancelledNow = json.cancelled ?? [];
      const failedNow = json.failed ?? [];
      const alreadyNow = json.alreadyCancelled ?? [];

      if (failedNow.length > 0) {
        setFailedSlots(failedNow);
      }

      if (!res.ok && cancelledNow.length === 0 && alreadyNow.length === 0) {
        setErrorBanner(json.error?.message ?? "Could not cancel selected meals.");
        setConfirmOpen(false);
        setOverrideSheetSlots(null);
        setSwipeUrgentPrompt(false);
        await loadData({ silent: true });
        return;
      }

      if (typeof json.refundBalancePaise === "number") {
        setMeta((prev) => ({
          ...prev,
          refundBalancePaise: json.refundBalancePaise ?? prev.refundBalancePaise,
          feePaidCapPaise: json.feePaidCapPaise ?? prev.feePaidCapPaise,
          platesSavedThisMonth: json.platesSavedThisMonth ?? prev.platesSavedThisMonth,
        }));
      }

      if (cancelledNow.length > 0) {
        // Track ONLY meals cancelled in this latest action for "Undo all"
        setLastBatchCancelled(cancelledNow);
      } else if (alreadyNow.length > 0) {
        setInfoMessage(
          "Those selected meal slot(s) were already cancelled — no duplicate credit was added."
        );
      }

      // Remove only succeeded/already-cancelled slots from selection, keep failed unchecked or visible
      const doneKeys = new Set(
        [...cancelledNow, ...alreadyNow].map((s) => makeSlotKey(s.mealDate, s.mealType))
      );
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const k of doneKeys) next.delete(k);
        for (const f of failedNow) next.delete(makeSlotKey(f.mealDate, f.mealType));
        return next;
      });

      setConfirmOpen(false);
      setOverrideSheetSlots(null);
      setSwipeUrgentPrompt(false);
      await loadData({ silent: true });
    } catch {
      setErrorBanner("Network error while cancelling meals. Your selection is preserved.");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSwipeCancelAttempt = (slot: HydratedMealSlot) => {
    if (submitLockRef.current || submitting || !slot.isOpen) return;
    // Requirement 5: Ask for confirmation if less than 1 hour is left before cut-off
    if (shouldConfirmBeforeSwipeCancel(slot.remainingMs) || slot.isLastHour) {
      setOverrideSheetSlots([slot]);
      setSwipeUrgentPrompt(true);
      setConfirmOpen(true);
      return;
    }
    void executeExplicitCancellation([slot]);
  };

  const handleUndoSingle = async (slot: HydratedMealSlot) => {
    if (submitLockRef.current || actionBusyKey) return;
    submitLockRef.current = true;
    setActionBusyKey(slot.key);
    setErrorBanner(null);
    setFailedSlots([]);
    try {
      const res = await fetch("/api/student/cancellations/uncancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate: slot.mealDate, mealType: slot.mealType }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) {
        setErrorBanner(json.error?.message ?? "Could not undo cancellation.");
        return;
      }
      setLastBatchCancelled((prev) =>
        prev.filter((item) => makeSlotKey(item.mealDate, item.mealType) !== slot.key)
      );
      setInfoMessage(`Restored ${MEAL_LABELS[slot.mealType]} on ${formatIstShortDate(slot.mealDate)}.`);
      await loadData({ silent: true });
    } catch {
      setErrorBanner("Network error while restoring meal.");
    } finally {
      submitLockRef.current = false;
      setActionBusyKey(null);
    }
  };

  const handleUndoAllLastAction = async () => {
    if (submitLockRef.current || lastBatchCancelled.length === 0) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setErrorBanner(null);
    setFailedSlots([]);

    const targets = [...lastBatchCancelled];
    const restoredKeys = new Set<string>();
    const undoFailures: FailedSlotOutcome[] = [];

    try {
      for (const item of targets) {
        const res = await fetch("/api/student/cancellations/uncancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mealDate: item.mealDate, mealType: item.mealType }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          error?: { code?: string; message?: string };
        };
        if (res.ok) {
          restoredKeys.add(makeSlotKey(item.mealDate, item.mealType));
        } else {
          undoFailures.push({
            mealDate: item.mealDate,
            mealType: item.mealType,
            code: json.error?.code ?? "UNDO_FAILED",
            message: json.error?.message ?? "Could not restore meal.",
          });
        }
      }

      setLastBatchCancelled((prev) =>
        prev.filter((item) => !restoredKeys.has(makeSlotKey(item.mealDate, item.mealType)))
      );
      if (undoFailures.length > 0) {
        setFailedSlots(undoFailures);
      }
      if (restoredKeys.size > 0) {
        setInfoMessage(
          `Restored ${restoredKeys.size} ${restoredKeys.size === 1 ? "meal" : "meals"} from your last action.`
        );
      }
      await loadData({ silent: true });
    } catch {
      setErrorBanner("Network error while undoing meals.");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const dayGroups = useMemo(() => {
    let targetDates: string[] = [];
    if (viewMode === "day") {
      targetDates = [todayIst];
    } else if (viewMode === "week") {
      targetDates = Array.from({ length: 7 }, (_, i) => addIstDays(todayIst, i));
    } else if (viewMode === "calendar" && rangeMealsShown && rangeStart) {
      targetDates = enumerateIstDateRange(rangeStart, rangeEnd ?? rangeStart, 31);
    }

    return targetDates.map((dateStr) => {
      const slots = MEAL_ORDER.map((m) => slotMap.get(makeSlotKey(dateStr, m))).filter(
        (s): s is HydratedMealSlot => Boolean(s)
      );
      return {
        mealDate: dateStr,
        label: formatIstShortDate(dateStr),
        isToday: dateStr === todayIst,
        isTomorrow: dateStr === addIstDays(todayIst, 1),
        slots,
      };
    });
  }, [rangeEnd, rangeMealsShown, rangeStart, slotMap, todayIst, viewMode]);

  const monthProgressRatio = Math.min(1, meta.platesSavedThisMonth / 15);
  const modeIndex = viewMode === "day" ? 0 : viewMode === "week" ? 1 : 2;
  const cutoffHoursLabel = Math.max(1, Math.round(meta.cutoffMinutesBefore / 60));

  const lastCreditedTotal = lastBatchCancelled.reduce((sum, item) => sum + item.refundPaise, 0);

  return (
    <StudentShell
      approved
      refundBalancePaise={meta.refundBalancePaise}
      mobileBg="/images/backgrounds/mess-serving-counter.webp"
      desktopBg="/images/backgrounds/mess-serving-counter.webp"
      tone="subtle"
    >
      <RealtimeBridge
        events={[
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "menu.daily_updated",
          "menu.template_updated",
          "menu.cycle_updated",
          "qr.served",
          "refund.paid",
          "subscription.updated",
          "student.suspended",
        ]}
        onEvent={(evt) => {
          if (evt.eventType === "student.suspended") {
            window.location.assign("/pending");
            return;
          }
          void loadData({ silent: true });
        }}
        onResync={() => void loadData({ silent: true })}
      />

      <div
        className="flex flex-col gap-5 text-[#292929] pb-28 sm:pb-24"
        style={{
          fontFamily: 'Inter, "Radio Canada Big", system-ui, -apple-system, sans-serif',
        }}
      >
        {/* Header + Real Food-Saved Counter + Refund Credit Pill */}
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-[#292929] leading-tight">
              Cancel meals
            </h1>
            <p className="text-[13px] sm:text-[14px] text-gray-600">
              Cancel at least {cutoffHoursLabel} hours before serving · {formatInr(meta.refundPerMealPaise, { omitZeroDecimals: true })} refund per meal
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Plates Saved This Month (Current IST Month, This Student Only, Excludes Closures & Undone) */}
            <div
              data-testid="plates-saved-card"
              className="rounded-2xl border border-gray-200 bg-white px-4 py-2.5 flex items-center gap-3 shadow-xs"
            >
              <svg className="w-9 h-9 -rotate-90 shrink-0" viewBox="0 0 36 36" aria-hidden="true">
                <circle cx="18" cy="18" r="14" fill="none" stroke="#E5E7EB" strokeWidth="3.5" />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="#15803D"
                  strokeWidth="3.5"
                  strokeDasharray="88"
                  strokeDashoffset={88 * (1 - monthProgressRatio)}
                  strokeLinecap="round"
                />
              </svg>
              <div className="flex flex-col">
                <span className="text-[13px] font-bold text-[#292929] tabular-nums">
                  Plates saved this month: {meta.platesSavedThisMonth}
                </span>
                <span className="text-[11px] font-medium text-green-700">
                  You helped reduce food waste
                </span>
              </div>
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#ECFDF3] text-[#15803D] border border-[#BBF7D0] text-[13px] sm:text-[14px] font-semibold tabular-nums">
              <PiggyBank className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Refund credit: {formatInr(meta.refundBalancePaise)}</span>
            </div>
          </div>
        </section>

        {/* Celebration Strip after latest cancellation action */}
        <AnimatePresence>
          {lastBatchCancelled.length > 0 && (
            <motion.section
              key="celebration-strip"
              data-testid="celebration-banner"
              initial={reducedMotion ? false : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: 0.25, ease: MM_EASE }}
              className="rounded-2xl border border-green-200 bg-green-50/85 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-green-700 text-white flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-[16px] sm:text-[18px] font-bold text-[#292929] tabular-nums leading-snug">
                    {lastBatchCancelled.length} {lastBatchCancelled.length === 1 ? "meal" : "meals"} cancelled ·{" "}
                    {formatInr(lastCreditedTotal)} credited
                  </h2>
                  <p className="text-[12px] sm:text-[13px] text-green-800 font-medium">
                    You can undo any meal until its cut-off time
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-white border border-green-200 text-[12px] font-semibold text-green-800 tabular-nums">
                Plates saved this month: {meta.platesSavedThisMonth}
              </span>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Mode Switcher + Quick Pick Chips */}
        <section
          aria-label="Timeframe and quick picks"
          className="flex flex-wrap items-center justify-between gap-3 sm:gap-4"
        >
          <div
            role="tablist"
            aria-label="Cancel meal view mode"
            className="relative grid grid-cols-3 bg-[#EAECEF] rounded-2xl p-1.5 w-full max-w-[540px]"
          >
            <motion.div
              aria-hidden="true"
              className="absolute top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/3)] bg-white rounded-xl shadow-xs pointer-events-none"
              animate={{ x: `${modeIndex * 100}%` }}
              transition={reducedMotion ? { duration: 0 } : MM_SPRING}
            />
            {(
              [
                { id: "day", label: "1 Day", Icon: Sun },
                { id: "week", label: "1 Week", Icon: CalendarRange },
                { id: "calendar", label: "Calendar", Icon: Calendar },
              ] as const
            ).map(({ id, label, Icon }) => {
              const selected = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleModeSwitch(id)}
                  className={`relative z-10 py-2.5 sm:py-3 px-3 rounded-xl text-[13px] sm:text-[15px] flex items-center justify-center gap-1.5 transition-colors duration-200 ${
                    selected
                      ? "font-bold text-[#292929]"
                      : "font-semibold text-gray-600 hover:text-[#292929]"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap" aria-label="Smart shortcuts">
            <span className="text-[12px] font-semibold text-gray-500 mr-0.5 hidden sm:inline">
              Quick pick:
            </span>
            <button
              type="button"
              onClick={() => handleQuickChip("tomorrow")}
              className={`px-3.5 py-2 rounded-full text-[13px] font-semibold transition-colors ${
                activeShortcut === "tomorrow"
                  ? "bg-[#292929] text-white"
                  : "bg-white border border-gray-200 text-[#292929] hover:border-[#E63946]"
              }`}
            >
              Tomorrow
            </button>
            <button
              type="button"
              onClick={() => handleQuickChip("weekend")}
              className={`px-3.5 py-2 rounded-full text-[13px] font-semibold transition-colors ${
                activeShortcut === "weekend"
                  ? "bg-[#292929] text-white"
                  : "bg-white border border-gray-200 text-[#292929] hover:border-[#E63946]"
              }`}
            >
              This weekend
            </button>
            <button
              type="button"
              onClick={() => handleQuickChip("home")}
              className={`px-3.5 py-2 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeShortcut === "home" || viewMode === "calendar"
                  ? "bg-[#292929] text-white"
                  : "bg-white border border-gray-200 text-[#292929] hover:border-[#E63946]"
              }`}
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Going home</span>
            </button>
          </div>
        </section>

        {/* Alerts & Partial Failure Report */}
        {loadError && (
          <Alert variant="destructive" className="flex items-center justify-between gap-3">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="px-3 py-1 rounded-lg bg-white text-[#292929] text-xs font-bold border border-gray-200 shrink-0"
            >
              Retry
            </button>
          </Alert>
        )}

        {errorBanner && <Alert variant="destructive">{errorBanner}</Alert>}

        {infoMessage && (
          <Alert variant="success" className="flex items-center justify-between gap-3">
            <span>{infoMessage}</span>
            <button
              type="button"
              aria-label="Dismiss info notice"
              onClick={() => setInfoMessage(null)}
              className="text-emerald-800 hover:text-emerald-950"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </Alert>
        )}

        {failedSlots.length > 0 && (
          <div
            role="alert"
            data-testid="partial-failure-alert"
            className="rounded-2xl border border-red-200 bg-red-50 p-4 flex flex-col gap-2 text-red-900"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[14px]">
                <AlertCircle className="w-4 h-4 text-[#E63946] shrink-0" aria-hidden="true" />
                <span>
                  {failedSlots.length} {failedSlots.length === 1 ? "meal" : "meals"} could not be updated
                </span>
              </div>
              <button
                type="button"
                aria-label="Dismiss failed meal alert"
                onClick={() => setFailedSlots([])}
                className="text-red-800 hover:text-red-950"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="list-disc pl-5 text-[13px] space-y-1">
              {failedSlots.map((f) => (
                <li key={`${f.mealDate}:${f.mealType}`}>
                  <span className="font-semibold">
                    {formatIstShortDate(f.mealDate)} · {MEAL_LABELS[f.mealType]}:
                  </span>{" "}
                  {f.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Calendar Grid View */}
        {viewMode === "calendar" && !loading && (
          <CalendarRangePanel
            todayIst={todayIst}
            slotMap={slotMap}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
            rangeMealsShown={rangeMealsShown}
            onSelectRange={(s, e) => {
              setRangeStart(s);
              setRangeEnd(e);
            }}
            onShowMeals={handleCalendarShowMeals}
            onChangeDates={() => {
              setRangeMealsShown(false);
              setSelectedKeys(new Set());
            }}
          />
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <section
            aria-busy="true"
            aria-label="Loading meal schedule"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded-2xl border border-gray-200 bg-white overflow-hidden p-4 flex flex-col gap-3"
              >
                <div className="h-44 rounded-xl bg-gray-200 animate-pulse motion-reduce:animate-none" />
                <div className="h-5 w-1/3 rounded bg-gray-200 animate-pulse motion-reduce:animate-none" />
                <div className="h-4 w-3/4 rounded bg-gray-100 animate-pulse motion-reduce:animate-none" />
              </div>
            ))}
          </section>
        ) : dayGroups.length > 0 ? (
          <section aria-label="Meal schedule" className="flex flex-col gap-4">
            {viewMode === "day" && dayGroups[0] ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[16px] font-bold text-[#292929]">
                    Today · {dayGroups[0].label}
                  </h2>
                  <span className="text-[12px] sm:text-[13px] font-medium text-gray-500">
                    <span className="md:hidden">Swipe left on mobile or tap to select</span>
                    <span className="hidden md:inline">
                      Select meals or click a quick chip above
                    </span>
                  </span>
                </div>

                {dayGroups[0].slots.length === 0 ? (
                  <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-[14px] text-gray-600">
                    No meal slots found for today.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {dayGroups[0].slots.map((slot, idx) => (
                      <motion.div
                        key={slot.key}
                        initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, delay: idx * 0.06, ease: MM_EASE }}
                      >
                        <MealCard
                          slot={slot}
                          variant="hero"
                          selected={selectedKeys.has(slot.key)}
                          displayedCreditPaise={
                            previewCardCreditMap.get(slot.key) ?? slot.estimatedRefundPaise
                          }
                          nowMs={nowMs}
                          demoBypassCutoff={meta.demoBypassCutoff}
                          busy={submitting || actionBusyKey === slot.key}
                          enableSwipe
                          onToggleSelect={toggleSlotSelection}
                          onUndoSingle={handleUndoSingle}
                          onSwipeCancelAttempt={handleSwipeCancelAttempt}
                        />
                      </motion.div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              dayGroups.map((group) => {
                const openDaySlots = group.slots.filter((s) => s.isOpen);
                const allDaySelected =
                  openDaySlots.length > 0 &&
                  openDaySlots.every((s) => selectedKeys.has(s.key));

                return (
                  <article
                    key={group.mealDate}
                    className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5 flex flex-col gap-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="text-[15px] sm:text-[16px] font-bold text-[#292929]">
                          {group.label}
                        </h2>
                        {group.isToday && (
                          <span className="px-2 py-0.5 rounded-full bg-red-50 text-[#E63946] border border-red-200 text-[11px] font-semibold">
                            Today
                          </span>
                        )}
                        {group.isTomorrow && (
                          <span className="px-2 py-0.5 rounded-full bg-gray-100 text-[#292929] text-[11px] font-semibold">
                            Tomorrow
                          </span>
                        )}
                      </div>

                      {openDaySlots.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedKeys((prev) => {
                              const next = new Set(prev);
                              for (const s of openDaySlots) {
                                if (allDaySelected) next.delete(s.key);
                                else next.add(s.key);
                              }
                              return next;
                            });
                          }}
                          className="text-[12px] font-semibold text-[#E63946] hover:underline"
                        >
                          {allDaySelected ? "Clear day" : "Select all"}
                        </button>
                      )}
                    </div>

                    {group.slots.length === 0 ? (
                      <p className="text-[13px] text-gray-500">No schedule available for this date.</p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {group.slots.map((slot) => (
                          <MealCard
                            key={slot.key}
                            slot={slot}
                            variant="compact"
                            selected={selectedKeys.has(slot.key)}
                            displayedCreditPaise={
                              previewCardCreditMap.get(slot.key) ?? slot.estimatedRefundPaise
                            }
                            nowMs={nowMs}
                            demoBypassCutoff={meta.demoBypassCutoff}
                            busy={submitting || actionBusyKey === slot.key}
                            enableSwipe
                            onToggleSelect={toggleSlotSelection}
                            onUndoSingle={handleUndoSingle}
                            onSwipeCancelAttempt={handleSwipeCancelAttempt}
                          />
                        ))}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>
        ) : viewMode !== "calendar" ? (
          <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-[14px] text-gray-600">
            No upcoming meals scheduled for cancellation.
          </div>
        ) : null}

        {/* Preserved Cut-off Schedule & Rate Today's Meal */}
        <RateTodayMealPanel
          cutoffMinutesBefore={meta.cutoffMinutesBefore}
          onSubmitted={(msg) => {
            setErrorBanner(null);
            setInfoMessage(msg);
          }}
          onError={(err) => setErrorBanner(err)}
        />
      </div>

      {/* Fixed Bottom Action Summary Bar with Animated Piggy Bank */}
      <AnimatePresence>
        {selectedSlotsList.length > 0 && (
          <MealsSummaryBar
            selectedCount={selectedSlotsList.length}
            previewRefundPaise={summaryRefundCalc.totalRefundPaise}
            rawUncappedRefundPaise={selectedSlotsList.reduce(
              (sum, s) => sum + s.estimatedRefundPaise,
              0
            )}
            isSubmitting={submitting}
            onOpenConfirm={() => {
              setOverrideSheetSlots(null);
              setSwipeUrgentPrompt(false);
              setConfirmOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      {/* Press-and-Hold Confirmation Sheet (Pointer + Keyboard) */}
      <CancelConfirmationSheet
        open={confirmOpen && sheetTargetSlots.length > 0}
        slots={sheetTargetSlots}
        perSlotCreditsPaise={sheetRefundCalc.perSlotCreditsPaise}
        totalRefundPaise={sheetRefundCalc.totalRefundPaise}
        rawUncappedRefundPaise={sheetTargetSlots.reduce(
          (sum, s) => sum + s.estimatedRefundPaise,
          0
        )}
        submitting={submitting}
        swipeUrgentPrompt={swipeUrgentPrompt}
        onClose={() => {
          setConfirmOpen(false);
          setOverrideSheetSlots(null);
          setSwipeUrgentPrompt(false);
        }}
        onConfirm={() => executeExplicitCancellation(sheetTargetSlots)}
      />

      {/* Scoped Undo All Toast (only meals cancelled in last action) */}
      <AnimatePresence>
        {lastBatchCancelled.length > 0 && selectedSlotsList.length === 0 && (
          <UndoBatchToast
            lastCancelled={lastBatchCancelled}
            busy={submitting}
            onUndoAll={() => void handleUndoAllLastAction()}
            onDismiss={() => setLastBatchCancelled([])}
          />
        )}
      </AnimatePresence>
    </StudentShell>
  );
}
