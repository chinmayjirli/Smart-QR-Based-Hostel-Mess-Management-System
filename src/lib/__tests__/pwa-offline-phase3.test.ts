import { ApprovalStatus, MealType, PlanType } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "@/lib/pwa/install-state";
import {
  clearAllAccountOfflineData,
  isSnapshotWithinRetention,
  OFFLINE_RETENTION_MS,
  PUBLIC_MENU_CACHE_KEY,
  readMenuSnapshot,
  readStudentDashboardSnapshot,
  saveMenuSnapshot,
  saveStudentDashboardSnapshot,
  STUDENT_DASHBOARD_SNAPSHOT_KEY,
  STUDENT_MENU_SNAPSHOT_KEY,
} from "@/lib/pwa/offline-cache";

function makeMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("PWA Phase 3 — 24h Offline Snapshot Retention, Whitelisting & Account Clearing", () => {
  it("enforces an exact 24-hour (86,400,000 ms) retention window", () => {
    const t0 = 1_765_000_000_000;
    expect(OFFLINE_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
    expect(isSnapshotWithinRetention(t0, t0)).toBe(true);
    expect(isSnapshotWithinRetention(t0, t0 + OFFLINE_RETENTION_MS - 1)).toBe(true);
    expect(isSnapshotWithinRetention(t0, t0 + OFFLINE_RETENTION_MS)).toBe(true);
    expect(isSnapshotWithinRetention(t0, t0 + OFFLINE_RETENTION_MS + 1)).toBe(false);
    expect(isSnapshotWithinRetention("1765000000000", t0)).toBe(false);
    expect(isSnapshotWithinRetention(0, t0)).toBe(false);
  });

  it("strictly whitelists student dashboard fields and strips sensitive data", () => {
    const storage = makeMemoryStorage();
    const t0 = 1_765_000_000_000;

    // Pass extra sensitive properties to verify runtime whitelist stripping
    const dirtyInput = {
      userId: "stu-1",
      name: "Aarav Patil",
      messId: "MESS-0001",
      roomNumber: "A-101",
      approvalStatus: ApprovalStatus.APPROVED,
      planType: PlanType.MONTHLY,
      planStartDate: "2026-12-01",
      planEndDate: "2026-12-30",
      lifecycleState: "ACTIVE" as const,
      todayMenu: [{ mealType: MealType.LUNCH, dishes: ["Rice", "Chapati", "Dal"], isMealClosed: false }],
      email: "aarav.patil@students.example.com",
      usn: "2BA23CS001",
      phone: "9000000001",
      secret: "TOP_SECRET_HMAC_KEY",
      rotatingToken: "v1.secret.sig",
      code: "QR-1234",
      refundBalancePaise: 4000,
      feePaidCapPaise: 300000,
      amountPaidPaise: 300000,
      otpCode: "123456",
    };

    const saved = saveStudentDashboardSnapshot(dirtyInput, storage, t0);
    expect(saved).not.toBeNull();
    const raw = storage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY) ?? "";
    expect(raw).toContain("Aarav Patil");
    expect(raw).toContain("MESS-0001");
    for (const forbidden of [
      "aarav.patil@students.example.com",
      "2BA23CS001",
      "9000000001",
      "TOP_SECRET_HMAC_KEY",
      "v1.secret.sig",
      "QR-1234",
      "refundBalancePaise",
      "feePaidCapPaise",
      "amountPaidPaise",
      "otpCode",
      "secret",
      "rotatingToken",
    ]) {
      expect(raw).not.toContain(forbidden);
    }

    // Valid before/at 24h, purged right after 24h
    expect(readStudentDashboardSnapshot({ storage, nowMs: t0 + OFFLINE_RETENTION_MS })).not.toBeNull();
    expect(readStudentDashboardSnapshot({ storage, nowMs: t0 + OFFLINE_RETENTION_MS + 1 })).toBeNull();
    expect(storage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
  });

  it("refuses to store snapshots for non-approved students and purges existing snapshots", () => {
    const storage = makeMemoryStorage();
    const t0 = 1_765_000_000_000;

    saveStudentDashboardSnapshot(
      {
        userId: "stu-1",
        name: "Aarav Patil",
        messId: "MESS-0001",
        roomNumber: "A-101",
        approvalStatus: ApprovalStatus.APPROVED,
        planType: PlanType.MONTHLY,
        planStartDate: "2026-12-01",
        planEndDate: "2026-12-30",
        lifecycleState: "ACTIVE",
        todayMenu: [],
      },
      storage,
      t0
    );
    saveMenuSnapshot({ days: [{ mealDate: "2026-12-15", meals: [] }] }, STUDENT_MENU_SNAPSHOT_KEY, storage, t0);

    const res = saveStudentDashboardSnapshot(
      {
        userId: "stu-1",
        name: "Aarav Patil",
        messId: "MESS-0001",
        roomNumber: "A-101",
        approvalStatus: ApprovalStatus.SUSPENDED,
        planType: null,
        planStartDate: null,
        planEndDate: null,
        lifecycleState: "EXPIRED",
        todayMenu: [],
      },
      storage,
      t0 + 1000
    );
    expect(res).toBeNull();
    expect(storage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
    expect(storage.getItem(STUDENT_MENU_SNAPSHOT_KEY)).toBeNull();
  });

  it("clears all student snapshots immediately on account switching (userId mismatch)", () => {
    const storage = makeMemoryStorage();
    const t0 = 1_765_000_000_000;

    saveStudentDashboardSnapshot(
      {
        userId: "stu-1",
        name: "Student One",
        messId: "MESS-0001",
        roomNumber: "A-101",
        approvalStatus: ApprovalStatus.APPROVED,
        planType: PlanType.MONTHLY,
        planStartDate: "2026-12-01",
        planEndDate: "2026-12-30",
        lifecycleState: "ACTIVE",
        todayMenu: [],
      },
      storage,
      t0
    );
    saveMenuSnapshot({ days: [{ mealDate: "2026-12-15", meals: [] }] }, STUDENT_MENU_SNAPSHOT_KEY, storage, t0);

    expect(
      readStudentDashboardSnapshot({ expectedUserId: "stu-2", storage, nowMs: t0 + 5000 })
    ).toBeNull();
    expect(storage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
    expect(storage.getItem(STUDENT_MENU_SNAPSHOT_KEY)).toBeNull();
  });

  it("enforces 24h TTL on menu snapshots and rejects unstamped legacy caches", () => {
    const storage = makeMemoryStorage();
    const t0 = 1_765_000_000_000;

    // Legacy unstamped payload should be purged automatically
    storage.setItem(PUBLIC_MENU_CACHE_KEY, JSON.stringify({ days: [] }));
    expect(readMenuSnapshot(PUBLIC_MENU_CACHE_KEY, storage, t0)).toBeNull();
    expect(storage.getItem(PUBLIC_MENU_CACHE_KEY)).toBeNull();

    saveMenuSnapshot(
      {
        startDate: "2026-12-15",
        endDate: "2026-12-28",
        days: [
          {
            mealDate: "2026-12-15",
            meals: [
              {
                mealType: MealType.BREAKFAST,
                dishes: ["Idli", "Sambar", "Coconut Chutney"],
                isPublished: true,
                isMealClosed: false,
              },
            ],
          },
        ],
      },
      STUDENT_MENU_SNAPSHOT_KEY,
      storage,
      t0
    );

    expect(readMenuSnapshot(STUDENT_MENU_SNAPSHOT_KEY, storage, t0 + OFFLINE_RETENTION_MS)?.menu.days).toHaveLength(1);
    expect(readMenuSnapshot(STUDENT_MENU_SNAPSHOT_KEY, storage, t0 + OFFLINE_RETENTION_MS + 1)).toBeNull();
    expect(storage.getItem(STUDENT_MENU_SNAPSHOT_KEY)).toBeNull();
  });

  it("clears student account snapshots and notifies the service worker on clearAllAccountOfflineData", () => {
    const storage = makeMemoryStorage();
    const postMessage = vi.fn();
    Object.defineProperty(globalThis.navigator, "serviceWorker", {
      configurable: true,
      value: { controller: { postMessage } },
    });

    storage.setItem(STUDENT_DASHBOARD_SNAPSHOT_KEY, "snap");
    storage.setItem(STUDENT_MENU_SNAPSHOT_KEY, "menu");
    storage.setItem(PUBLIC_MENU_CACHE_KEY, "public");

    clearAllAccountOfflineData(storage);

    expect(storage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
    expect(storage.getItem(STUDENT_MENU_SNAPSHOT_KEY)).toBeNull();
    expect(storage.getItem(PUBLIC_MENU_CACHE_KEY)).toBe("public");
    expect(postMessage).toHaveBeenCalledWith({ type: "CLEAR_USER_CACHE" });
  });
});
