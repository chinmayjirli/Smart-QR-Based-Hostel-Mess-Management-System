import React from "react";
import { MealType, RecipeStatus, RecommendationStatus } from "@prisma/client";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPush } = vi.hoisted(() => ({
  mockPush: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/admin/ai-helper",
}));

vi.mock("@/components/layout/admin-shell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-shell">{children}</div>
  ),
}));

import AdminAiHelperPage from "@/app/admin/ai-helper/page";
import type {
  AiRecommendationDto,
  WasteAnalyticsOverviewDto,
} from "@/components/admin/ai/types";

function makeRecommendationDto(
  overrides: Partial<AiRecommendationDto> = {}
): AiRecommendationDto {
  return {
    id: "rec_1",
    mealDate: "2026-12-20",
    mealType: MealType.LUNCH,
    menuSource: "CYCLE",
    currentDishes: ["Rice", "Chapati", "Sambar", "Potato Fry"],
    targetDishToReplace: "Potato Fry",
    proposedDishes: ["Rice", "Chapati", "Sambar", "Veg Biryani"],
    suggestedDish: "Veg Biryani",
    alternativeDishes: ["Vegetable Pulao", "Dal Fry"],
    repetitiveDishes: ["Sambar"],
    varietySuggestions: ["Swap dry side on Sunday lunch while keeping Chapati."],
    reasoning: "Approved vegetarian option matching authoritative lunch count.",
    dataConsideredJson: ["2026-12-20 LUNCH count (100)", "approvedRecipeCatalog"],
    missingDataNotes: null,
    insufficientContext: false,
    recipeId: "recipe_vb",
    recipeVersion: 2,
    recipeAvailability: "APPROVED",
    mealCountUsed: 100,
    mealCountLocked: true,
    isMealClosedSnapshot: false,
    ingredientSummaryJson: {
      recipeId: "recipe_vb",
      recipeName: "Veg Biryani",
      normalizedDishName: "veg biryani",
      recipeVersion: 2,
      recipeStatus: "APPROVED",
      mealCategory: MealType.LUNCH,
      mealCountUsed: 100,
      bufferApplied: false,
      formula: "quantityPerServing * mealCount",
      calculatedAt: "2026-12-15T12:00:00.000Z",
      ingredients: [
        {
          name: "Basmati Rice",
          normalizedName: "basmati rice",
          quantityPerServing: 100,
          perServingUnit: "g",
          rawTotalQuantity: 10000,
          totalQuantity: 10,
          unit: "kg",
          displayTotal: "10 kg",
        },
      ],
    },
    provider: "GEMINI",
    model: "gemini-3.8-flash",
    status: RecommendationStatus.PENDING,
    generatedById: "admin_1",
    reviewedById: null,
    reviewedAt: null,
    reviewNote: null,
    appliedById: null,
    appliedAt: null,
    createdAt: "2026-12-15T12:00:00.000Z",
    updatedAt: "2026-12-15T12:00:00.000Z",
    isCurrentlyStale: false,
    staleReason: null,
    ...overrides,
  };
}

