import React from "react";
import { MealType, RecipeStatus, RecommendationStatus } from "@prisma/client";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import type { AiRecommendationDto } from "@/components/admin/ai/types";

function makeRecommendationDto(overrides: Partial<AiRecommendationDto> = {}): AiRecommendationDto {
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
    model: "gemini-2.0-flash",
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

describe("Phase 5 — Admin AI Dashboard & Recommendation Review Workspace UI", () => {
  beforeEach(() => {
    mockPush.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders AI Overview without keys, generates recommendation, approves, confirms & applies to menu, and surfaces stale warning", async () => {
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

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.includes("/api/admin/ai-recommendations/status")) {
        return new Response(
          JSON.stringify({
            gemini: {
              role: "PRIMARY",
              enabled: true,
              configured: true,
              model: "gemini-2.0-flash",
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

      if (url.endsWith("/api/admin/ai-recommendations") || url.includes("/api/admin/ai-recommendations?")) {
        if (method === "POST") {
          const created = makeRecommendationDto({ id: "rec_new_1" });
          store.unshift(created);
          return new Response(JSON.stringify({ recommendation: created }), { status: 201 });
        }
        return new Response(
          JSON.stringify({
            recommendations: store,
            counts: {
              total: store.length,
              pending: store.filter((r) => r.status === RecommendationStatus.PENDING).length,
              approved: store.filter((r) => r.status === RecommendationStatus.APPROVED).length,
              rejected: store.filter((r) => r.status === RecommendationStatus.REJECTED).length,
              applied: store.filter((r) => r.status === RecommendationStatus.APPLIED).length,
              stale: store.filter((r) => r.status === RecommendationStatus.STALE).length,
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/ai-recommendations/rec_new_1/review")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { decision?: "APPROVE" | "REJECT" };
        const target = store.find((r) => r.id === "rec_new_1")!;
        target.status =
          body.decision === "APPROVE"
            ? RecommendationStatus.APPROVED
            : RecommendationStatus.REJECTED;
        return new Response(JSON.stringify({ recommendation: target }), { status: 200 });
      }

      if (url.includes("/api/admin/ai-recommendations/rec_new_1/apply")) {
        const target = store.find((r) => r.id === "rec_new_1")!;
        target.status = RecommendationStatus.APPLIED;
        return new Response(JSON.stringify({ recommendation: target }), { status: 200 });
      }

      if (url.includes("/api/admin/ai-recommendations/rec_stale_1") && method === "GET") {
        const staleRec = store.find((r) => r.id === "rec_stale_1")!;
        return new Response(JSON.stringify({ recommendation: staleRec }), { status: 200 });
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
                    mealType: MealType.LUNCH,
                    source: "CYCLE",
                    dishes: ["Rice", "Chapati", "Sambar", "Potato Fry"],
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

      return new Response("{}", { status: 200 });
    });

    render(<AdminAiHelperPage />);

    // 1. Verify compact AI Meal Planning header & safe provider status (zero API keys anywhere)
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "AI Meal Planning" })).toBeTruthy();
      expect(screen.getByTestId("gemini-status-card").textContent).toContain("gemini-2.0-flash");
      expect(screen.getByTestId("gemini-status-card").textContent).toContain("Active");
      expect(screen.getByTestId("nvidia-status-card").textContent).toContain("Disabled");
    });
    expect(document.body.textContent).not.toContain("AIza");

    // 2. Verify authoritative meal count in Meal Recommendations & deterministic Ingredient Planning tab
    expect(screen.getByText(/Authoritative Meal Count:\s*100/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Ingredient Planning/i }));
    await waitFor(() => {
      expect(screen.getByTestId("calc-recipe-rice").textContent).toContain("12 kg");
      expect(screen.getByTestId("unavailable-recipes-section").textContent).toContain("Chapati");
      expect(screen.getByTestId("unavailable-recipes-section").textContent).toContain("Sambar");
    });

    fireEvent.click(screen.getByRole("tab", { name: /Meal Recommendations/i }));
    await waitFor(() => {
      expect(screen.getByTestId("recommendation-card-rec_stale_1")).toBeTruthy();
    });

    // 3. Inspect stale recommendation -> Stale Recommendation Warning shown
    const staleCard = screen.getByTestId("recommendation-card-rec_stale_1");
    const staleDetailsBtn = staleCard.querySelector("button");
    expect(staleDetailsBtn).toBeTruthy();
    fireEvent.click(staleDetailsBtn!);

    await waitFor(() => {
      expect(screen.getByTestId("stale-recommendation-warning").textContent).toContain(
        "Student meal count changed"
      );
    });

    // 4. Generate a new recommendation -> renders Pending preview + card
    fireEvent.click(screen.getByRole("button", { name: /Generate Recommendation/i }));
    await waitFor(() => {
      expect(screen.getByTestId("latest-generated-recommendation").textContent).toContain(
        "Veg Biryani"
      );
      expect(screen.getByTestId("recommendation-card-rec_new_1")).toBeTruthy();
    });

    // 5. Approve recommendation (must NOT auto-apply!)
    const newCard = screen.getByTestId("recommendation-card-rec_new_1");
    const approveBtn = Array.from(newCard.querySelectorAll("button")).find((b) =>
      /Approve/i.test(b.textContent ?? "")
    )!;
    fireEvent.click(approveBtn);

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

    // 6. Click Apply to Menu -> opens Confirmation Dialog -> Confirm & Apply
    fireEvent.click(screen.getByRole("button", { name: /Apply to Menu/i }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Confirm & Apply Daily Override/i }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some((c) =>
          String(c[0]).includes("/api/admin/ai-recommendations/rec_new_1/apply")
        )
      ).toBe(true);
      expect(screen.getByTestId("ai-count-applied").textContent).toBe("1");
    });
  });

  it("handles Reject decision and provider generation errors cleanly", async () => {
    const store = [makeRecommendationDto({ id: "rec_reject_1", status: RecommendationStatus.PENDING })];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url.includes("/api/admin/ai-recommendations/status")) {
        return new Response(
          JSON.stringify({
            gemini: { role: "PRIMARY", enabled: true, configured: false, model: "gemini-2.0-flash" },
            nvidia: { role: "SECONDARY_OPTIONAL", enabled: false, configured: false, model: null },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/ai-recommendations/rec_reject_1/review")) {
        store[0]!.status = RecommendationStatus.REJECTED;
        return new Response(JSON.stringify({ recommendation: store[0] }), { status: 200 });
      }

      if (url.endsWith("/api/admin/ai-recommendations")) {
        if (method === "POST") {
          return new Response(
            JSON.stringify({
              error: { message: "GEMINI_API_KEY is missing or still set to a placeholder." },
            }),
            { status: 503 }
          );
        }
        return new Response(
          JSON.stringify({
            recommendations: store,
            counts: {
              total: 1,
              pending: store[0]!.status === RecommendationStatus.PENDING ? 1 : 0,
              approved: 0,
              rejected: store[0]!.status === RecommendationStatus.REJECTED ? 1 : 0,
              applied: 0,
              stale: 0,
            },
          }),
          { status: 200 }
        );
      }

      if (url.includes("/api/admin/menu")) {
        return new Response(JSON.stringify({ days: [{ meals: [] }] }), { status: 200 });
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

      return new Response("{}", { status: 200 });
    });

    render(<AdminAiHelperPage />);

    await waitFor(() => {
      expect(screen.getByTestId("recommendation-card-rec_reject_1")).toBeTruthy();
    });

    // Reject recommendation
    fireEvent.click(screen.getByRole("button", { name: /^Reject$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("ai-count-rejected").textContent).toBe("1");
    });

    // Generation failure surfaces ONE clean plain-language error alert without repeating or exposing env keys
    fireEvent.click(screen.getByRole("button", { name: /Generate Recommendation/i }));
    await waitFor(() => {
      const errorAlerts = screen.getAllByTestId("ai-provider-error");
      expect(errorAlerts).toHaveLength(1);
      expect(errorAlerts[0]?.textContent).toContain("No AI provider is active on the server yet");
      expect(errorAlerts[0]?.textContent).not.toContain("GEMINI_API_KEY");
    });
  });
});
