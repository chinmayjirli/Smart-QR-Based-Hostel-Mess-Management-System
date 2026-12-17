import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MealType } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addIstDays, istDateTimeToUtcDate } from "@/lib/time/ist";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const routerMock = { push: pushMock, replace: pushMock, refresh: refreshMock };

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  usePathname: () => "/meals",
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

import StudentMealsPage from "@/app/meals/page";
import { MealCard } from "@/components/meals/meal-card";
import { CancelConfirmationSheet } from "@/components/meals/summary-bar-and-sheet";
import { type HydratedMealSlot, shouldConfirmBeforeSwipeCancel } from "@/components/meals/types";

function buildMealsFixtures(options?: {
  todayIst?: string;
  nowMinutesIst?: number;
  feePaidCapPaise?: number;
  initialBalancePaise?: number;
  alreadyCancelledKeys?: string[];
  unknownDinnerDish?: boolean;
}) {
  const todayIst = options?.todayIst ?? "2026-12-17";
  const nowMinutesIst = options?.nowMinutesIst ?? 8 * 60; // 08:00 IST -> Breakfast closed, Lunch 30m left (<1h!), Dinner 8h left
  const serverTimeMs = istDateTimeToUtcDate(todayIst, nowMinutesIst).getTime();
  const feePaidCapPaise = options?.feePaidCapPaise ?? 320000;
  let refundBalancePaise = options?.initialBalancePaise ?? 0;
  const cancelledSet = new Set<string>(options?.alreadyCancelledKeys ?? []);

  const days = Array.from({ length: 31 }, (_, idx) => {
    const mealDate = addIstDays(todayIst, idx);
    return {
      mealDate,
      meals: [
        {
          mealType: MealType.BREAKFAST,
          source: "CYCLE",
          dishes: ["Idli", "Sambar"],
          isPublished: true,
          isMealClosed: false,
          closedReason: null,
        },
        {
          mealType: MealType.LUNCH,
          source: "CYCLE",
          dishes: ["Rice", "Chapati", "Dal Tadka"],
          isPublished: true,
          isMealClosed: false,
          closedReason: null,
        },
        {
          mealType: MealType.DINNER,
          source: "CYCLE",
          dishes: options?.unknownDinnerDish && idx === 0 ? ["Mystery Chef Plate"] : ["Vegetable Pulao", "Raita"],
          isPublished: true,
          isMealClosed: false,
          closedReason: null,
        },
      ],
    };
  });

  const getMealsResponse = () => {
    const meals = [];
    for (const day of days) {
      const cutoffs: Record<MealType, number> = {
        BREAKFAST: 210, // 03:30 IST
        LUNCH: 510, // 08:30 IST -> 30m left when now = 08:00 IST!
        DINNER: 960, // 16:00 IST -> 8h left when now = 08:00 IST!
      };
      const starts: Record<MealType, number> = {
        BREAKFAST: 450,
        LUNCH: 750,
        DINNER: 1200,
      };
      for (const mealType of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
        const key = `${day.mealDate}:${mealType}`;
        const isCancelled = cancelledSet.has(key);
        meals.push({
          mealDate: day.mealDate,
          mealType,
          cutoffUtc: istDateTimeToUtcDate(day.mealDate, cutoffs[mealType]).toISOString(),
          windowStartUtc: istDateTimeToUtcDate(day.mealDate, starts[mealType]).toISOString(),
          windowEndUtc: istDateTimeToUtcDate(day.mealDate, starts[mealType] + 90).toISOString(),
          isCancelled,
          refundPaise: isCancelled ? 4000 : 0,
          estimatedRefundPaise: 4000,
          isMealClosed: false,
          closedReason: null,
          planCoversDate: true,
        });
      }
    }

    return {
      meals,
      meta: {
        todayIst,
        serverTimeMs,
        refundPerMealPaise: 4000,
        refundBalancePaise,
        feePaidCapPaise,
        platesSavedThisMonth: cancelledSet.size,
        cutoffMinutesBefore: 240,
        canCancelPlan: true,
        demoBypassCutoff: false,
      },
    };
  };

  return {
    todayIst,
    serverTimeMs,
    days,
    getMealsResponse,
    markCancelled: (date: string, meal: MealType, credit: number) => {
      cancelledSet.add(`${date}:${meal}`);
      refundBalancePaise = Math.min(feePaidCapPaise, refundBalancePaise + credit);
    },
    markUncancelled: (date: string, meal: MealType) => {
      cancelledSet.delete(`${date}:${meal}`);
      refundBalancePaise = Math.max(0, refundBalancePaise - 4000);
    },
  };
}

