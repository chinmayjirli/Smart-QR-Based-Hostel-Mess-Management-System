"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CheckCircle2, Hand, PiggyBank, RotateCcw, UtensilsCrossed, X } from "lucide-react";
import { MM_EASE } from "@/components/motion/student-motion";
import { formatInr } from "@/lib/money/paise";
import {
  type CancelledSlotOutcome,
  type HydratedMealSlot,
  MEAL_LABELS,
  formatIstShortDate,
  resolveMealCardPhoto,
} from "@/components/meals/types";

interface SummaryBarProps {
  selectedCount: number;
  previewRefundPaise: number;
  rawUncappedRefundPaise: number;
  isSubmitting: boolean;
  onOpenConfirm: () => void;
}

export function MealsSummaryBar({
  selectedCount,
  previewRefundPaise,
  rawUncappedRefundPaise,
  isSubmitting,
  onOpenConfirm,
}: SummaryBarProps) {
  const reducedMotion = useReducedMotion();
  const prevCountRef = useRef(selectedCount);
  const [coinBurstKey, setCoinBurstKey] = useState(0);

  useEffect(() => {
    if (selectedCount > prevCountRef.current && !reducedMotion) {
      setCoinBurstKey((k) => k + 1);
    }
    prevCountRef.current = selectedCount;
  }, [reducedMotion, selectedCount]);

  if (selectedCount === 0) return null;

  const isCapped = previewRefundPaise < rawUncappedRefundPaise;

  return (
    <motion.div
      data-testid="meals-summary-bar"
      initial={reducedMotion ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: 18 }}
      transition={{ duration: 0.25, ease: MM_EASE }}
      className="fixed bottom-[62px] md:bottom-0 inset-x-0 bg-white border-t border-gray-200 z-40 shadow-lg"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {/* Animated Piggy Bank / Savings Jar */}
          <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-green-50 border border-green-200 flex items-center justify-center shrink-0">
            <AnimatePresence>
              {coinBurstKey > 0 && !reducedMotion && (
                <motion.span
                  key={coinBurstKey}
                  data-testid="piggy-coin"
                  initial={{ opacity: 0, y: -14, scale: 0.7 }}
                  animate={{ opacity: [0, 1, 0], y: [-14, -2, 8], scale: [0.7, 1, 0.8] }}
                  transition={{ duration: 0.42, ease: MM_EASE }}
                  className="absolute -top-1 w-3.5 h-3.5 rounded-full bg-amber-400 border border-amber-600 pointer-events-none"
                  aria-hidden="true"
                />
              )}
            </AnimatePresence>
            <PiggyBank className="w-5 h-5 sm:w-6 sm:h-6 text-green-700" aria-hidden="true" />
          </div>

          <div className="flex flex-col min-w-0">
            <p className="text-[13px] sm:text-[16px] font-bold text-[#292929] tabular-nums truncate">
              <span>{selectedCount}</span> {selectedCount === 1 ? "meal" : "meals"} selected, refund{" "}
              <span className="text-green-700" data-testid="summary-refund-amount">
                {formatInr(previewRefundPaise)}
              </span>
            </p>
            {isCapped && (
              <span className="text-[11px] font-medium text-amber-800">
                Adjusted to remaining subscription fee cap
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={isSubmitting || selectedCount === 0}
          onClick={onOpenConfirm}
          className="min-h-[44px] px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl bg-[#E63946] hover:bg-[#C81E2B] text-white text-[13px] sm:text-[15px] font-semibold shadow-sm transition active:scale-[0.98] disabled:opacity-50 shrink-0"
        >
          Cancel selected meals
        </button>
      </div>
    </motion.div>
  );
}

interface ConfirmSheetProps {
  open: boolean;
  slots: HydratedMealSlot[];
  perSlotCreditsPaise: number[];
  totalRefundPaise: number;
  rawUncappedRefundPaise: number;
  submitting: boolean;
  swipeUrgentPrompt?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export function CancelConfirmationSheet({
  open,
  slots,
  perSlotCreditsPaise,
  totalRefundPaise,
  rawUncappedRefundPaise,
  submitting,
  swipeUrgentPrompt = false,
  onClose,
  onConfirm,
}: ConfirmSheetProps) {
  const reducedMotion = useReducedMotion();
  const [holdPct, setHoldPct] = useState(0);
  const [holding, setHolding] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lockRef = useRef(false);

  const clearHold = (resetPct = true) => {
    if (holdTimerRef.current) {
      clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHolding(false);
    if (resetPct) setHoldPct(0);
  };

  useEffect(() => {
    if (!open) {
      clearHold(true);
      lockRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!submitting) {
      lockRef.current = false;
    }
  }, [submitting]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose, open, submitting]);

  const startHold = () => {
    if (submitting || lockRef.current || holdTimerRef.current) return;
    setHolding(true);
    let pct = 0;
    const stepMs = 45;
    const stepDelta = reducedMotion ? 25 : 10; // ~180ms reduced motion, ~450ms standard
    holdTimerRef.current = setInterval(() => {
      pct = Math.min(100, pct + stepDelta);
      setHoldPct(pct);
      if (pct >= 100) {
        clearHold(false);
        if (!lockRef.current && !submitting) {
          lockRef.current = true;
          void onConfirm();
        }
      }
    }, stepMs);
  };

  const stopHold = () => {
    if (holdPct < 100) {
      clearHold(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) startHold();
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      stopHold();
    }
  };

  const urgentCount = slots.filter((s) => s.isLastHour).length;
  const isCapped = totalRefundPaise < rawUncappedRefundPaise;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cancel-confirm-backdrop"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.2, ease: MM_EASE }}
          onClick={() => {
            if (!submitting) onClose();
          }}
          className="fixed inset-0 bg-[#292929]/50 z-50 flex items-end sm:items-center justify-center p-3 sm:p-6"
        >
          <motion.section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-sheet-title"
            initial={reducedMotion ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 20 }}
            transition={{ duration: 0.28, ease: MM_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] bg-white rounded-2xl border border-gray-200 shadow-2xl p-5 sm:p-6 flex flex-col gap-4 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="cancel-sheet-title" className="text-[20px] font-bold text-[#292929]">
                  Confirm meal cancellation
                </h2>
                <p className="text-[13px] text-gray-600 mt-0.5 tabular-nums">
                  {slots.length} {slots.length === 1 ? "meal" : "meals"} selected
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                disabled={submitting}
                onClick={onClose}
                className="w-9 h-9 rounded-xl border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {(swipeUrgentPrompt || urgentCount > 0) && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="text-[12px] font-medium">
                  {swipeUrgentPrompt
                    ? "Less than 1 hour left before cut-off. Please hold to confirm cancelling this meal."
                    : `${urgentCount} selected meal${urgentCount === 1 ? " has" : "s have"} less than 1 hour remaining before cut-off.`}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
              {slots.map((slot, index) => {
                const label = MEAL_LABELS[slot.mealType];
                const photo = resolveMealCardPhoto(slot.dishes, label);
                const creditPaise = perSlotCreditsPaise[index] ?? 0;

                return (
                  <div
                    key={slot.key}
                    className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 sm:p-3 flex items-center gap-3"
                  >
                    <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-gray-200 flex items-center justify-center">
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photo.src}
                          alt={photo.alt}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UtensilsCrossed className="w-5 h-5 text-gray-500" aria-hidden="true" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] sm:text-[14px] font-bold text-[#292929]">
                        {label} · {formatIstShortDate(slot.mealDate)}
                      </div>
                      <div className="text-[12px] text-gray-600 truncate">
                        {slot.dishes.length > 0 ? slot.dishes.join(", ") : "Scheduled meal"}
                      </div>
                    </div>
                    <span className="text-[13px] font-bold text-green-700 tabular-nums shrink-0">
                      +{formatInr(creditPaise, { omitZeroDecimals: true })}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-green-900">
                  Total refund ({slots.length} {slots.length === 1 ? "meal" : "meals"})
                </span>
                <span
                  data-testid="sheet-refund-amount"
                  className="text-[20px] font-bold text-green-700 tabular-nums"
                >
                  {formatInr(totalRefundPaise)}
                </span>
              </div>
              {isCapped && (
                <span className="text-[11px] font-medium text-amber-800">
                  Capped at your remaining refundable subscription balance.
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-5 py-3.5 rounded-xl border border-gray-200 bg-white text-[14px] font-semibold text-[#292929] hover:bg-gray-50 disabled:opacity-50"
              >
                Back
              </button>
              <button
                type="button"
                data-testid="hold-confirm-button"
                disabled={submitting}
                onPointerDown={startHold}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onKeyDown={handleKeyDown}
                onKeyUp={handleKeyUp}
                onBlur={stopHold}
                aria-label={`Hold to confirm cancelling ${slots.length} meals for ${formatInr(totalRefundPaise)}`}
                aria-busy={submitting}
                className="relative flex-1 overflow-hidden py-3.5 px-5 rounded-xl bg-[#E63946] hover:bg-[#C81E2B] text-white text-[14px] sm:text-[15px] font-semibold select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#E63946] disabled:opacity-60"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-black/25 transition-[width] duration-75"
                  style={{ width: `${submitting ? 100 : holdPct}%` }}
                />
                <span className="relative z-10 inline-flex items-center justify-center gap-2">
                  <Hand className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {submitting
                      ? "Cancelling..."
                      : holding
                        ? `Keep holding (${holdPct}%)`
                        : "Hold to confirm (or hold Space / Enter)"}
                  </span>
                </span>
              </button>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface UndoToastProps {
  lastCancelled: CancelledSlotOutcome[];
  busy: boolean;
  onUndoAll: () => void;
  onDismiss: () => void;
}

export function UndoBatchToast({ lastCancelled, busy, onUndoAll, onDismiss }: UndoToastProps) {
  const reducedMotion = useReducedMotion();
  if (lastCancelled.length === 0) return null;

  const totalCreditedPaise = lastCancelled.reduce((sum, item) => sum + item.refundPaise, 0);

  return (
    <motion.div
      role="status"
      aria-live="polite"
      data-testid="undo-all-toast"
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: 12 }}
      transition={{ duration: 0.24, ease: MM_EASE }}
      className="fixed bottom-[76px] md:bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-24px)] max-w-lg bg-[#292929] text-white px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 z-50"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0" aria-hidden="true" />
        <span className="text-[12px] sm:text-[13px] font-semibold tabular-nums truncate">
          {lastCancelled.length} {lastCancelled.length === 1 ? "meal" : "meals"} cancelled ·{" "}
          {formatInr(totalCreditedPaise)} credited
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={busy}
          onClick={onUndoAll}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#292929] text-[12px] font-bold hover:bg-gray-100 disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Undo all</span>
        </button>
        <button
          type="button"
          aria-label="Dismiss toast"
          onClick={onDismiss}
          className="p-1 text-gray-300 hover:text-white"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </motion.div>
  );
}
