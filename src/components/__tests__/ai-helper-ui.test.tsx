import React from "react";
import { MealType, RecipeStatus } from "@prisma/client";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPush, mockRouter } = vi.hoisted(() => {
  const push = vi.fn();
  return {
    mockPush: push,
    mockRouter: { push },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/admin/ai-helper",
}));

vi.mock("@/components/layout/admin-shell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-shell">{children}</div>
  ),
}));

import MealPreparationPlannerPage from "@/app/admin/ai-helper/page";

describe("Meal Preparation Planner (/admin/ai-helper)", () => {
  beforeEach(() => {
    mockPush.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("focuses solely on preparation quantity calculation from live student bookings, categorizes ingredients, separates walk-in buffer cleanly, and supports inline recipe approval", async () => {
    let liveEligible = 110;
    let liveCancelled = 10;
    const liveWalkInBuffer = 2;
    let unapprovedSweetApproved = false;

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();

        if (url.includes("/api/admin/menu")) {
          return new Response(
            JSON.stringify({
              days: [
                {
                  mealDate: "2026-12-20",
                  meals: [
                    {
                      mealDate: "2026-12-20",
                      mealType: MealType.BREAKFAST,
                      source: "CYCLE",
                      dishes: ["Idli", "Sambar"],
                      isPublished: true,
                      isMealClosed: false,
                      closedReason: null,
                    },
                    {
                      mealDate: "2026-12-20",
                      mealType: MealType.LUNCH,
                      source: "CYCLE",
                      dishes: [
                        "Aloo Beans Palya",
                        "Chapati",
                        "Unapproved Sweet",
                        "Missing Halwa",
                      ],
                      isPublished: true,
                      isMealClosed: false,
                      closedReason: null,
                    },
                  ],
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (url.includes("/api/admin/recipes/rec_sweet/approve")) {
          unapprovedSweetApproved = true;
          return new Response(JSON.stringify({ recipe: { id: "rec_sweet" } }), { status: 200 });
        }

        if (url.includes("/api/admin/recipes/calculate")) {
          const mealTypeMatch = /mealType=(BREAKFAST|LUNCH|DINNER)/.exec(url);
          const mType = (mealTypeMatch?.[1] as MealType | undefined) ?? MealType.LUNCH;
          const dishMatch = /dishName=([^&]+)/.exec(url);
          const dishParam = dishMatch ? decodeURIComponent(dishMatch[1]!) : null;
          const netEligible = Math.max(0, liveEligible - liveCancelled);
          const finalPrepCount = netEligible + liveWalkInBuffer;

          if (dishParam === "Missing Halwa") {
            return new Response(
              JSON.stringify({
                mealDate: "2026-12-20",
                mealType: mType,
                isMealClosed: false,
                closedReason: null,
                menuSource: "CYCLE",
                mealCountUsed: finalPrepCount,
                authoritativeCounts: {
                  eligibleCount: liveEligible,
                  cancelledCount: liveCancelled,
                  prebookedGuests: 0,
                  walkInBuffer: liveWalkInBuffer,
                  prepCount: finalPrepCount,
                  effectiveServeCount: netEligible,
                  isLocked: false,
                },
                calculations: [],
                unapprovedRecipes: [],
                missingRecipes: [
                  { displayName: "Missing Halwa", normalizedDishName: "missing halwa" },
                ],
                aggregatedIngredients: [],
                calculatedAt: "2026-12-20T05:00:00.000Z",
              }),
              { status: 200 }
            );
          }

          if (dishParam === "Unapproved Sweet" && !unapprovedSweetApproved) {
            return new Response(
              JSON.stringify({
                mealDate: "2026-12-20",
                mealType: mType,
                isMealClosed: false,
                closedReason: null,
                menuSource: "CYCLE",
                mealCountUsed: finalPrepCount,
                authoritativeCounts: {
                  eligibleCount: liveEligible,
                  cancelledCount: liveCancelled,
                  prebookedGuests: 0,
                  walkInBuffer: liveWalkInBuffer,
                  prepCount: finalPrepCount,
                  effectiveServeCount: netEligible,
                  isLocked: false,
                },
                calculations: [],
                unapprovedRecipes: [
                  {
                    recipeId: "rec_sweet",
                    recipeName: "Unapproved Sweet",
                    normalizedDishName: "unapproved sweet",
                    status: RecipeStatus.SAMPLE_UNVERIFIED,
                    version: 1,
                    reason: "Requires admin approval",
                  },
                ],
                missingRecipes: [],
                aggregatedIngredients: [],
                calculatedAt: "2026-12-20T05:00:00.000Z",
              }),
              { status: 200 }
            );
          }

          if (dishParam === "Unapproved Sweet" && unapprovedSweetApproved) {
            return new Response(
              JSON.stringify({
                mealDate: "2026-12-20",
                mealType: mType,
                isMealClosed: false,
                closedReason: null,
                menuSource: "CYCLE",
                mealCountUsed: finalPrepCount,
                authoritativeCounts: {
                  eligibleCount: liveEligible,
                  cancelledCount: liveCancelled,
                  prebookedGuests: 0,
                  walkInBuffer: liveWalkInBuffer,
                  prepCount: finalPrepCount,
                  effectiveServeCount: netEligible,
                  isLocked: false,
                },
                calculations: [
                  {
                    recipeId: "rec_sweet",
                    recipeName: "Unapproved Sweet",
                    normalizedDishName: "unapproved sweet",
                    recipeVersion: 2,
                    recipeStatus: "APPROVED",
                    mealCategory: mType,
                    mealCountUsed: finalPrepCount,
                    bufferApplied: false,
                    formula: "quantityPerServing * mealCount",
                    calculatedAt: "2026-12-20T05:00:00.000Z",
                    ingredients: [
                      {
                        name: "Jaggery",
                        normalizedName: "jaggery",
                        quantityPerServing: 25,
                        perServingUnit: "g",
                        rawTotalQuantity: finalPrepCount * 25,
                        totalQuantity: Number(((finalPrepCount * 25) / 1000).toFixed(2)),
                        unit: "kg",
                        displayTotal: `${Number(((finalPrepCount * 25) / 1000).toFixed(2))} kg`,
                      },
                    ],
                  },
                ],
                unapprovedRecipes: [],
                missingRecipes: [],
                aggregatedIngredients: [],
                calculatedAt: "2026-12-20T05:00:00.000Z",
              }),
              { status: 200 }
            );
          }

          const potatoKg = Number(((finalPrepCount * 45) / 1000).toFixed(2));
          const oilL = Number(((finalPrepCount * 4) / 1000).toFixed(2));
          const riceKg = Number(((finalPrepCount * 120) / 1000).toFixed(2));

          return new Response(
            JSON.stringify({
              mealDate: "2026-12-20",
              mealType: mType,
              isMealClosed: false,
              closedReason: null,
              menuSource: "CYCLE",
              mealCountUsed: finalPrepCount,
              authoritativeCounts: {
                eligibleCount: liveEligible,
                cancelledCount: liveCancelled,
                prebookedGuests: 0,
                walkInBuffer: liveWalkInBuffer,
                prepCount: finalPrepCount,
                effectiveServeCount: netEligible,
                isLocked: false,
              },
              calculations: [
                {
                  recipeId: "rec_aloo_beans",
                  recipeName: dishParam ?? "Aloo Beans Palya",
                  normalizedDishName: (dishParam ?? "Aloo Beans Palya").toLowerCase(),
                  recipeVersion: 2,
                  recipeStatus: "APPROVED",
                  mealCategory: mType,
                  mealCountUsed: finalPrepCount,
                  bufferApplied: false,
                  formula: "quantityPerServing * mealCount",
                  calculatedAt: "2026-12-20T05:00:00.000Z",
                  ingredients:
                    mType === MealType.LUNCH
                      ? [
                          {
                            name: "Potato",
                            normalizedName: "potato",
                            quantityPerServing: 45,
                            perServingUnit: "g",
                            rawTotalQuantity: finalPrepCount * 45,
                            totalQuantity: potatoKg,
                            unit: "kg",
                            displayTotal: `${potatoKg} kg`,
                          },
                          {
                            name: "Tomato",
                            normalizedName: "tomato",
                            quantityPerServing: 0.03542,
                            perServingUnit: "kg",
                            rawTotalQuantity: Number((finalPrepCount * 0.03542).toFixed(6)),
                            totalQuantity: Number((finalPrepCount * 0.03542).toFixed(4)),
                            unit: "kg",
                            displayTotal: `${Number((finalPrepCount * 0.03542).toFixed(4))} kg`,
                          },
                          {
                            name: "Toor Dal",
                            normalizedName: "toor dal",
                            quantityPerServing: 120,
                            perServingUnit: "g",
                            rawTotalQuantity: finalPrepCount * 120,
                            totalQuantity: riceKg,
                            unit: "kg",
                            displayTotal: `${riceKg} kg`,
                          },
                          {
                            name: "Mustard & Urad Dal Tempering",
                            normalizedName: "mustard urad dal tempering",
                            quantityPerServing: 2,
                            perServingUnit: "g",
                            rawTotalQuantity: finalPrepCount * 2,
                            totalQuantity: finalPrepCount * 2,
                            unit: "g",
                            displayTotal: `${finalPrepCount * 2} g`,
                          },
                          {
                            name: "Cashew Butter",
                            normalizedName: "cashew butter",
                            quantityPerServing: 0.005,
                            perServingUnit: "kg",
                            rawTotalQuantity: finalPrepCount * 0.005,
                            totalQuantity: finalPrepCount * 5,
                            unit: "g",
                            displayTotal: `${finalPrepCount * 5} g`,
                          },
                          {
                            name: "Cooking Oil",
                            normalizedName: "cooking oil",
                            quantityPerServing: 4,
                            perServingUnit: "ml",
                            rawTotalQuantity: finalPrepCount * 4,
                            totalQuantity: oilL,
                            unit: "l",
                            displayTotal: `${oilL} l`,
                          },
                          {
                            name: "Curry Papad",
                            normalizedName: "curry papad",
                            quantityPerServing: 1,
                            perServingUnit: "pcs",
                            rawTotalQuantity: finalPrepCount,
                            totalQuantity: finalPrepCount,
                            unit: "pcs",
                            displayTotal: `${finalPrepCount} pcs`,
                          },
                        ]
                      : [
                          {
                            name: "Idli Rice",
                            normalizedName: "idli rice",
                            quantityPerServing: 120,
                            perServingUnit: "g",
                            rawTotalQuantity: finalPrepCount * 120,
                            totalQuantity: riceKg,
                            unit: "kg",
                            displayTotal: `${riceKg} kg`,
                          },
                        ],
                },
              ],
              unapprovedRecipes: [],
              missingRecipes: [],
              aggregatedIngredients: [],
              calculatedAt: "2026-12-20T05:00:00.000Z",
            }),
            { status: 200 }
          );
        }

        return new Response("{}", { status: 200 });
      });

    render(<MealPreparationPlannerPage />);

    // 1. Verify Meal Preparation Planner header, single refresh control, plain-English menu source, transparent count breakdown, and NO premature report
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Meal Preparation Planner" })
      ).toBeTruthy();
      expect(screen.getByTestId("planner-live-booking-count").textContent).toBe("102");
      expect(screen.getByTestId("planner-eligible-bookings").textContent).toBe("100");
      expect(screen.getByTestId("planner-walkin-buffer").textContent).toBe("2");
    });

    expect(screen.getByTestId("menu-source-badge").textContent).toBe("14-Day Cycle Menu");
    expect(screen.queryByText(/Refresh Live Count/i)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Refresh live student booking count" })
    ).toBeTruthy();
    expect(screen.queryByTestId("preparation-quantity-report")).toBeNull();

    // Refreshing live count via the card icon must NOT open the report automatically
    fireEvent.click(screen.getByRole("button", { name: "Refresh live student booking count" }));
    await waitFor(() => {
      expect(screen.getByTestId("planner-live-booking-count").textContent).toBe("102");
    });
    expect(screen.queryByTestId("preparation-quantity-report")).toBeNull();

    expect(screen.queryByText(/Total Recommendations/i)).toBeNull();
    expect(screen.queryByText(/Pending Approvals/i)).toBeNull();
    expect(screen.queryByText(/MessMate AI Assistant/i)).toBeNull();
    expect(screen.queryByText(/Ingredient Planning/i)).toBeNull();
    expect(screen.queryByText(/Record Food Waste/i)).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByTestId("ai-provider-error")).toBeNull();

    // Verify neither AI recommendations nor AI assistant APIs are called
    expect(
      fetchSpy.mock.calls.some((c) =>
        String(c[0]).includes("/api/admin/ai-recommendations") ||
        String(c[0]).includes("/api/admin/ai-assistant") ||
        String(c[0]).includes("/api/admin/waste") ||
        String(c[0]).includes("/api/admin/ai-ingredients")
      )
    ).toBe(false);

    // 2. Verify Lunch Chapati invariant is visible in dish dropdown
    const dishSelect = screen.getByLabelText("Dish") as HTMLSelectElement;
    expect(
      Array.from(dishSelect.options).some((o) =>
        o.textContent?.includes("Chapati (Lunch Required)")
      )
    ).toBe(true);

    // 3. Click Recommend Ingredients after DB count updates (100 -> 120 eligible, +2 walk-in = 122) -> uses Final Preparation Count (122)
    liveEligible = 130;
    liveCancelled = 10;
    fireEvent.click(screen.getByTestId("btn-recommend-ingredients"));

    await waitFor(() => {
      expect(
        screen.getByTestId("preparation-quantity-report")
      ).toBeTruthy();
      expect(screen.getByTestId("report-target-date").textContent).toBe("20-12-2026");
      expect(screen.getByTestId("report-meal-type").textContent).toBe("Lunch");
      expect(screen.getByTestId("report-eligible-students").textContent).toBe("120");
      expect(screen.getByTestId("report-prebooked-guests").textContent).toBe("0");
      expect(screen.getByTestId("report-walkin-buffer").textContent).toBe("2");
      expect(screen.getByTestId("report-total-portions").textContent).toContain("122");
    });

    // No grouped category chips above the flat table
    expect(screen.queryByText(/Pulses & Grains \(\d+\)/i)).toBeNull();

    const tableEl = screen.getByTestId("preparation-ingredients-table");
    const headers = Array.from(tableEl.querySelectorAll("thead th")).map((th) =>
      th.textContent?.trim()
    );
    expect(headers).toEqual([
      "Sl. No.",
      "Ingredient Name",
      "Category",
      "Required Quantity",
      "Unit",
    ]);

    const rows = Array.from(tableEl.querySelectorAll("tbody tr")).map((tr) =>
      Array.from(tr.querySelectorAll("td")).map((td) => td.textContent?.trim())
    );
    expect(rows).toEqual([
      ["1", "Potato", "Vegetables", "5.49", "kg"],
      ["2", "Tomato", "Vegetables", "4.33", "kg"],
      ["3", "Toor Dal", "Pulses & Grains", "14.64", "kg"],
      ["4", "Mustard & Urad Dal Tempering", "Spices & Seasonings", "0.25", "kg"],
      ["5", "Cashew Butter", "Other Ingredients", "0.61", "kg"],
      ["6", "Cooking Oil", "Other Ingredients", "488", "ml"],
      ["7", "Curry Papad", "Other Ingredients", "122", "pcs"],
    ]);

    // 3b. Recalculate picks up fresh count (120 -> 140 eligible + 2 buffer = 142), Close dismisses report cleanly
    liveEligible = 150;
    fireEvent.click(screen.getByTestId("btn-recalculate-report"));
    await waitFor(() => {
      expect(screen.getByTestId("report-eligible-students").textContent).toBe("140");
      expect(screen.getByTestId("report-walkin-buffer").textContent).toBe("2");
      expect(screen.getByTestId("report-total-portions").textContent).toContain("142");
    });

    fireEvent.click(screen.getByTestId("btn-close-report"));
    expect(screen.queryByTestId("preparation-quantity-report")).toBeNull();

    // 4a. Select unapproved existing recipe -> shows approval status and supports inline approval + calculation
    fireEvent.change(dishSelect, { target: { value: "Unapproved Sweet" } });
    fireEvent.click(screen.getByTestId("btn-recommend-ingredients"));

    await waitFor(() => {
      expect(screen.getByTestId("unapproved-recipe-message")).toBeTruthy();
      expect(screen.getByTestId("btn-approve-recipe-inline")).toBeTruthy();
    });
    expect(screen.queryByTestId("preparation-ingredients-table")).toBeNull();

    fireEvent.click(screen.getByTestId("btn-approve-recipe-inline"));
    await waitFor(() => {
      const approvedRows = Array.from(
        screen.getByTestId("preparation-ingredients-table").querySelectorAll("tbody tr")
      ).map((tr) =>
        Array.from(tr.querySelectorAll("td")).map((td) => td.textContent?.trim())
      );
      expect(approvedRows).toEqual([["1", "Jaggery", "Spices & Seasonings", "3.55", "kg"]]);
    });

    // 4b. Select genuinely missing dish -> shows unavailable message and never fabricates a report
    fireEvent.change(dishSelect, { target: { value: "Missing Halwa" } });
    fireEvent.click(screen.getByTestId("btn-recommend-ingredients"));

    await waitFor(() => {
      expect(screen.getByTestId("missing-recipe-message").textContent).toContain(
        "Recipe quantity data is unavailable for this dish."
      );
    });
    expect(screen.queryByTestId("preparation-ingredients-table")).toBeNull();

    // 5. Switch meal type -> updates dish list and refreshes live count
    fireEvent.change(screen.getByLabelText("Meal Type"), {
      target: { value: MealType.BREAKFAST },
    });
    await waitFor(() => {
      expect((screen.getByLabelText("Dish") as HTMLSelectElement).value).toBe("Idli");
    });
  });

  it("blocks calculation cleanly when the database booking count query fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.includes("/api/admin/menu")) {
        return new Response(
          JSON.stringify({
            days: [
              {
                mealDate: "2026-12-20",
                meals: [
                  {
                    mealDate: "2026-12-20",
                    mealType: MealType.LUNCH,
                    source: "CYCLE",
                    dishes: ["Rice", "Chapati"],
                    isPublished: true,
                    isMealClosed: false,
                    closedReason: null,
                  },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/recipes/calculate")) {
        return new Response(
          JSON.stringify({ error: { message: "Database connection unavailable" } }),
          { status: 500 }
        );
      }

      return new Response("{}", { status: 200 });
    });

    render(<MealPreparationPlannerPage />);

    await waitFor(() => {
      expect(screen.getByTestId("live-booking-error")).toBeTruthy();
    });

    const calcBtn = screen.getByTestId(
      "btn-recommend-ingredients"
    ) as HTMLButtonElement;
    expect(calcBtn.disabled).toBe(true);
    expect(screen.queryByTestId("planner-live-booking-count")).toBeNull();
    expect(screen.queryByTestId("preparation-quantity-report")).toBeNull();
  });
});
