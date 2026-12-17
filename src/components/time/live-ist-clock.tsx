"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  type MealWindowConfig,
  formatLiveIstClock,
  resolveCurrentMealTarget,
} from "@/lib/time/meal-state";

interface LiveIstClockProps {
  mealWindows?: readonly MealWindowConfig[];
  serverOffsetMs?: number;
  onMealPeriodChange?: (periodKey: string) => void;
  className?: string;
}

/**
 * Self-contained 1s IST clock (Asia/Kolkata). Updates local text state only,
 * notifying parent exclusively when the resolved IST meal period transitions.
 */
export function LiveIstClock({
  mealWindows,
  serverOffsetMs = 0,
  onMealPeriodChange,
  className = "",
}: LiveIstClockProps) {
  const [clockText, setClockText] = useState<string>("--:--:--");
  const lastPeriodRef = useRef<string | null>(null);
  const callbackRef = useRef(onMealPeriodChange);
  callbackRef.current = onMealPeriodChange;

  useEffect(() => {
    const updateTick = () => {
      const now = new Date(Date.now() + serverOffsetMs);
      setClockText(formatLiveIstClock(now));
      const resolved = resolveCurrentMealTarget(now, mealWindows);
      if (lastPeriodRef.current === null) {
        lastPeriodRef.current = resolved.periodKey;
      } else if (lastPeriodRef.current !== resolved.periodKey) {
        lastPeriodRef.current = resolved.periodKey;
        callbackRef.current?.(resolved.periodKey);
      }
    };

    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [mealWindows, serverOffsetMs]);

  return (
    <span
      data-testid="live-ist-clock"
      className={`font-mono tabular-nums ${className}`}
      aria-label={`Current IST time ${clockText}`}
    >
      {clockText} IST
    </span>
  );
}