function makeWasteAnalytics(
  overrides: Partial<WasteAnalyticsOverviewDto> = {}
): WasteAnalyticsOverviewDto {
  return {
    range: {
      startDate: "2026-12-11",
      endDate: "2026-12-17",
      totalDays: 7,
      totalMealSlotsInRange: 21,
      loggedMealSlots: 4,
      unloggedMealSlots: 17,
      zeroLeftoverSlots: 1,
    },
    hasSufficientTrendData: true,
    statusMessage: null,
    totals: {
      totalPreparedServings: 400,
      totalServedServings: 380,
      totalLeftoverFoodKg: 9.5,
      comparableWeightSampleCount: 4,
      comparableLeftoverFoodKg: 9.5,
      comparablePreparedFoodKg: 100,
      weightWastePercentage: 9.5,
      wastePercentageUnavailableReason: null,
    },
    byMealType: [
      {
        mealType: MealType.BREAKFAST,
        loggedCount: 1,
        preparedServings: 100,
        servedServings: 98,
        leftoverFoodKg: 1.5,
        comparableWeightSampleCount: 1,
        weightWastePercentage: 6,
      },
      {
        mealType: MealType.LUNCH,
        loggedCount: 2,
        preparedServings: 200,
        servedServings: 187,
        leftoverFoodKg: 5.5,
        comparableWeightSampleCount: 2,
        weightWastePercentage: 11,
      },
      {
        mealType: MealType.DINNER,
        loggedCount: 1,
        preparedServings: 100,
        servedServings: 95,
        leftoverFoodKg: 2.5,
        comparableWeightSampleCount: 1,
        weightWastePercentage: 10,
      },
    ],
    trendSeries: [
      {
        id: "w1",
        mealDate: "2026-12-16",
        mealType: MealType.LUNCH,
        preparedServings: 100,
        servedServings: 93,
        leftoverFoodKg: 4.5,
        comparablePreparedKg: 50,
        weightWastePercentage: 9,
      },
      {
        id: "w2",
        mealDate: "2026-12-17",
        mealType: MealType.DINNER,
        preparedServings: 100,
        servedServings: 95,
        leftoverFoodKg: 5,
        comparablePreparedKg: 50,
        weightWastePercentage: 10,
      },
    ],
    historicalComparison: {
      hasComparableBaseline: true,
      message: "Waste down 1.2 percentage points compared with the prior period.",
      baselinePeriod: "2026-12-04 to 2026-12-10",
      currentPeriod: "2026-12-11 to 2026-12-17",
      baselineSampleSize: 4,
      currentSampleSize: 4,
      baselineWastePercentage: 10.7,
      currentWastePercentage: 9.5,
      changePercentagePoints: -1.2,
    },
    ...overrides,
  };
}

