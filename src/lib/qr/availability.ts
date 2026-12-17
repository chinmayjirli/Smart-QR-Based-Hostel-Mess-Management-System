import type { MealType, QrPassStatus } from "@prisma/client";

export type MealQrAvailabilityStatus =
  | "BEFORE_CUTOFF"
  | "READY"
  | "SERVED"
  | "CANCELLED"
  | "MEAL_CLOSED"
  | "WINDOW_ENDED"
  | "INELIGIBLE";

export interface MealQrAvailabilityItem {
  mealDate: string;
  mealType: MealType;
  label: string;
  timingIst: string;
  cutoffUtc: string;
  cutoffIstLabel: string;
  windowStartUtc: string;
  windowEndUtc: string;
  availabilityStatus: MealQrAvailabilityStatus;
  passStatus: QrPassStatus | null;
  servedAt: string | null;
  statusMessage: string;
  canOpenQr: boolean;
}

export interface StudentDailyQrAvailabilityPayload {
  mealDate: string;
  serverTimeMs: number;
  todayIst: string;
  eligible: boolean;
  ineligibleReason: string | null;
  recommendedMealType: MealType | null;
  meals: MealQrAvailabilityItem[];
}

export interface IssuedQrPassPayload {
  pass: {
    id: string;
    code: string;
    secret: string;
    status: string;
    mealDate: string;
    mealType: MealType;
    servedAt: string | null;
  };
  rotatingToken: string;
  secondsRemaining: number;
  serverTimeMs: number;
}

export const QR_STATUS_META: Record<
  MealQrAvailabilityStatus,
  { shortLabel: string; stateLabel: string; badgeClass: string }
> = {
  READY: {
    shortLabel: "Ready",
    stateLabel: "READY",
    badgeClass: "bg-light-success-container text-light-on-success-container",
  },
  SERVED: {
    shortLabel: "Used",
    stateLabel: "USED",
    badgeClass: "bg-light-surface-container text-light-on-surface",
  },
  BEFORE_CUTOFF: {
    shortLabel: "Not Yet",
    stateLabel: "NOT AVAILABLE YET",
    badgeClass: "bg-light-warning-container text-light-on-warning-container",
  },
  CANCELLED: {
    shortLabel: "Cancelled",
    stateLabel: "INVALID",
    badgeClass: "bg-light-warning-container text-light-on-warning-container",
  },
  MEAL_CLOSED: {
    shortLabel: "Closed",
    stateLabel: "INVALID",
    badgeClass: "bg-light-error-container text-light-on-error-container",
  },
  WINDOW_ENDED: {
    shortLabel: "Expired",
    stateLabel: "EXPIRED",
    badgeClass: "bg-light-surface-container text-light-on-surface-variant",
  },
  INELIGIBLE: {
    shortLabel: "Invalid",
    stateLabel: "INVALID",
    badgeClass: "bg-light-error-container text-light-on-error-container",
  },
};

export function formatCutoffCountdown(cutoffIso: string, serverCorrectedNowMs: number): string {
  const diffMs = Math.max(0, new Date(cutoffIso).getTime() - serverCorrectedNowMs);
  const totalSec = Math.ceil(diffMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${seconds}s`;
}
