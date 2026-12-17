"use client";

import React, { useState } from "react";
import { motion, useReducedMotion, type PanInfo } from "motion/react";
import { Check, CheckCircle2, Lock, RotateCcw, UtensilsCrossed } from "lucide-react";
import { MM_EASE } from "@/components/motion/student-motion";
import { formatInr } from "@/lib/money/paise";
import {
  type HydratedMealSlot,
  MEAL_DEFAULT_TIMES,
  MEAL_LABELS,
  computeCutoffBadge,
  resolveMealCardPhoto,
} from "@/components/meals/types";

interface MealCardProps {
  slot: HydratedMealSlot;
  variant: "hero" | "compact";
  selected: boolean;
  displayedCreditPaise: number;
  nowMs: number;
  demoBypassCutoff: boolean;
  busy?: boolean;
  enableSwipe?: boolean;
  onToggleSelect: (slot: HydratedMealSlot) => void;
  onUndoSingle: (slot: HydratedMealSlot) => void;
  onSwipeCancelAttempt: (slot: HydratedMealSlot) => void;
}

function CutoffRing({
  progressRatio,
  isLastHour,
  size = 20,
}: {
  progressRatio: number;
  isLastHour: boolean;
  size?: number;
}) {
  const strokeWidth = 3;
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);

  return (
    <svg
      width={size}
      height={size}
      className="-rotate-90 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke={isLastHour ? "#FEF3C7" : "#DCFCE7"}
        strokeWidth={strokeWidth}
      />
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke={isLastHour ? "#B45309" : "#15803D"}
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        strokeLinecap="round"
      />
    </svg>
  );
}

function MealPhoto({
  dishes,
  mealLabel,
  greyscale,
  sizeClass,
}: {
  dishes: string[];
  mealLabel: string;
  greyscale: boolean;
  sizeClass: string;
}) {
  const [imgError, setImgError] = useState(false);
  const photo = resolveMealCardPhoto(dishes, mealLabel);

  if (!photo || imgError) {
    return (
      <div
        className={`${sizeClass} bg-[#ECEEF1] flex flex-col items-center justify-center gap-1 text-[#52525B] ${
          greyscale ? "grayscale opacity-75" : ""
        }`}
        data-testid="dish-photo-fallback"
      >
        <UtensilsCrossed className="h-6 w-6 text-[#52525B]" aria-hidden="true" />
        <span className="text-[10px] font-semibold uppercase tracking-wider">
          {mealLabel}
        </span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photo.src}
      alt={photo.alt}
      loading="lazy"
      decoding="async"
      onError={() => setImgError(true)}
      className={`${sizeClass} object-cover transition-transform duration-300 ease-out motion-reduce:transition-none ${
        greyscale ? "grayscale opacity-80" : "group-hover:scale-105"
      }`}
    />
  );
}