describe("AI Meal Intelligence Dashboard UI (Stitch Redesign)", () => {
  beforeEach(() => {
    mockPush.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders AI Meal Intelligence, inspects Today's Meals, switches to Ingredient Planning, generates with instructions, approves without auto-apply, and confirms Apply to Menu", async () => {
    const store = [
      makeRecommendationDto({
        id: "rec_stale_1",
        suggestedDish: "Vegetable Pulao",
        status: RecommendationStatus.STALE,
        recipeAvailability: "SAMPLE_UNVERIFIED",
        recipeVersion: 1,
        ingredientSummaryJson: null,
        isCurrentlyStale: true,
        staleReason: "Student meal count changed from 95 to 100 since generation.",
      }),
      makeRecommendationDto({
        id: "rec_stale_pending",
        suggestedDish: "Paneer Pulao",
        status: RecommendationStatus.PENDING,
        isCurrentlyStale: true,
        staleReason: "Student meal count changed from 95 to 100 since generation.",
      }),
    ];

    const calcPayload = {
      mealDate: "2026-12-20",
      mealType: MealType.LUNCH,
      isMealClosed: false,
      closedReason: null,
      menuSource: "CYCLE",
      mealCountUsed: 100,
      authoritativeCounts: {
        eligibleCount: 105,
        cancelledCount: 5,
        prebookedGuests: 0,
        walkInBuffer: 0,
        prepCount: 100,
        effectiveServeCount: 100,
        isLocked: true,
      },
      calculations: [
        {
          recipeId: "recipe_rice",
          recipeName: "Rice",
          normalizedDishName: "rice",
          recipeVersion: 2,
          recipeStatus: "APPROVED",
          mealCategory: MealType.LUNCH,
          mealCountUsed: 100,
          bufferApplied: false,
          formula: "quantityPerServing * mealCount",
          calculatedAt: "2026-12-15T12:00:00.000Z",
          ingredients: [
            {
              name: "Sona Masoori Rice",
              normalizedName: "sona masoori rice",
              quantityPerServing: 120,
              perServingUnit: "g",
              rawTotalQuantity: 12000,
              totalQuantity: 12,
              unit: "kg",
              displayTotal: "12 kg",
            },
          ],
        },
      ],
      unapprovedRecipes: [
        {
          recipeId: "recipe_chapati",
          recipeName: "Chapati",
          normalizedDishName: "chapati",
          status: RecipeStatus.SAMPLE_UNVERIFIED,
          version: 1,
          reason: "Requires admin approval",
        },
      ],
      missingRecipes: [{ displayName: "Sambar", normalizedDishName: "sambar" }],
      aggregatedIngredients: [
        {
          name: "Sona Masoori Rice",
          normalizedName: "sona masoori rice",
          totalQuantity: 12,
          unit: "kg",
          displayTotal: "12 kg",
          sourceDishes: ["Rice"],
        },
      ],
      calculatedAt: "2026-12-15T12:00:00.000Z",
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.includes("/api/admin/ai-recommendations/status")) {
          return new Response(
            JSON.stringify({
              gemini: {
                role: "PRIMARY",
                enabled: true,
                configured: true,
                model: "gemini-3.8-flash",
              },
              nvidia: {
                role: "SECONDARY_OPTIONAL",
                enabled: false,
                configured: false,
                model: null,
              },
            }),
            { status: 200 }
          );
        }

        if (
          url.endsWith("/api/admin/ai-recommendations") ||
          url.includes("/api/admin/ai-recommendations?")
        ) {
          if (method === "POST") {
            const created = makeRecommendationDto({ id: "rec_new_1" });
            store.unshift(created);
            return new Response(JSON.stringify({ recommendation: created }), {
              status: 201,
            });
          }
          return new Response(
            JSON.stringify({
              recommendations: store,
              counts: {
                total: store.length,
                pending: store.filter(
                  (r) => r.status === RecommendationStatus.PENDING
                ).length,
                approved: store.filter(
                  (r) => r.status === RecommendationStatus.APPROVED
                ).length,
                rejected: store.filter(
                  (r) => r.status === RecommendationStatus.REJECTED
                ).length,
                applied: store.filter(
                  (r) => r.status === RecommendationStatus.APPLIED
                ).length,
                stale: store.filter(
                  (r) => r.status === RecommendationStatus.STALE
                ).length,
              },
            }),
            { status: 200 }
          );
        }

        if (url.includes("/api/admin/ai-recommendations/rec_new_1/review")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            decision?: "APPROVE" | "REJECT";
          };
          const target = store.find((r) => r.id === "rec_new_1")!;
          target.status =
            body.decision === "APPROVE"
              ? RecommendationStatus.APPROVED
              : RecommendationStatus.REJECTED;
          return new Response(JSON.stringify({ recommendation: target }), {
            status: 200,
          });
        }

        if (url.includes("/api/admin/ai-recommendations/rec_new_1/apply")) {
          const target = store.find((r) => r.id === "rec_new_1")!;
          target.status = RecommendationStatus.APPLIED;
          return new Response(JSON.stringify({ recommendation: target }), {
            status: 200,
          });
        }

        if (
          url.includes("/api/admin/ai-recommendations/rec_stale_pending") &&
          method === "GET"
        ) {
          const rec = store.find((r) => r.id === "rec_stale_pending")!;
          return new Response(JSON.stringify({ recommendation: rec }), {
            status: 200,
          });
        }

        if (
          url.includes("/api/admin/ai-recommendations/rec_new_1") &&
          method === "GET"
        ) {
          const rec = store.find((r) => r.id === "rec_new_1")!;
          return new Response(JSON.stringify({ recommendation: rec }), {
            status: 200,
          });
        }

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
                      dishes: ["Idli", "Sambar", "Coconut Chutney"],
                      isPublished: true,
                      isMealClosed: false,
                      closedReason: null,
                    },
                    {
                      mealDate: "2026-12-20",
                      mealType: MealType.LUNCH,
                      source: "CYCLE",
                      dishes: ["Rice", "Chapati", "Sambar", "Potato Fry"],
                      isPublished: true,
                      isMealClosed: false,
                      closedReason: null,
                    },
                    {
                      mealDate: "2026-12-20",
                      mealType: MealType.DINNER,
                      source: "CYCLE",
                      dishes: ["Chapati", "Vegetable Kurma", "Rice"],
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
          return new Response(JSON.stringify(calcPayload), { status: 200 });
        }

        if (url.includes("/api/admin/waste")) {
          return new Response(JSON.stringify({ analytics: makeWasteAnalytics() }), {
            status: 200,
          });
        }

        return new Response("{}", { status: 200 });
      });

    render(<AdminAiHelperPage />);

    // 1. Header, AI Active pill tooltip & no leaked keys
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "AI Meal Intelligence" })
      ).toBeTruthy();
      expect(screen.getByTestId("ai-availability-pill").textContent).toContain(
        "AI Active"
      );
    });

    fireEvent.click(screen.getByTestId("ai-availability-pill"));
    expect(screen.getByTestId("gemini-status-card").textContent).toContain(
      "gemini-3.8-flash"
    );
    expect(screen.getByTestId("gemini-status-card").textContent).toContain(
      "Active"
    );
    expect(screen.getByTestId("nvidia-status-card").textContent).toContain(
      "Disabled"
    );
    expect(document.body.textContent).not.toContain("AIza");

    // 2. Today's Meal Overview renders 3 cards and Meal Details modal shows Lunch dishes + count
    await waitFor(() => {
      expect(screen.getByTestId("today-meal-card-lunch").textContent).toContain(
        "100 prep count"
      );
    });
    fireEvent.click(screen.getByTestId("today-meal-card-lunch"));
    expect(screen.getByRole("dialog").textContent).toContain("Lunch — Meal Details");
    expect(screen.getByRole("dialog").textContent).toContain("Potato Fry");
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

    // 3. Switch to Ingredient Planning tab & verify deterministic calculation + unavailable list
    fireEvent.click(screen.getByRole("tab", { name: /Ingredient Planning/i }));
    await waitFor(() => {
      expect(screen.getByTestId("calc-recipe-rice").textContent).toContain("12 kg");
      expect(
        screen.getByTestId("unavailable-recipes-section").textContent
      ).toContain("Chapati");
      expect(
        screen.getByTestId("unavailable-recipes-section").textContent
      ).toContain("Sambar");
    });

    fireEvent.click(
      screen.getByRole("tab", { name: /AI Intelligence Overview/i })
    );
    await waitFor(() => {
      expect(
        screen.getByTestId("recommendation-card-rec_stale_pending")
      ).toBeTruthy();
    });

    // 4. Inspect stale pending recommendation -> Stale Warning displayed in modal
    const staleCard = screen.getByTestId("recommendation-card-rec_stale_pending");
    const reviewBtn = Array.from(staleCard.querySelectorAll("button")).find((b) =>
      /Review/i.test(b.textContent ?? "")
    )!;
    fireEvent.click(reviewBtn);

    await waitFor(() => {
      expect(
        screen.getByTestId("stale-recommendation-warning").textContent
      ).toContain("Student meal count changed");
    });
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

    // 5. Generate new recommendation via Generate modal with optional instructions
    fireEvent.click(screen.getByTestId("btn-open-generate"));
    const instrInput = screen.getByLabelText(/Optional Instructions/i);
    fireEvent.change(instrInput, {
      target: { value: "Prefer South Indian protein-rich dish" },
    });

    const dialog = screen.getByRole("dialog");
    const submitBtn = Array.from(dialog.querySelectorAll("button")).find(
      (b) => b.getAttribute("type") === "submit"
    )!;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole("dialog").textContent).toContain("Veg Biryani");
      const generateCall = fetchSpy.mock.calls.find(
        (c) =>
          String(c[0]).endsWith("/api/admin/ai-recommendations") &&
          c[1]?.method === "POST"
      );
      expect(generateCall).toBeTruthy();
      expect(String(generateCall?.[1]?.body ?? "")).toContain(
        "Prefer South Indian protein-rich dish"
      );
    });

    // 6. Approve inside modal (must NOT auto-apply!)
    fireEvent.click(screen.getByRole("button", { name: /^Approve$/i }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some((c) =>
          String(c[0]).includes("/api/admin/ai-recommendations/rec_new_1/review")
        )
      ).toBe(true);
      expect(
        fetchSpy.mock.calls.some((c) =>
          String(c[0]).includes("/api/admin/ai-recommendations/rec_new_1/apply")
        )
      ).toBe(false);
    });

    // 7. Wait for Review status APPROVED & Apply to Menu -> click -> Confirm & Apply Daily Override
    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: /Apply to Menu/i,
        })
      ).toBeTruthy();
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /Apply to Menu/i,
      })
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: /Confirm & Apply Daily Override/i,
        })
      ).toBeTruthy();
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: /Confirm & Apply Daily Override/i,
      })
    );

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some((c) =>
          String(c[0]).includes("/api/admin/ai-recommendations/rec_new_1/apply")
        )
      ).toBe(true);
    });

    // Verify Total Breakdown modal reports 1 applied
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));
    fireEvent.click(screen.getByTestId("stat-card-total"));
    expect(screen.getByTestId("ai-count-applied").textContent).toBe("1");
  });

  it("isolates waste analytics failure without crashing overview and supports read-only AI Assistant queries", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.includes("/api/admin/ai-recommendations/status")) {
        return new Response(
          JSON.stringify({
            gemini: {
              role: "PRIMARY",
              enabled: true,
              configured: true,
              model: "gemini-3.8-flash",
            },
            nvidia: {
              role: "SECONDARY_OPTIONAL",
              enabled: true,
              configured: true,
              model: "meta/llama-3.1-70b-instruct",
            },
          }),
          { status: 200 }
        );
      }

      if (url.endsWith("/api/admin/ai-recommendations")) {
        return new Response(
          JSON.stringify({
            recommendations: [],
            counts: {
              total: 0,
              pending: 0,
              approved: 0,
              rejected: 0,
              applied: 0,
              stale: 0,
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/menu")) {
        return new Response(JSON.stringify({ days: [{ meals: [] }] }), {
          status: 200,
        });
      }

      if (url.includes("/api/admin/recipes/calculate")) {
        return new Response(
          JSON.stringify({
            mealDate: "2026-12-20",
            mealType: MealType.LUNCH,
            isMealClosed: false,
            closedReason: null,
            menuSource: "NONE",
            mealCountUsed: 42,
            authoritativeCounts: {
              eligibleCount: 42,
              cancelledCount: 0,
              prebookedGuests: 0,
              walkInBuffer: 0,
              prepCount: 42,
              effectiveServeCount: 42,
              isLocked: false,
            },
            calculations: [],
            unapprovedRecipes: [],
            missingRecipes: [],
            aggregatedIngredients: [],
            calculatedAt: "2026-12-15T12:00:00.000Z",
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/waste")) {
        return new Response(
          JSON.stringify({ error: { message: "Waste database query timed out." } }),
          { status: 500 }
        );
      }

      if (url.includes("/api/admin/ai-assistant") && method === "POST") {
        return new Response(
          JSON.stringify({
            answer: "Lunch prep count today is 42 servings. No pending approvals.",
            groundedFacts: ["Today Lunch count: 42", "Pending queue: 0"],
            missingDataNotes: "Waste analytics temporarily unavailable.",
            suggestedFollowUps: [],
            provider: "GEMINI",
            model: "gemini-3.8-flash",
            readOnly: true,
            dataAsOfIso: "2026-12-17T12:00:00.000Z",
          }),
          { status: 200 }
        );
      }

      return new Response("{}", { status: 200 });
    });

    render(<AdminAiHelperPage />);

    // Waste section shows independent error while meal overview & assistant keep rendering
    await waitFor(() => {
      expect(screen.getByTestId("waste-section-error").textContent).toContain(
        "Waste database query timed out."
      );
      expect(screen.getByTestId("today-meal-card-lunch")).toBeTruthy();
    });

    // Submit read-only assistant question
    const input = screen.getByLabelText(/Ask MessMate AI Assistant/i);
    fireEvent.change(input, { target: { value: "Summarize today's plan" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("ai-assistant-feed").textContent).toContain(
        "Lunch prep count today is 42 servings."
      );
      expect(screen.getByTestId("ai-assistant-feed").textContent).toContain(
        "Today Lunch count: 42"
      );
    });
  });

  it("handles Reject decision and provider errors cleanly in one plain-language alert", async () => {
    const store = [
      makeRecommendationDto({
        id: "rec_reject_1",
        status: RecommendationStatus.PENDING,
      }),
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.includes("/api/admin/ai-recommendations/status")) {
        return new Response(
          JSON.stringify({
            gemini: {
              role: "PRIMARY",
              enabled: true,
              configured: false,
              model: "gemini-3.8-flash",
            },
            nvidia: {
              role: "SECONDARY_OPTIONAL",
              enabled: false,
              configured: false,
              model: null,
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/ai-recommendations/rec_reject_1/review")) {
        store[0]!.status = RecommendationStatus.REJECTED;
        return new Response(JSON.stringify({ recommendation: store[0] }), {
          status: 200,
        });
      }

      if (
        url.includes("/api/admin/ai-recommendations/rec_reject_1") &&
        method === "GET"
      ) {
        return new Response(JSON.stringify({ recommendation: store[0] }), {
          status: 200,
        });
      }

      if (url.endsWith("/api/admin/ai-recommendations")) {
        if (method === "POST") {
          return new Response(
            JSON.stringify({
              error: {
                message: "No AI provider is active on the server yet.",
              },
            }),
            { status: 503 }
          );
        }
        return new Response(
          JSON.stringify({
            recommendations: store,
            counts: {
              total: 1,
              pending:
                store[0]!.status === RecommendationStatus.PENDING ? 1 : 0,
              approved: 0,
              rejected:
                store[0]!.status === RecommendationStatus.REJECTED ? 1 : 0,
              applied: 0,
              stale: 0,
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/menu")) {
        return new Response(JSON.stringify({ days: [{ meals: [] }] }), {
          status: 200,
        });
      }

      if (url.includes("/api/admin/recipes/calculate")) {
        return new Response(
          JSON.stringify({
            mealDate: "2026-12-20",
            mealType: MealType.LUNCH,
            isMealClosed: false,
            closedReason: null,
            menuSource: "CYCLE",
            mealCountUsed: 0,
            authoritativeCounts: {
              eligibleCount: 0,
              cancelledCount: 0,
              prebookedGuests: 0,
              walkInBuffer: 0,
              prepCount: 0,
              effectiveServeCount: 0,
              isLocked: false,
            },
            calculations: [],
            unapprovedRecipes: [],
            missingRecipes: [],
            aggregatedIngredients: [],
            calculatedAt: "2026-12-15T12:00:00.000Z",
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/waste")) {
        return new Response(
          JSON.stringify({
            analytics: makeWasteAnalytics({
              range: {
                startDate: "2026-12-11",
                endDate: "2026-12-17",
                totalDays: 7,
                totalMealSlotsInRange: 21,
                loggedMealSlots: 0,
                unloggedMealSlots: 21,
                zeroLeftoverSlots: 0,
              },
              hasSufficientTrendData: false,
              statusMessage: "Insufficient data for food-waste analysis.",
              trendSeries: [],
            }),
          }),
          { status: 200 }
        );
      }

      return new Response("{}", { status: 200 });
    });

    render(<AdminAiHelperPage />);

    await waitFor(() => {
      expect(
        screen.getByTestId("recommendation-card-rec_reject_1")
      ).toBeTruthy();
    });

    // Reject recommendation inside review modal
    const card = screen.getByTestId("recommendation-card-rec_reject_1");
    const reviewBtn = Array.from(card.querySelectorAll("button")).find((b) =>
      /Review/i.test(b.textContent ?? "")
    )!;
    fireEvent.click(reviewBtn);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Reject$/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/i }));

    await waitFor(() => {
      expect(screen.getByRole("dialog").textContent).toContain("REJECTED");
    });

    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));
    fireEvent.click(screen.getByTestId("stat-card-total"));
    expect(screen.getByTestId("ai-count-rejected").textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));

    // Single provider error alert when not configured or generation fails (no key leakage)
    fireEvent.click(screen.getByTestId("btn-open-generate"));
    const dialog = screen.getByRole("dialog");
    const submitBtn = Array.from(dialog.querySelectorAll("button")).find(
      (b) => b.getAttribute("type") === "submit"
    )!;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      const errorAlerts = screen.getAllByTestId("ai-provider-error");
      expect(errorAlerts).toHaveLength(1);
      expect(errorAlerts[0]?.textContent).toContain(
        "No AI provider is active on the server yet."
      );
      expect(errorAlerts[0]?.textContent).not.toContain("GEMINI_API_KEY");
    });
  });
});
