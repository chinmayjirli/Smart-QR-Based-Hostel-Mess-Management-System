import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApprovalStatus, MealType, PlanType, SubscriptionStatus } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { istDateTimeToUtcDate } from "@/lib/time/ist";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const routerMock = { push: pushMock, replace: pushMock, refresh: refreshMock };

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  usePathname: () => "/dashboard",
}));

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn(async (token: string) => `data:image/png;base64,MOCK_QR_${token}`),
  },
}));

vi.mock("@/components/realtime/realtime-provider", () => ({
  RealtimeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  RealtimeBridge: () => null,
  useRealtimeStatus: () => ({
    status: "live" as const,
    lastSeq: 0,
    lastSyncedAt: null,
    lastEvent: null,
    disconnect: () => {},
    syncNow: async () => {},
    subscribe: () => () => {},
    subscribeResync: () => () => {},
  }),
  useRealtimeEvent: () => {},
  useRealtimeResync: () => {},
}));

import StudentDashboardPage from "@/app/dashboard/page";
import { QrCountdownRing } from "@/components/qr/qr-countdown-ring";

function buildDashboardFixtures(mealDate: string, tomorrowDate: string, mealTimeIstMin: number) {
  const serverTimeMs = istDateTimeToUtcDate(mealDate, mealTimeIstMin).getTime();

  const profilePayload = {
    id: "student-1",
    name: "Aarav Patil",
    email: "aarav.patil@students.example.com",
    usn: "2BA23CS001",
    releasedUsn: null,
    messId: "MESS-0001",
    roomNumber: "B-204",
    approvalStatus: ApprovalStatus.APPROVED,
    rejectionReason: null,
    suspensionReason: null,
    submittedAt: "2026-12-01T06:00:00.000Z",
    renewalRequestedAt: null,
    photoThumbUrl: "/images/dishes/dosa.webp",
    refundBalancePaise: 4000,
    feePaidCapPaise: 320000,
    unreadNotifications: 1,
    lifecycle: {
      state: "ACTIVE",
      daysUntilEnd: 20,
      graceEndDate: null,
      canViewAndEat: true,
      canCancel: true,
    },
    subscriptions: [
      {
        id: "sub-1",
        planType: PlanType.MONTHLY,
        amountPaidPaise: 320000,
        paymentMode: "UPI",
        referenceNote: null,
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        graceDays: 5,
        status: SubscriptionStatus.ACTIVE,
      },
    ],
  };

  const menuPayload = {
    days: [
      {
        mealDate,
        meals: [
          { mealType: MealType.BREAKFAST, dishes: ["Masala Dosa", "Chutney"], isMealClosed: false },
          { mealType: MealType.LUNCH, dishes: ["Chapati", "Dal Tadka", "Curd"], isMealClosed: false },
          { mealType: MealType.DINNER, dishes: ["Vegetable Pulao", "Cucumber Raita"], isMealClosed: false },
        ],
      },
      {
        mealDate: tomorrowDate,
        meals: [
          { mealType: MealType.BREAKFAST, dishes: ["Idli", "Sambar"], isMealClosed: false },
          { mealType: MealType.LUNCH, dishes: ["Chapati", "Sambar"], isMealClosed: false },
          { mealType: MealType.DINNER, dishes: ["Chapati", "Paneer Butter Masala"], isMealClosed: false },
        ],
      },
    ],
  };

  let dinnerCancelled = false;
  const mealsPayload = () => ({
    meals: [
      {
        mealDate,
        mealType: MealType.BREAKFAST,
        cutoffUtc: istDateTimeToUtcDate(mealDate, 210).toISOString(),
        windowStartUtc: istDateTimeToUtcDate(mealDate, 450).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 630).toISOString(),
        isCancelled: false,
        refundPaise: 4000,
      },
      {
        mealDate,
        mealType: MealType.LUNCH,
        cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
        windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
        isCancelled: false,
        refundPaise: 6000,
      },
      {
        mealDate,
        mealType: MealType.DINNER,
        cutoffUtc: istDateTimeToUtcDate(mealDate, 960).toISOString(),
        windowStartUtc: istDateTimeToUtcDate(mealDate, 1200).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 1290).toISOString(),
        isCancelled: dinnerCancelled,
        refundPaise: 6000,
      },
    ],
  });

  const qrPayload = {
    mealDate,
    serverTimeMs,
    todayIst: mealDate,
    eligible: true,
    ineligibleReason: null,
    recommendedMealType: MealType.LUNCH,
    meals: [
      {
        mealDate,
        mealType: MealType.BREAKFAST,
        label: "Breakfast",
        timingIst: "7:30 AM – 10:30 AM IST",
        cutoffUtc: istDateTimeToUtcDate(mealDate, 210).toISOString(),
        cutoffIstLabel: "16 Dec 2026, 3:30 am IST",
        windowStartUtc: istDateTimeToUtcDate(mealDate, 450).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 630).toISOString(),
        availabilityStatus: "WINDOW_ENDED",
        passStatus: "NO_SHOW",
        servedAt: null,
        statusMessage: "This meal serving window has already ended.",
        canOpenQr: false,
      },
      {
        mealDate,
        mealType: MealType.LUNCH,
        label: "Lunch",
        timingIst: "12:30 PM – 3:00 PM IST",
        cutoffUtc: istDateTimeToUtcDate(mealDate, 510).toISOString(),
        cutoffIstLabel: "16 Dec 2026, 8:30 am IST",
        windowStartUtc: istDateTimeToUtcDate(mealDate, 750).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 900).toISOString(),
        availabilityStatus: "READY",
        passStatus: "ISSUED",
        servedAt: null,
        statusMessage: "Your Lunch QR Pass is Ready.",
        canOpenQr: true,
      },
      {
        mealDate,
        mealType: MealType.DINNER,
        label: "Dinner",
        timingIst: "8:00 PM – 9:30 PM IST",
        cutoffUtc: istDateTimeToUtcDate(mealDate, 960).toISOString(),
        cutoffIstLabel: "16 Dec 2026, 4:00 pm IST",
        windowStartUtc: istDateTimeToUtcDate(mealDate, 1200).toISOString(),
        windowEndUtc: istDateTimeToUtcDate(mealDate, 1290).toISOString(),
        availabilityStatus: "BEFORE_CUTOFF",
        passStatus: null,
        servedAt: null,
        statusMessage: "Your QR pass will be available after the booking cutoff.",
        canOpenQr: false,
      },
    ],
  };

  return {
    serverTimeMs,
    profilePayload,
    menuPayload,
    mealsPayload,
    qrPayload,
    setDinnerCancelled: (val: boolean) => {
      dinnerCancelled = val;
    },
  };
}

