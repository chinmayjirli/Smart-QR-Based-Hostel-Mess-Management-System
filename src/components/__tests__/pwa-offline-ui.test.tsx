import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalStatus, MealType, PlanType } from "@prisma/client";
import {
  saveMenuSnapshot,
  saveStudentDashboardSnapshot,
  STUDENT_DASHBOARD_SNAPSHOT_KEY,
  STUDENT_MENU_SNAPSHOT_KEY,
} from "@/lib/pwa/offline-cache";

const { mockPush, mockReplace, mockRefresh } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockReplace: vi.fn(),
  mockRefresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: mockRefresh }),
  usePathname: () => "/dashboard",
}));

vi.mock("@/components/layout/student-shell", () => ({
  StudentShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="student-shell">{children}</div>
  ),
}));

vi.mock("@/components/realtime/realtime-provider", () => ({
  RealtimeBridge: () => null,
}));

import StudentDashboardPage from "@/app/dashboard/page";
import StudentMenuPage from "@/app/menu/page";
import StudentSettingsPage from "@/app/settings/page";

describe("PWA Phase 3 — Student Dashboard, Menu, and Settings Offline UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders 24h cached dashboard snapshot offline, disables QR and mutations, and omits cap/refunds", async () => {
    saveStudentDashboardSnapshot({
      userId: "stu-1",
      name: "Ananya Rao",
      messId: "MESS-0012",
      roomNumber: "B-204",
      approvalStatus: ApprovalStatus.APPROVED,
      planType: PlanType.SEMESTER,
      planStartDate: "2026-08-01",
      planEndDate: "2026-12-31",
      lifecycleState: "ACTIVE",
      todayMenu: [
        {
          mealType: MealType.LUNCH,
          dishes: ["Rice", "Chapati", "Dal Tadka"],
          isMealClosed: false,
        },
      ],
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network offline"));

    render(<StudentDashboardPage />);

    await waitFor(() => {
      expect(screen.getByText(/Offline mode — showing basic snapshot/i)).toBeTruthy();
    });

    expect(screen.getAllByText(/MESS-0012/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Room B-204/i)).toBeTruthy();
    const qrBtn = screen.getByRole("button", { name: /QR Pass Requires Internet/i });
    expect((qrBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Cap ₹/i)).toBeNull();
  });

  it("purges offline student snapshots on 401 authentication failure", async () => {
    saveStudentDashboardSnapshot({
      userId: "stu-1",
      name: "Ananya Rao",
      messId: "MESS-0012",
      roomNumber: "B-204",
      approvalStatus: ApprovalStatus.APPROVED,
      planType: PlanType.MONTHLY,
      planStartDate: "2026-12-01",
      planEndDate: "2026-12-30",
      lifecycleState: "ACTIVE",
      todayMenu: [],
    });
    saveMenuSnapshot({ days: [{ mealDate: "2026-12-15", meals: [] }] }, STUDENT_MENU_SNAPSHOT_KEY);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Unauthorized" } }), { status: 401 })
    );

    render(<StudentDashboardPage />);

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/login?expired=1");
    });

    expect(window.localStorage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
    expect(window.localStorage.getItem(STUDENT_MENU_SNAPSHOT_KEY)).toBeNull();
  });

  it("loads the 24h cached 14-day menu when /menu is opened offline", async () => {
    saveMenuSnapshot(
      {
        days: [
          {
            mealDate: "2026-12-15",
            cycleDayNumber: 1,
            cycleWeek: 1,
            rotationWeek: 1,
            meals: [
              {
                mealType: MealType.BREAKFAST,
                dishes: ["Idli", "Sambar", "Coconut Chutney"],
                isPublished: true,
                isMealClosed: false,
              },
              {
                mealType: MealType.LUNCH,
                dishes: ["Rice", "Chapati", "Sambar", "Beans Palya", "Rasam", "Curd"],
                isPublished: true,
                isMealClosed: false,
              },
              {
                mealType: MealType.DINNER,
                dishes: ["Chapati", "Vegetable Kurma", "Rice"],
                isPublished: true,
                isMealClosed: false,
              },
            ],
          },
        ],
      },
      STUDENT_MENU_SNAPSHOT_KEY
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));

    render(<StudentMenuPage />);

    await waitFor(() => {
      expect(screen.getByText(/Offline mode — showing 24-hour cached menu snapshot/i)).toBeTruthy();
    });

    expect(screen.getByText("Idli")).toBeTruthy();
    expect(screen.getByText("Beans Palya")).toBeTruthy();
    expect(screen.getByText("Vegetable Kurma")).toBeTruthy();
  });

  it("lets students inspect and clear 24h offline snapshots from Student Settings", async () => {
    saveStudentDashboardSnapshot({
      userId: "stu-1",
      name: "Ananya Rao",
      messId: "MESS-0012",
      roomNumber: "B-204",
      approvalStatus: ApprovalStatus.APPROVED,
      planType: PlanType.MONTHLY,
      planStartDate: "2026-12-01",
      planEndDate: "2026-12-30",
      lifecycleState: "ACTIVE",
      todayMenu: [],
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Offline"));

    render(<StudentSettingsPage />);

    await waitFor(() => {
      expect(screen.getByText("Ananya Rao")).toBeTruthy();
    });

    const clearBtn = screen.getByRole("button", { name: /Clear Offline Data/i });
    fireEvent.click(clearBtn);

    expect(window.localStorage.getItem(STUDENT_DASHBOARD_SNAPSHOT_KEY)).toBeNull();
    expect(screen.getByText(/Offline dashboard and menu snapshots cleared/i)).toBeTruthy();
  });
});