export function MealCard({
  slot,
  variant,
  selected,
  displayedCreditPaise,
  nowMs,
  demoBypassCutoff,
  busy = false,
  enableSwipe = false,
  onToggleSelect,
  onUndoSingle,
  onSwipeCancelAttempt,
}: MealCardProps) {
  const reducedMotion = useReducedMotion();
  const mealTitle = MEAL_LABELS[slot.mealType];
  const servingTime = slot.windowStartUtc
    ? new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(slot.windowStartUtc))
    : MEAL_DEFAULT_TIMES[slot.mealType];

  const dishesText = slot.isMealClosed
    ? `Closed: ${slot.closedReason ?? "Mess closure"}`
    : slot.isPublished && slot.dishes.length > 0
      ? slot.dishes.join(", ")
      : "Menu not published yet";

  const cutoff = computeCutoffBadge(slot.cutoffUtc, nowMs, demoBypassCutoff);
  const canUndo = slot.isCancelled && !slot.isMealClosed && !cutoff.isExpired;

  // 1. CLOSED / CUT-OFF PASSED / INACTIVE PLAN (Non-selectable)
  if (!slot.isCancelled && !slot.isOpen) {
    const reasonText = slot.isMealClosed
      ? "Closed by mess"
      : !slot.planCoversDate
        ? "Outside active plan"
        : "Cut-off passed";

    if (variant === "hero") {
      return (
        <article
          data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
          data-state="closed"
          className="rounded-2xl border border-gray-200 bg-gray-100 overflow-hidden flex flex-col"
        >
          <div className="relative h-44 overflow-hidden bg-gray-200">
            <MealPhoto
              dishes={slot.dishes}
              mealLabel={mealTitle}
              greyscale
              sizeClass="w-full h-full"
            />
            <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-[#292929] text-white text-[12px] font-semibold">
              Cancellation closed
            </span>
          </div>
          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[18px] font-bold text-gray-700">{mealTitle}</h3>
                <p className="text-[13px] text-gray-600 mt-1 line-clamp-2">{dishesText}</p>
              </div>
              <div
                className="w-6 h-6 rounded-lg border-2 border-gray-300 bg-gray-200 flex items-center justify-center shrink-0"
                aria-label="Not selectable"
              >
                <Lock className="w-3.5 h-3.5 text-gray-600" aria-hidden="true" />
              </div>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-gray-200 text-[13px] font-medium text-gray-600">
              <span className="tabular-nums">{servingTime}</span>
              <span>{reasonText}</span>
            </div>
          </div>
        </article>
      );
    }

    return (
      <article
        data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
        data-state="closed"
        className="rounded-2xl border border-gray-200 bg-gray-100 p-3 flex items-center gap-3"
      >
        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0">
          <MealPhoto
            dishes={slot.dishes}
            mealLabel={mealTitle}
            greyscale
            sizeClass="w-full h-full"
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-bold text-gray-700">{mealTitle}</span>
            <span className="px-2 py-0.5 rounded-full bg-gray-200 text-gray-700 text-[10px] font-semibold shrink-0">
              Closed
            </span>
          </div>
          <p className="text-[12px] text-gray-600 truncate mt-0.5">{dishesText}</p>
          <p className="text-[11px] font-semibold text-gray-600 mt-1">{reasonText}</p>
        </div>
      </article>
    );
  }

  // 2. CANCELLED STATE (Greyscale photo + Cancelled pill + Undo until cut-off)
  if (slot.isCancelled) {
    if (variant === "hero") {
      return (
        <article
          data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
          data-state="cancelled"
          className="rounded-2xl border border-gray-200 bg-gray-50 overflow-hidden flex flex-col"
        >
          <div className="relative h-44 overflow-hidden bg-gray-200">
            <MealPhoto
              dishes={slot.dishes}
              mealLabel={mealTitle}
              greyscale
              sizeClass="w-full h-full"
            />
            <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-green-700 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 shadow-sm">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cancelled</span>
            </span>
          </div>
          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[18px] font-bold text-[#292929]">{mealTitle}</h3>
                <span className="text-[13px] font-bold text-green-700 tabular-nums">
                  +{formatInr(slot.refundPaise)} credited
                </span>
              </div>
              <p className="text-[13px] text-gray-600 mt-1 line-clamp-2">{dishesText}</p>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-gray-200 gap-2">
              <span className="text-[12px] font-medium text-gray-600 tabular-nums">
                {canUndo ? `Undo open · ${cutoff.label}` : "Undo closed"}
              </span>
              {canUndo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onUndoSingle(slot)}
                  aria-label={`Undo ${mealTitle} on ${slot.mealDate}`}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-[13px] font-semibold text-[#E63946] hover:bg-red-50 disabled:opacity-50 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Undo</span>
                </button>
              )}
            </div>
          </div>
        </article>
      );
    }

    return (
      <article
        data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
        data-state="cancelled"
        className="rounded-2xl border border-gray-200 bg-gray-50 p-3 flex items-center gap-3"
      >
        <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0">
          <MealPhoto
            dishes={slot.dishes}
            mealLabel={mealTitle}
            greyscale
            sizeClass="w-full h-full"
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-bold text-[#292929]">{mealTitle}</span>
            <span className="px-2 py-0.5 rounded-full bg-green-700 text-white text-[10px] font-semibold">
              Cancelled
            </span>
          </div>
          <p className="text-[12px] text-gray-600 truncate mt-0.5">{dishesText}</p>
          <p className="text-[11px] font-semibold text-green-700 mt-1 tabular-nums">
            +{formatInr(slot.refundPaise)} credited · {canUndo ? cutoff.label : "Undo closed"}
          </p>
        </div>
        {canUndo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onUndoSingle(slot)}
            aria-label={`Undo ${mealTitle} on ${slot.mealDate}`}
            className="px-3 py-2 rounded-xl border border-gray-300 bg-white text-[12px] font-semibold text-[#E63946] hover:bg-red-50 disabled:opacity-50 shrink-0 transition"
          >
            Undo
          </button>
        )}
      </article>
    );
  }

  // 3. OPEN / SELECTED STATE (Selectable + Live Cut-off Ring + Optional Mobile Swipe Left)
  const cardBorderClass = selected
    ? "border-2 border-[#E63946] bg-white shadow-sm"
    : "border border-gray-200 bg-white hover:border-red-300";

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (busy) return;
    if (info.offset.x <= -72) {
      onSwipeCancelAttempt(slot);
    }
  };

  if (variant === "hero") {
    const cardInner = (
      <label
        data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
        data-state={selected ? "selected" : "open"}
        className={`group rounded-2xl ${cardBorderClass} overflow-hidden cursor-pointer flex flex-col transition-colors duration-200`}
      >
        <input
          type="checkbox"
          checked={selected}
          disabled={busy}
          onChange={() => onToggleSelect(slot)}
          aria-label={`Select ${mealTitle} on ${slot.mealDate} to cancel`}
          className="sr-only"
        />
        <div className="relative h-44 overflow-hidden bg-gray-100">
          <MealPhoto
            dishes={slot.dishes}
            mealLabel={mealTitle}
            greyscale={false}
            sizeClass="w-full h-full"
          />
          <div
            data-testid={`cutoff-ring-${slot.mealDate}-${slot.mealType}`}
            data-urgent={cutoff.isLastHour ? "true" : "false"}
            className={`absolute top-3 left-3 px-2.5 py-1.5 rounded-full bg-white/95 shadow-sm flex items-center gap-2 border ${
              cutoff.isLastHour ? "border-amber-300" : "border-green-200"
            }`}
          >
            <CutoffRing progressRatio={cutoff.progressRatio} isLastHour={cutoff.isLastHour} />
            <span
              className={`text-[12px] font-bold tabular-nums ${
                cutoff.isLastHour ? "text-amber-800" : "text-green-800"
              }`}
            >
              {cutoff.label}
            </span>
          </div>
        </div>
        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[18px] font-bold text-[#292929]">{mealTitle}</h3>
              <p className="text-[13px] text-gray-600 mt-1 line-clamp-2">{dishesText}</p>
            </div>
            <motion.span
              animate={selected ? { scale: [0.92, 1.06, 1] } : { scale: 1 }}
              transition={{ duration: 0.22, ease: MM_EASE }}
              className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors duration-200 ${
                selected ? "bg-[#E63946] border-[#E63946] text-white" : "border-gray-300 bg-white"
              }`}
            >
              {selected && <Check className="w-4 h-4 stroke-[2.6]" aria-hidden="true" />}
            </motion.span>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-gray-100 text-[13px] font-semibold">
            <span className="text-gray-600 tabular-nums">{servingTime}</span>
            <span className="text-green-700 tabular-nums">
              +{formatInr(displayedCreditPaise, { omitZeroDecimals: true })} refund
            </span>
          </div>
        </div>
      </label>
    );

    if (enableSwipe && !reducedMotion) {
      return (
        <div className="relative rounded-2xl overflow-hidden bg-[#E63946]">
          <div
            className="md:hidden absolute inset-y-0 right-0 px-4 flex items-center gap-1.5 text-white text-[12px] font-bold select-none"
            aria-hidden="true"
          >
            <span>Swipe to cancel</span>
          </div>
          <motion.div
            drag="x"
            dragConstraints={{ left: -110, right: 0 }}
            dragElastic={0.12}
            dragSnapToOrigin
            onDragEnd={handleDragEnd}
            transition={{ duration: 0.24, ease: MM_EASE }}
            className="relative z-10"
          >
            {cardInner}
          </motion.div>
        </div>
      );
    }

    return cardInner;
  }

  // COMPACT VARIANT (Used in 1 Week & Calendar Range Meals + Mobile cards)
  const compactInner = (
    <label
      data-testid={`meal-card-${slot.mealDate}-${slot.mealType}`}
      data-state={selected ? "selected" : "open"}
      className={`group rounded-2xl ${cardBorderClass} p-3 flex items-center gap-3 cursor-pointer transition-colors duration-200`}
    >
      <input
        type="checkbox"
        checked={selected}
        disabled={busy}
        onChange={() => onToggleSelect(slot)}
        aria-label={`Select ${mealTitle} on ${slot.mealDate} to cancel`}
        className="sr-only"
      />
      <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-gray-100">
        <MealPhoto
          dishes={slot.dishes}
          mealLabel={mealTitle}
          greyscale={false}
          sizeClass="w-full h-full"
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[14px] font-bold text-[#292929]">{mealTitle}</span>
          <span
            data-testid={`cutoff-ring-${slot.mealDate}-${slot.mealType}`}
            data-urgent={cutoff.isLastHour ? "true" : "false"}
            className="inline-flex items-center gap-1"
            title={cutoff.label}
          >
            <CutoffRing
              progressRatio={cutoff.progressRatio}
              isLastHour={cutoff.isLastHour}
              size={16}
            />
          </span>
          {cutoff.isLastHour && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold tabular-nums">
              {cutoff.label}
            </span>
          )}
        </div>
        <p className="text-[12px] text-gray-600 truncate mt-0.5">{dishesText}</p>
        <p
          className={`text-[11px] font-semibold mt-1 tabular-nums ${
            cutoff.isLastHour ? "text-amber-800" : "text-green-700"
          }`}
        >
          {cutoff.isLastHour ? cutoff.label : servingTime} · +
          {formatInr(displayedCreditPaise, { omitZeroDecimals: true })}
        </p>
      </div>
      <motion.span
        animate={selected ? { scale: [0.92, 1.06, 1] } : { scale: 1 }}
        transition={{ duration: 0.22, ease: MM_EASE }}
        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors duration-200 ${
          selected ? "bg-[#E63946] border-[#E63946] text-white" : "border-gray-300 bg-white"
        }`}
      >
        {selected && <Check className="w-4 h-4 stroke-[2.6]" aria-hidden="true" />}
      </motion.span>
    </label>
  );

  if (enableSwipe && !reducedMotion) {
    return (
      <div className="relative rounded-2xl overflow-hidden bg-[#E63946]">
        <div
          className="md:hidden absolute inset-y-0 right-0 px-4 flex items-center gap-1.5 text-white text-[12px] font-bold select-none"
          aria-hidden="true"
        >
          <span>Cancel</span>
        </div>
        <motion.div
          drag="x"
          dragConstraints={{ left: -110, right: 0 }}
          dragElastic={0.12}
          dragSnapToOrigin
          onDragEnd={handleDragEnd}
          transition={{ duration: 0.24, ease: MM_EASE }}
          className="relative z-10"
        >
          {compactInner}
        </motion.div>
      </div>
    );
  }

  return compactInner;
}
