import { ApprovalStatus, MealType, PlanType } from "@prisma/client";
import type { StorageLike } from "@/lib/pwa/install-state";

export const OFFLINE_RETENTION_MS = 24 * 60 * 60 * 1000; // Exactly 24 hours
export const STUDENT_DASHBOARD_SNAPSHOT_KEY = "messmate_student_dashboard_snapshot_v1";
export const STUDENT_MENU_SNAPSHOT_KEY = "messmate_student_menu_snapshot_v1";
export const PUBLIC_MENU_CACHE_KEY = "mess_offline_menu_v1";

export interface OfflineTodayMenuItem {
  mealType: MealType;
  dishes: string[];
  isMealClosed: boolean;
}

export interface PermittedStudentDashboardSnapshot {
  userId: string;
  name: string;
  messId: string | null;
  roomNumber: string;
  approvalStatus: "APPROVED";
  planType: PlanType | null;
  planStartDate: string | null;
  planEndDate: string | null;
  lifecycleState: "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";
  todayMenu: OfflineTodayMenuItem[];
  cachedAt: number;
}

export interface OfflineMenuDay {
  mealDate: string;
  dayName?: string;
  cycleDayNumber?: number;
  cycleWeek?: 1 | 2;
  rotationWeek?: 1 | 2 | 3 | 4;
  meals: Array<{
    mealType: MealType;
    source?: string;
    dishes: string[];
    isPublished: boolean;
    isMealClosed: boolean;
    closedReason?: string | null;
  }>;
}

export interface OfflineMenuPayload {
  startDate?: string;
  endDate?: string;
  days: OfflineMenuDay[];
}

export interface StoredMenuSnapshot {
  cachedAt: number;
  menu: OfflineMenuPayload;
}

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isSnapshotWithinRetention(cachedAt: unknown, nowMs: number = Date.now()): boolean {
  if (typeof cachedAt !== "number" || !Number.isFinite(cachedAt) || cachedAt <= 0) {
    return false;
  }
  if (cachedAt > nowMs) return true;
  return nowMs - cachedAt <= OFFLINE_RETENTION_MS;
}

export function saveStudentDashboardSnapshot(
  input: {
    userId: string;
    name: string;
    messId: string | null;
    roomNumber: string;
    approvalStatus: ApprovalStatus;
    planType: PlanType | null;
    planStartDate: string | null;
    planEndDate: string | null;
    lifecycleState: "NONE" | "ACTIVE" | "GRACE" | "EXPIRED";
    todayMenu: OfflineTodayMenuItem[];
  },
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): PermittedStudentDashboardSnapshot | null {
  const target = getBrowserStorage(storage);
  if (input.approvalStatus !== ApprovalStatus.APPROVED) {
    clearStudentAccountSnapshots(target);
    return null;
  }

  // Strictly whitelist ONLY non-sensitive display metadata (no QR secrets, financials, phone, email, USN, or OTPs)
  const snapshot: PermittedStudentDashboardSnapshot = {
    userId: String(input.userId),
    name: String(input.name),
    messId: input.messId ? String(input.messId) : null,
    roomNumber: String(input.roomNumber),
    approvalStatus: "APPROVED",
    planType: input.planType ?? null,
    planStartDate: input.planStartDate ?? null,
    planEndDate: input.planEndDate ?? null,
    lifecycleState: input.lifecycleState,
    todayMenu: (input.todayMenu ?? []).map((m) => ({
      mealType: m.mealType,
      dishes: [...m.dishes],
      isMealClosed: Boolean(m.isMealClosed),
    })),
    cachedAt: nowMs,
  };

  if (target) {
    try {
      target.setItem(STUDENT_DASHBOARD_SNAPSHOT_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore quota / private-mode storage errors
    }
  }
  return snapshot;
}

export function readStudentDashboardSnapshot(params?: {
  expectedUserId?: string | null;
  storage?: StorageLike | null;
  nowMs?: number;
}): PermittedStudentDashboardSnapshot | null {
  const target = getBrowserStorage(params?.storage);
  if (!target) return null;

  let raw: string | null = null;
  try {
    raw = target.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<PermittedStudentDashboardSnapshot>;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.name !== "string" ||
      parsed.approvalStatus !== "APPROVED" ||
      !isSnapshotWithinRetention(parsed.cachedAt, params?.nowMs)
    ) {
      target.removeItem(STUDENT_DASHBOARD_SNAPSHOT_KEY);
      return null;
    }

    // Account switching check: clear all student caches immediately if userId mismatches
    if (params?.expectedUserId && parsed.userId !== params.expectedUserId) {
      clearStudentAccountSnapshots(target);
      return null;
    }

    return parsed as PermittedStudentDashboardSnapshot;
  } catch {
    try {
      target.removeItem(STUDENT_DASHBOARD_SNAPSHOT_KEY);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function saveMenuSnapshot(
  menu: OfflineMenuPayload,
  key: string = PUBLIC_MENU_CACHE_KEY,
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): StoredMenuSnapshot {
  const wrapped: StoredMenuSnapshot = {
    cachedAt: nowMs,
    menu: {
      ...(menu.startDate ? { startDate: menu.startDate } : {}),
      ...(menu.endDate ? { endDate: menu.endDate } : {}),
      days: (menu.days ?? []).map((d) => ({
        mealDate: d.mealDate,
        ...(d.dayName ? { dayName: d.dayName } : {}),
        ...(d.cycleDayNumber !== undefined ? { cycleDayNumber: d.cycleDayNumber } : {}),
        ...(d.cycleWeek !== undefined ? { cycleWeek: d.cycleWeek } : {}),
        ...(d.rotationWeek !== undefined ? { rotationWeek: d.rotationWeek } : {}),
        meals: (d.meals ?? []).map((m) => ({
          mealType: m.mealType,
          ...(m.source ? { source: m.source } : {}),
          dishes: [...(m.dishes ?? [])],
          isPublished: Boolean(m.isPublished),
          isMealClosed: Boolean(m.isMealClosed),
          ...(m.closedReason !== undefined ? { closedReason: m.closedReason } : {}),
        })),
      })),
    },
  };

  const target = getBrowserStorage(storage);
  if (target) {
    try {
      target.setItem(key, JSON.stringify(wrapped));
    } catch {
      // Ignore storage quota errors
    }
  }
  return wrapped;
}

export function readMenuSnapshot(
  key: string = PUBLIC_MENU_CACHE_KEY,
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): StoredMenuSnapshot | null {
  const target = getBrowserStorage(storage);
  if (!target) return null;

  let raw: string | null = null;
  try {
    raw = target.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<StoredMenuSnapshot>;
    if (
      !parsed ||
      !parsed.menu ||
      !Array.isArray(parsed.menu.days) ||
      !isSnapshotWithinRetention(parsed.cachedAt, nowMs)
    ) {
      target.removeItem(key);
      return null;
    }
    return parsed as StoredMenuSnapshot;
  } catch {
    try {
      target.removeItem(key);
    } catch {
      // Ignore
    }
    return null;
  }
}

export function clearStudentAccountSnapshots(storage?: StorageLike | null): void {
  const target = getBrowserStorage(storage);
  if (target) {
    try {
      target.removeItem(STUDENT_DASHBOARD_SNAPSHOT_KEY);
      target.removeItem(STUDENT_MENU_SNAPSHOT_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function clearAllAccountOfflineData(storage?: StorageLike | null): void {
  clearStudentAccountSnapshots(storage);
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    try {
      navigator.serviceWorker.controller.postMessage({ type: "CLEAR_USER_CACHE" });
    } catch {
      // Ignore SW messaging errors
    }
  }
}
