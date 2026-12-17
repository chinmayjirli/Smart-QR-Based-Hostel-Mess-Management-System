"use client";

import React from "react";

export interface QrCountdownRingProps {
  secondsRemaining: number;
  totalSeconds?: number;
  ended?: boolean;
  size?: number;
}

export function resolveCountdownColor(
  secondsRemaining: number,
  ended = false
): { strokeClass: string; textClass: string; label: string } {
  if (ended || secondsRemaining <= 0) {
    return {
      strokeClass: "text-light-outline",
      textClass: "text-light-on-surface-variant",
      label: "Ended",
    };
  }
  if (secondsRemaining > 15) {
    return {
      strokeClass: "text-light-success",
      textClass: "text-light-success",
      label: "Fresh",
    };
  }
  if (secondsRemaining >= 5) {
    return {
      strokeClass: "text-light-warning",
      textClass: "text-light-warning",
      label: "Rotating soon",
    };
  }
  return {
    strokeClass: "text-light-error",
    textClass: "text-light-error",
    label: "Expiring",
  };
}

export function QrCountdownRing({
  secondsRemaining,
  totalSeconds = 30,
  ended = false,
  size = 44,
}: QrCountdownRingProps) {
  const strokeWidth = 3.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = ended ? 0 : Math.min(totalSeconds, Math.max(0, secondsRemaining));
  const progress = totalSeconds > 0 ? clamped / totalSeconds : 0;
  const dashOffset = circumference * (1 - progress);
  const tone = resolveCountdownColor(secondsRemaining, ended);

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="timer"
      aria-label={ended ? "QR rotation ended" : `QR code rotates in ${clamped} seconds`}
      data-testid="qr-countdown-ring"
      data-tone={tone.label.toLowerCase().replace(/\s+/g, "-")}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-light-surface-container"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className={`${tone.strokeClass} transition-[stroke-dashoffset,color] duration-700 ease-linear motion-reduce:transition-none`}
        />
      </svg>
      <span
        className={`absolute font-mono text-[11px] font-bold tabular-nums ${tone.textClass}`}
      >
        {ended ? "--" : `${clamped}s`}
      </span>
    </div>
  );
}