describe("StudentDashboardPage — UX, Motion, IST Sync, Meal Actions & Navigation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("aligns Hero badge, Live IST Clock, Today's Menu auto-tab with manual override reset, one-tap Cancel/Restore & More drawer", async () => {
    const today = "2026-12-16";
    const tomorrow = "2026-12-17";
    // Freeze clock at 13:45 IST (Lunch Active, Dinner cancellable before 4:00 PM IST cutoff)
    const fixtures = buildDashboardFixtures(today, tomorrow, 13 * 60 + 45);
    vi.setSystemTime(new Date(fixtures.serverTimeMs));

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/student/profile") {
        return { ok: true, json: async () => fixtures.profilePayload } as Response;
      }
      if (url.startsWith("/api/student/menu")) {
        return { ok: true, json: async () => fixtures.menuPayload } as Response;
      }
      if (url.startsWith("/api/student/meals")) {
        return { ok: true, json: async () => fixtures.mealsPayload() } as Response;
      }
      if (url === "/api/student/cancellations" && init?.method === "POST") {
        fixtures.setDinnerCancelled(true);
        return { ok: true, json: async () => ({ cancelled: 1 }) } as Response;
      }
      if (url === "/api/student/cancellations/uncancel" && init?.method === "POST") {
        fixtures.setDinnerCancelled(false);
        return { ok: true, json: async () => ({ restored: true }) } as Response;
      }
      if (url === "/api/student/qr" && (!init?.method || init.method === "GET")) {
        return { ok: true, json: async () => fixtures.qrPayload } as Response;
      }
      if (url === "/api/student/qr" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            pass: {
              id: "pass-l-1",
              code: "lunch1234",
              secret: "0123456789abcdef0123456789abcdef",
              status: "ISSUED",
              mealDate: today,
              mealType: MealType.LUNCH,
              servedAt: null,
            },
            rotatingToken: "v1.lunch1234.12345.0123456789abcdef",
            secondsRemaining: 24,
            serverTimeMs: fixtures.serverTimeMs,
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    const { container } = render(<StudentDashboardPage />);

    // Hero renders name, Lunch Active, and live IST clock
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Hi, Aarav/i })).toBeTruthy();
      expect(screen.getByText("Lunch Active")).toBeTruthy();
      expect(screen.getByTestId("live-ist-clock").textContent?.toLowerCase()).toContain("1:45:00 pm");
    });

    // Today's Menu automatically follows active Lunch menu items + dish thumbnails
    expect(screen.getByText("Dal Tadka")).toBeTruthy();
    const dalImg = container.querySelector(
      'img[src="/images/dishes/sambar-dal.webp"]'
    ) as HTMLImageElement | null;
    expect(dalImg).toBeTruthy();

    // Manual override to Breakfast -> shows "Follow current meal" control and Breakfast dishes
    const menuHeading = screen.getByRole("heading", { name: /Today's Menu/i });
    const menuCard = menuHeading.closest("article")!;
    fireEvent.click(within(menuCard).getByRole("button", { name: /^Breakfast$/i }));
    await waitFor(() => {
      expect(screen.getByText("Masala Dosa")).toBeTruthy();
      expect(screen.getByRole("button", { name: /Follow current meal/i })).toBeTruthy();
    });

    // Click "Follow current meal" restores Lunch tab
    fireEvent.click(screen.getByRole("button", { name: /Follow current meal/i }));
    await waitFor(() => {
      expect(screen.getByText("Dal Tadka")).toBeTruthy();
    });

    // One-tap Cancel Meal on Dinner
    const cancelBtn = screen.getByRole("button", { name: /^Cancel Meal$/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.getByText(/Dinner cancelled · refund credit updated/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: /^Restore Meal$/i })).toBeTruthy();
    });

    // Prevent duplicate submit and test Restore Meal
    const restoreBtn = screen.getByRole("button", { name: /^Restore Meal$/i });
    fireEvent.click(restoreBtn);
    await waitFor(() => {
      expect(screen.getByText(/Dinner restored for today/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: /^Cancel Meal$/i })).toBeTruthy();
    });

    expect(
      fetchMock.mock.calls.filter((c) => c[0] === "/api/student/cancellations")
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter((c) => c[0] === "/api/student/cancellations/uncancel")
    ).toHaveLength(1);

    // Sticky mobile nav + unified More drawer navigation (mobile bar may coexist in JSDOM alongside desktop links)
    expect(screen.getByRole("button", { name: /Toggle quick navigation menu/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Toggle quick navigation menu/i }));
    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: /^Guests$/i }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /^Complaints$/i }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /^Settings$/i }).length).toBeGreaterThan(0);
    });
  });

  it("shows server rejection error clearly on failed cancellation and never spoofs cancelled state", async () => {
    const today = "2026-12-16";
    const tomorrow = "2026-12-17";
    const fixtures = buildDashboardFixtures(today, tomorrow, 13 * 60 + 45);
    vi.setSystemTime(new Date(fixtures.serverTimeMs));

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/student/profile") return { ok: true, json: async () => fixtures.profilePayload } as Response;
      if (url.startsWith("/api/student/menu")) return { ok: true, json: async () => fixtures.menuPayload } as Response;
      if (url.startsWith("/api/student/meals")) return { ok: true, json: async () => fixtures.mealsPayload() } as Response;
      if (url === "/api/student/qr" && (!init?.method || init.method === "GET")) {
        return { ok: true, json: async () => fixtures.qrPayload } as Response;
      }
      if (url === "/api/student/qr" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            pass: {
              id: "pass-l-2",
              code: "lunch5678",
              secret: "0123456789abcdef0123456789abcdef",
              status: "ISSUED",
              mealDate: today,
              mealType: MealType.LUNCH,
              servedAt: null,
            },
            rotatingToken: "v1.lunch5678.12345.0123456789abcdef",
            secondsRemaining: 24,
            serverTimeMs: fixtures.serverTimeMs,
          }),
        } as Response;
      }
      if (url === "/api/student/cancellations" && init?.method === "POST") {
        return {
          ok: false,
          json: async () => ({ error: { message: "Cutoff has passed for Dinner." } }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentDashboardPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Cancel Meal$/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Cancel Meal$/i }));
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((c) => c[0] === "/api/student/cancellations")
      ).toBe(true);
    });
    await waitFor(
      () => {
        expect(screen.getByText(/Cutoff has passed for Dinner/i)).toBeTruthy();
      },
      { timeout: 3000 }
    );
    expect(screen.getByRole("button", { name: /^Cancel Meal$/i })).toBeTruthy();
  });

  it("switches Today's Menu to Tomorrow's Breakfast after 9:30 PM IST dinner window ends", async () => {
    const today = "2026-12-16";
    const tomorrow = "2026-12-17";
    const fixtures = buildDashboardFixtures(today, tomorrow, 22 * 60 + 10);
    vi.setSystemTime(new Date(fixtures.serverTimeMs));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/student/profile") return { ok: true, json: async () => fixtures.profilePayload } as Response;
      if (url.startsWith("/api/student/menu")) return { ok: true, json: async () => fixtures.menuPayload } as Response;
      if (url.startsWith("/api/student/meals")) return { ok: true, json: async () => fixtures.mealsPayload() } as Response;
      if (url === "/api/student/qr" && (!init?.method || init.method === "GET")) {
        return { ok: true, json: async () => fixtures.qrPayload } as Response;
      }
      if (url === "/api/student/qr" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            pass: {
              id: "pass-l-2",
              code: "lunch5678",
              secret: "0123456789abcdef0123456789abcdef",
              status: "ISSUED",
              mealDate: today,
              mealType: MealType.LUNCH,
              servedAt: null,
            },
            rotatingToken: "v1.lunch5678.12345.0123456789abcdef",
            secondsRemaining: 24,
            serverTimeMs: fixtures.serverTimeMs,
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentDashboardPage />);
    await waitFor(() => {
      expect(screen.getByText("Next: Tomorrow's Breakfast")).toBeTruthy();
      expect(screen.getByText("Tomorrow")).toBeTruthy();
      expect(screen.getByText("Idli")).toBeTruthy();
    });
  });

  it("renders QrCountdownRing green (>15s), amber (5-15s), red (<5s), and ended states accurately", () => {
    const { rerender } = render(<QrCountdownRing secondsRemaining={22} />);
    expect(screen.getByTestId("qr-countdown-ring").getAttribute("data-tone")).toBe("fresh");

    rerender(<QrCountdownRing secondsRemaining={10} />);
    expect(screen.getByTestId("qr-countdown-ring").getAttribute("data-tone")).toBe("rotating-soon");

    rerender(<QrCountdownRing secondsRemaining={3} />);
    expect(screen.getByTestId("qr-countdown-ring").getAttribute("data-tone")).toBe("expiring");

    rerender(<QrCountdownRing secondsRemaining={0} ended />);
    expect(screen.getByTestId("qr-countdown-ring").getAttribute("data-tone")).toBe("ended");
  });
});
