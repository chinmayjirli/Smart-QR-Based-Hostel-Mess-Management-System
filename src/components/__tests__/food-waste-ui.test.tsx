import React from "react";
import { MealType } from "@prisma/client";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FoodWastePanel } from "@/components/admin/ai/food-waste-panel";

describe("Phase 6 — FoodWastePanel UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("displays insufficient-data banner cleanly, creates a new record, and submits an audited correction", async () => {
    let logs: Array<{
      id: string;
      mealDate: string;
      mealType: MealType;
      preparedServings: number;
      servedServings: number;
      servedExceedsPreparedException: string | null;
      leftoverFoodKg: number;
      comparablePreparedKg: number | null;
      ingredientWastageJson: unknown;
      notes: string | null;
      revisionCount: number;
      createdAt: string;
      updatedAt: string;
    }> = [
      {
        id: "waste_1",
        mealDate: "2026-12-14",
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 95,
        servedExceedsPreparedException: null,
        leftoverFoodKg: 2.5,
        comparablePreparedKg: null,
        ingredientWastageJson: null,
        notes: "Initial test entry",
        revisionCount: 1,
        createdAt: "2026-12-14T10:00:00.000Z",
        updatedAt: "2026-12-14T10:00:00.000Z",
      },
    ];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.endsWith("/api/admin/waste") && method === "GET") {
        const totalPrep = logs.reduce((s, r) => s + r.preparedServings, 0);
        const totalServed = logs.reduce((s, r) => s + r.servedServings, 0);
        const totalLeft = Number(logs.reduce((s, r) => s + r.leftoverFoodKg, 0).toFixed(3));
        return new Response(
          JSON.stringify({
            analytics: {
              range: {
                startDate: "2026-11-16",
                endDate: "2026-12-15",
                totalDays: 30,
                totalMealSlotsInRange: 90,
                loggedMealSlots: logs.length,
                unloggedMealSlots: 90 - logs.length,
                zeroLeftoverSlots: logs.filter((l) => l.leftoverFoodKg === 0).length,
              },
              hasSufficientTrendData: logs.length >= 3,
              statusMessage:
                logs.length >= 3 ? null : "Insufficient data for food-waste analysis.",
              totals: {
                totalPreparedServings: totalPrep,
                totalServedServings: totalServed,
                totalLeftoverFoodKg: totalLeft,
                comparableWeightSampleCount: 0,
                comparableLeftoverFoodKg: 0,
                comparablePreparedFoodKg: 0,
                weightWastePercentage: null,
                wastePercentageUnavailableReason:
                  "Comparable prepared food weight (kg) has not been recorded for these meals.",
              },
              byMealType: [
                {
                  mealType: MealType.BREAKFAST,
                  loggedCount: 0,
                  preparedServings: 0,
                  servedServings: 0,
                  leftoverFoodKg: 0,
                  comparableWeightSampleCount: 0,
                  weightWastePercentage: null,
                },
                {
                  mealType: MealType.LUNCH,
                  loggedCount: logs.length,
                  preparedServings: totalPrep,
                  servedServings: totalServed,
                  leftoverFoodKg: totalLeft,
                  comparableWeightSampleCount: 0,
                  weightWastePercentage: null,
                },
                {
                  mealType: MealType.DINNER,
                  loggedCount: 0,
                  preparedServings: 0,
                  servedServings: 0,
                  leftoverFoodKg: 0,
                  comparableWeightSampleCount: 0,
                  weightWastePercentage: null,
                },
              ],
              trendSeries: [],
              ingredientBreakdown: [],
              historicalComparison: {
                hasComparableBaseline: false,
                message: "Insufficient data for food-waste analysis.",
                baselinePeriod: null,
                currentPeriod: null,
                baselineSampleSize: 0,
                currentSampleSize: 0,
                baselineWastePercentage: null,
                currentWastePercentage: null,
                changePercentagePoints: null,
              },
            },
            logs,
          }),
          { status: 200 }
        );
      }

      if (url.endsWith("/api/admin/waste") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        const next = {
          id: "waste_2",
          mealDate: body.mealDate as string,
          mealType: body.mealType as MealType,
          preparedServings: body.preparedServings as number,
          servedServings: body.servedServings as number,
          servedExceedsPreparedException: null,
          leftoverFoodKg: body.leftoverFoodKg as number,
          comparablePreparedKg: null,
          ingredientWastageJson: null,
          notes: (body.notes as string | null) ?? null,
          revisionCount: 1,
          createdAt: "2026-12-15T10:00:00.000Z",
          updatedAt: "2026-12-15T10:00:00.000Z",
        };
        logs = [next, ...logs];
        return new Response(JSON.stringify({ log: next }), { status: 201 });
      }

      if (url.includes("/api/admin/waste/waste_1") && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        logs = logs.map((l) =>
          l.id === "waste_1"
            ? { ...l, leftoverFoodKg: body.leftoverFoodKg as number, revisionCount: 2 }
            : l
        );
        return new Response(JSON.stringify({ log: logs.find((l) => l.id === "waste_1") }), {
          status: 200,
        });
      }

      return new Response("{}", { status: 200 });
    });

    render(<FoodWastePanel />);

    await waitFor(() => {
      expect(screen.getByTestId("waste-insufficient-data-banner").textContent).toContain(
        "Insufficient data for food-waste analysis."
      );
      expect(screen.getByTestId("waste-weight-pct").textContent).toBe("Unavailable");
      expect(screen.getByTestId("waste-log-waste_1")).toBeTruthy();
    });

    // Save a new zero-leftover measurement
    fireEvent.change(screen.getByLabelText(/Leftover Food \(kg\)/i), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Waste Record/i }));

    await waitFor(() => {
      expect(screen.getByText(/Food-waste measurement saved/i)).toBeTruthy();
      expect(screen.getByTestId("waste-log-waste_2")).toBeTruthy();
    });

    // Edit / correct an existing log -> requires correction reason
    const log1Card = screen.getByTestId("waste-log-waste_1");
    const correctBtn = log1Card.querySelector("button")!;
    fireEvent.click(correctBtn);

    fireEvent.change(screen.getByLabelText(/Leftover Food \(kg\)/i), { target: { value: "1.5" } });
    fireEvent.change(screen.getByLabelText(/Audit Correction Reason/i), {
      target: { value: "Corrected scale reading" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Audited Correction/i }));

    await waitFor(() => {
      expect(screen.getByText(/Food-waste record updated with audit trail/i)).toBeTruthy();
      expect(
        fetchSpy.mock.calls.some(
          (c) => String(c[0]).includes("/api/admin/waste/waste_1") && c[1]?.method === "PATCH"
        )
      ).toBe(true);
    });
  });
});