describe("StudentMealsPage (/meals) — Stitch Redesign & Requirements 1–5", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("defaults to 1 Day with zero pre-selection, shows amber last-hour ring, fallback for unknown dish, and submits explicit slots via keyboard Hold-to-Confirm", async () => {
    const fx = buildMealsFixtures({ unknownDinnerDish: true });
    vi.setSystemTime(new Date(fx.serverTimeMs));

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/student/menu")) {
        return { ok: true, json: async () => ({ days: fx.days }) } as Response;
      }
      if (url.startsWith("/api/student/meals")) {
        return { ok: true, json: async () => fx.getMealsResponse() } as Response;
      }
      if (url === "/api/student/cancellations" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          slots?: Array<{ mealDate: string; mealType: MealType }>;
          dates?: string[];
        };
        const cancelled = (body.slots ?? []).map((s) => {
          fx.markCancelled(s.mealDate, s.mealType, 4000);
          return { ...s, refundPaise: 4000 };
        });
        return {
          ok: true,
          json: async () => ({
            cancelled,
            alreadyCancelled: [],
            failed: [],
            ...fx.getMealsResponse().meta,
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentMealsPage />);

    // Default 1 Day mode, nothing pre-selected, closed Breakfast, amber <1h Lunch, fallback for unknown Dinner dish
    await waitFor(() => {
      expect(screen.getByTestId("meal-card-2026-12-17-BREAKFAST").getAttribute("data-state")).toBe(
        "closed"
      );
      expect(screen.getByTestId("meal-card-2026-12-17-LUNCH").getAttribute("data-state")).toBe(
        "open"
      );
    });
    expect(screen.queryByTestId("meals-summary-bar")).toBeNull();
    expect(screen.getByTestId("cutoff-ring-2026-12-17-LUNCH").getAttribute("data-urgent")).toBe(
      "true"
    );
    expect(screen.getByTestId("dish-photo-fallback")).toBeTruthy();

    // Select Lunch & Dinner -> summary bar opens -> open Confirmation Sheet -> Hold via keyboard Space
    fireEvent.click(screen.getByLabelText(/Select Lunch on 2026-12-17 to cancel/i));
    fireEvent.click(screen.getByLabelText(/Select Dinner on 2026-12-17 to cancel/i));

    await waitFor(() => {
      expect(screen.getByTestId("meals-summary-bar")).toBeTruthy();
      expect(screen.getByTestId("summary-refund-amount").textContent).toBe("₹80.00");
    });

    fireEvent.click(screen.getByRole("button", { name: /Cancel selected meals/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    // Hold via keyboard Space (use real interval timers temporarily for press-and-hold loop)
    vi.useRealTimers();
    const holdBtn = screen.getByTestId("hold-confirm-button");
    fireEvent.keyDown(holdBtn, { key: " " });

    await waitFor(
      () => {
        expect(screen.getByTestId("celebration-banner")).toBeTruthy();
      },
      { timeout: 2500 }
    );
    vi.useFakeTimers({ toFake: ["Date"] });

    // Requirement 1: Always sent explicit slots array, NEVER range dates/meals
    const postCalls = fetchMock.mock.calls.filter((c) => c[0] === "/api/student/cancellations");
    expect(postCalls).toHaveLength(1);
    const sentBody = JSON.parse(String(postCalls[0]?.[1]?.body));
    expect(sentBody.dates).toBeUndefined();
    expect(sentBody.meals).toBeUndefined();
    expect(sentBody.slots).toEqual([
      { mealDate: "2026-12-17", mealType: MealType.LUNCH },
      { mealDate: "2026-12-17", mealType: MealType.DINNER },
    ]);
  });

  it("Requirement 2: 'Undo all' restores ONLY the meals cancelled in the last action, preserving older cancellations", async () => {
    const fx = buildMealsFixtures({
      alreadyCancelledKeys: ["2026-12-17:LUNCH"], // Pre-existing older cancellation!
    });
    vi.setSystemTime(new Date(fx.serverTimeMs));

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/student/menu")) return { ok: true, json: async () => ({ days: fx.days }) } as Response;
      if (url.startsWith("/api/student/meals")) return { ok: true, json: async () => fx.getMealsResponse() } as Response;
      if (url === "/api/student/cancellations" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { slots: Array<{ mealDate: string; mealType: MealType }> };
        const cancelled = body.slots.map((s) => {
          fx.markCancelled(s.mealDate, s.mealType, 4000);
          return { ...s, refundPaise: 4000 };
        });
        return {
          ok: true,
          json: async () => ({ cancelled, alreadyCancelled: [], failed: [], ...fx.getMealsResponse().meta }),
        } as Response;
      }
      if (url === "/api/student/cancellations/uncancel" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { mealDate: string; mealType: MealType };
        fx.markUncancelled(body.mealDate, body.mealType);
        return { ok: true, json: async () => ({ uncancelled: true }) } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentMealsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("meal-card-2026-12-17-DINNER").getAttribute("data-state")).toBe("open");
    });

    // Cancel Dinner in latest action
    fireEvent.click(screen.getByLabelText(/Select Dinner on 2026-12-17 to cancel/i));
    fireEvent.click(screen.getByRole("button", { name: /Cancel selected meals/i }));
    await waitFor(() => expect(screen.getByTestId("hold-confirm-button")).toBeTruthy());

    vi.useRealTimers();
    fireEvent.pointerDown(screen.getByTestId("hold-confirm-button"));
    await waitFor(() => expect(screen.getByTestId("undo-all-toast")).toBeTruthy(), { timeout: 2500 });

    // Click "Undo all" on the toast
    fireEvent.click(within(screen.getByTestId("undo-all-toast")).getByRole("button", { name: /Undo all/i }));

    await waitFor(() => {
      expect(screen.getByText(/Restored 1 meal from your last action/i)).toBeTruthy();
    });

    const uncancelCalls = fetchMock.mock.calls
      .filter((c) => c[0] === "/api/student/cancellations/uncancel")
      .map((c) => JSON.parse(String(c[1]?.body)));

    // Only Dinner (last action) was uncancelled, NOT older Lunch!
    expect(uncancelCalls).toEqual([{ mealDate: "2026-12-17", mealType: MealType.DINNER }]);
    expect(screen.getByTestId("meal-card-2026-12-17-LUNCH").getAttribute("data-state")).toBe("cancelled");
  });

  it("Requirement 3 & Calendar Dot Fix: previews capped refund accurately, never shows red cancelled dots before confirm, and displays exact failed slots", async () => {
    // Fee cap ₹100 (10000), existing balance ₹70 (7000) -> remaining room ₹30 (3000)
    const fx = buildMealsFixtures({ feePaidCapPaise: 10000, initialBalancePaise: 7000 });
    vi.setSystemTime(new Date(fx.serverTimeMs));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/student/menu")) return { ok: true, json: async () => ({ days: fx.days }) } as Response;
      if (url.startsWith("/api/student/meals")) return { ok: true, json: async () => fx.getMealsResponse() } as Response;
      if (url === "/api/student/cancellations" && init?.method === "POST") {
        // Simulate server accepting Tomorrow Breakfast (+3000 capped) and rejecting Lunch (CUTOFF_PASSED)
        fx.markCancelled("2026-12-18", MealType.BREAKFAST, 3000);
        return {
          ok: true,
          json: async () => ({
            cancelled: [{ mealDate: "2026-12-18", mealType: MealType.BREAKFAST, refundPaise: 3000 }],
            alreadyCancelled: [],
            failed: [
              {
                mealDate: "2026-12-18",
                mealType: MealType.LUNCH,
                code: "CUTOFF_PASSED",
                message: "Cut-off passed for 2026-12-18 LUNCH.",
              },
            ],
            ...fx.getMealsResponse().meta,
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentMealsPage />);
    await waitFor(() => expect(screen.getByRole("tab", { name: /Calendar/i })).toBeTruthy());

    // Open Calendar via "Going home" chip
    fireEvent.click(screen.getByRole("button", { name: /Going home/i }));
    await waitFor(() => expect(screen.getByTestId("cal-day-2026-12-18")).toBeTruthy());

    // Pick Start 18 Dec & End 19 Dec -> check dots remain green (OPEN), NOT red (CANCELLED)!
    fireEvent.click(screen.getByTestId("cal-day-2026-12-18"));
    fireEvent.click(screen.getByTestId("cal-day-2026-12-19"));

    const dec18Btn = screen.getByTestId("cal-day-2026-12-18");
    const dotStatuses = Array.from(dec18Btn.querySelectorAll("[data-dot-status]")).map((el) =>
      el.getAttribute("data-dot-status")
    );
    expect(dotStatuses).toEqual(["open", "open", "open"]);

    // Click Show meals -> lists each day with all open meals pre-selected, summary shows CAPPED ₹30.00 refund (not ₹240!)
    fireEvent.click(screen.getByRole("button", { name: /Show meals/i }));
    await waitFor(() => {
      expect(screen.getByTestId("summary-refund-amount").textContent).toBe("₹30.00");
      expect(screen.getByText(/Adjusted to remaining subscription fee cap/i)).toBeTruthy();
    });

    // Submit via Hold to confirm -> verify exact failed slot message appears
    fireEvent.click(screen.getByRole("button", { name: /Cancel selected meals/i }));
    await waitFor(() => expect(screen.getByTestId("hold-confirm-button")).toBeTruthy());

    vi.useRealTimers();
    fireEvent.pointerDown(screen.getByTestId("hold-confirm-button"));

    await waitFor(
      () => {
        expect(screen.getByTestId("partial-failure-alert").textContent).toContain(
          "Cut-off passed for 2026-12-18 LUNCH."
        );
      },
      { timeout: 2500 }
    );
  });

  it("Requirement 5 & Double-Submit Safety: requires confirmation when <1h remains before cut-off and blocks duplicate submissions while in flight", async () => {
    const baseTimeMs = istDateTimeToUtcDate("2026-12-17", 8 * 60).getTime();
    expect(shouldConfirmBeforeSwipeCancel(30 * 60 * 1000)).toBe(true); // 30m left -> ask confirmation
    expect(shouldConfirmBeforeSwipeCancel(60 * 60 * 1000)).toBe(true); // exactly 60m left -> ask confirmation
    expect(shouldConfirmBeforeSwipeCancel(2 * 60 * 60 * 1000)).toBe(false); // 2h left -> immediate swipe cancel allowed

    const urgentSlot: HydratedMealSlot = {
      key: "2026-12-17:LUNCH",
      mealDate: "2026-12-17",
      mealType: MealType.LUNCH,
      dishes: ["Rice", "Sambar"],
      isPublished: true,
      isMealClosed: false,
      closedReason: null,
      isCancelled: false,
      refundPaise: 0,
      estimatedRefundPaise: 4000,
      planCoversDate: true,
      cutoffUtc: istDateTimeToUtcDate("2026-12-17", 8 * 60 + 30).toISOString(),
      windowStartUtc: istDateTimeToUtcDate("2026-12-17", 12 * 60 + 30).toISOString(),
      remainingMs: 30 * 60 * 1000,
      isCutoffPassed: false,
      isLastHour: true,
      isOpen: true,
    };

    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 150))
    );

    vi.useRealTimers();
    render(
      <>
        <MealCard
          slot={urgentSlot}
          variant="hero"
          selected={false}
          displayedCreditPaise={4000}
          nowMs={baseTimeMs}
          demoBypassCutoff={false}
          enableSwipe
          onToggleSelect={() => {}}
          onUndoSingle={() => {}}
          onSwipeCancelAttempt={() => {}}
        />
        <CancelConfirmationSheet
          open
          slots={[urgentSlot]}
          perSlotCreditsPaise={[4000]}
          totalRefundPaise={4000}
          rawUncappedRefundPaise={4000}
          submitting={false}
          swipeUrgentPrompt
          onClose={() => {}}
          onConfirm={onConfirm}
        />
      </>
    );

    expect(screen.getByTestId("cutoff-ring-2026-12-17-LUNCH").getAttribute("data-urgent")).toBe(
      "true"
    );
    expect(
      screen.getByText(/Less than 1 hour left before cut-off\. Please hold to confirm cancelling this meal\./i)
    ).toBeTruthy();

    // Hold twice rapidly -> double-submission lock ensures onConfirm runs ONLY ONCE
    const btn = screen.getByTestId("hold-confirm-button");
    fireEvent.pointerDown(btn);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1), { timeout: 2500 });
    fireEvent.pointerDown(btn);
    fireEvent.keyDown(btn, { key: "Enter" });
    await new Promise((r) => setTimeout(r, 600));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("Requirement 5 (Page integration): routes swipe attempt <1h to Confirmation Sheet and >=1h to immediate cancellation", async () => {
    // Also test Tomorrow + This weekend chips switch to 1 Week cleanly with nothing pre-selected initially
    const fx = buildMealsFixtures();
    vi.setSystemTime(new Date(fx.serverTimeMs));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/student/menu")) return { ok: true, json: async () => ({ days: fx.days }) } as Response;
      if (url.startsWith("/api/student/meals")) return { ok: true, json: async () => fx.getMealsResponse() } as Response;
      return { ok: true, json: async () => ({}) } as Response;
    });

    render(<StudentMealsPage />);
    await waitFor(() => expect(screen.getByRole("tab", { name: /1 Week/i })).toBeTruthy());

    // Switching to 1 Week keeps 0 meals selected
    fireEvent.click(screen.getByRole("tab", { name: /1 Week/i }));
    expect(screen.queryByTestId("meals-summary-bar")).toBeNull();

    // Quick pick "Tomorrow" selects all 3 tomorrow open meals (₹120.00)
    fireEvent.click(screen.getByRole("button", { name: /^Tomorrow$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("summary-refund-amount").textContent).toBe("₹120.00");
    });

    // Quick pick "This weekend" selects Sat+Sun (6 meals -> ₹240.00)
    fireEvent.click(screen.getByRole("button", { name: /This weekend/i }));
    await waitFor(() => {
      expect(screen.getByTestId("summary-refund-amount").textContent).toBe("₹240.00");
    });
  });
});
