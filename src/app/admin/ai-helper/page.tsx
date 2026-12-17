"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { MealType, RecommendationStatus } from "@prisma/client";
import { AlertTriangle, Calendar } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AdminShell } from "@/components/layout/admin-shell";
import {
  AiHelperModals,
  type ActiveAiModal,
} from "@/components/admin/ai/ai-helper-modals";
import {
  AiIntelligenceHeader,
  type AiWorkspaceSection,
} from "@/components/admin/ai/ai-intelligence-header";
import { AiOverviewStats } from "@/components/admin/ai/ai-overview-stats";
import { FoodWasteTrendsCard } from "@/components/admin/ai/food-waste-trends-card";
import { LatestRecommendationCard } from "@/components/admin/ai/latest-recommendation-card";
import { MessMateAiAssistantCard } from "@/components/admin/ai/messmate-ai-assistant-card";
import { PendingApprovalsCard } from "@/components/admin/ai/pending-approvals-card";
import { TodaysMealOverview } from "@/components/admin/ai/todays-meal-overview";
import type {
  AiRecommendationDto,
  AuthoritativeCalculationResponseDto,
  DailyMealOverviewSlot,
  DailyMealPlanningStatus,
  ProviderStatusDto,
  RecommendationCountsDto,
  ResolvedMealDto,
  WasteAnalyticsOverviewDto,
} from "@/components/admin/ai/types";
import { addIstDays, toIstDateString } from "@/lib/time/ist";

const IngredientPlanningPanel = dynamic(
  () =>
    import("@/components/admin/ai/ingredient-planning-panel").then(
      (mod) => mod.IngredientPlanningPanel
    ),
  {
    loading: () => (
      <div className="h-64 animate-pulse rounded-2xl border border-[#E8E2D9] bg-white" />
    ),
  }
);

const FoodWastePanel = dynamic(
  () =>
    import("@/components/admin/ai/food-waste-panel").then(
      (mod) => mod.FoodWastePanel
    ),
  {
    loading: () => (
      <div className="h-64 animate-pulse rounded-2xl border border-[#E8E2D9] bg-white" />
    ),
  }
);

const EMPTY_COUNTS: RecommendationCountsDto = {
  total: 0,
  pending: 0,
  approved: 0,
  applied: 0,
  rejected: 0,
  stale: 0,
};

const MEAL_ORDER: MealType[] = [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER];

const MEAL_META: Record<MealType, { label: string; timingLabel: string }> = {
  [MealType.BREAKFAST]: { label: "Breakfast", timingLabel: "7:30 AM – 10:30 AM IST" },
  [MealType.LUNCH]: { label: "Lunch", timingLabel: "12:30 PM – 3:00 PM IST" },
  [MealType.DINNER]: { label: "Dinner", timingLabel: "8:00 PM – 9:30 PM IST" },
};

function formatIstNowTimeLabel(): string {
  try {
    return `${new Date().toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
    })} IST`;
  } catch {
    return "Just now";
  }
}

export default function AdminAiHelperPage() {
  const router = useRouter();
  const [todayIst] = useState(() => toIstDateString());

  // Workspace view & modal state
  const [activeSection, setActiveSection] =
    useState<AiWorkspaceSection>("overview");
  const [activeModal, setActiveModal] = useState<ActiveAiModal>(null);

  // Selected planning slot (shared by Generate Modal & Ingredient Planning tab)
  const [mealDate, setMealDate] = useState(todayIst);
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [targetDishToReplace, setTargetDishToReplace] = useState("");
  const [instructions, setInstructions] = useState("");

  // Provider status state
  const [providerStatus, setProviderStatus] =
    useState<ProviderStatusDto | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [providerActionError, setProviderActionError] = useState<string | null>(
    null
  );

  // Recommendations & queue state
  const [recommendations, setRecommendations] = useState<AiRecommendationDto[]>(
    []
  );
  const [counts, setCounts] = useState<RecommendationCountsDto>(EMPTY_COUNTS);
  const [recsLoading, setRecsLoading] = useState(true);
  const [recsError, setRecsError] = useState<string | null>(null);

  // Today's 3-meal overview state (independent failure isolation)
  const [todayMenus, setTodayMenus] = useState<ResolvedMealDto[]>([]);
  const [todayCalcs, setTodayCalcs] = useState<
    Partial<Record<MealType, AuthoritativeCalculationResponseDto>>
  >({});
  const [todayMealsLoading, setTodayMealsLoading] = useState(true);
  const [todayMealsError, setTodayMealsError] = useState<string | null>(null);

  // Active slot context (for Generate modal & Ingredient Planning panel)
  const [currentMeal, setCurrentMeal] = useState<ResolvedMealDto | null>(null);
  const [slotCalculation, setSlotCalculation] =
    useState<AuthoritativeCalculationResponseDto | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);
  const [slotContextError, setSlotContextError] = useState<string | null>(null);

  // Food waste trends state (7d / 30d)
  const [wasteRange, setWasteRange] = useState<"7d" | "30d">("7d");
  const [wasteAnalytics, setWasteAnalytics] =
    useState<WasteAnalyticsOverviewDto | null>(null);
  const [wasteLoading, setWasteLoading] = useState(true);
  const [wasteError, setWasteError] = useState<string | null>(null);

  // Interactive mutations & header refresh metadata
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [approvingRecipeId, setApprovingRecipeId] = useState<string | null>(
    null
  );

  const redirectIfUnauthorized = useCallback(
    (status: number) => {
      if (status === 401 || status === 403) {
        router.push("/admin/login");
        return true;
      }
      return false;
    },
    [router]
  );

  const loadProviderStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ai-recommendations/status", {
        cache: "no-store",
      });
      if (redirectIfUnauthorized(res.status)) return false;
      const json = (await res.json().catch(() => ({}))) as
        | ProviderStatusDto
        | { error?: { message?: string } };
      if (!res.ok) {
        const msg =
          "error" in json && json.error?.message
            ? json.error.message
            : "Unable to read AI provider configuration status.";
        setProviderError(msg);
        return false;
      }
      setProviderStatus(json as ProviderStatusDto);
      setProviderError(null);
      return true;
    } catch {
      setProviderError("Unable to reach AI provider status endpoint.");
      return false;
    }
  }, [redirectIfUnauthorized]);

  const loadRecommendations = useCallback(async () => {
    setRecsLoading(true);
    try {
      const res = await fetch("/api/admin/ai-recommendations", {
        cache: "no-store",
      });
      if (redirectIfUnauthorized(res.status)) return false;
      const json = (await res.json().catch(() => ({}))) as {
        recommendations?: AiRecommendationDto[];
        counts?: RecommendationCountsDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setRecsError(
          json.error?.message ?? "Unable to load AI recommendation queue."
        );
        return false;
      }
      setRecommendations(json.recommendations ?? []);
      setCounts(json.counts ?? EMPTY_COUNTS);
      setRecsError(null);
      return true;
    } catch {
      setRecsError("Unable to reach recommendation service.");
      return false;
    } finally {
      setRecsLoading(false);
    }
  }, [redirectIfUnauthorized]);

  const loadTodayMealsOverview = useCallback(async () => {
    setTodayMealsLoading(true);
    try {
      const menuPromise = fetch(
        `/api/admin/menu?startDate=${encodeURIComponent(todayIst)}&days=1`,
        { cache: "no-store" }
      );
      const calcPromises = MEAL_ORDER.map((m) =>
        fetch(
          `/api/admin/recipes/calculate?mealDate=${encodeURIComponent(todayIst)}&mealType=${encodeURIComponent(m)}`,
          { cache: "no-store" }
        )
      );

      const [menuRes, ...calcResponses] = await Promise.all([
        menuPromise,
        ...calcPromises,
      ]);

      if (redirectIfUnauthorized(menuRes.status)) return false;

      if (!menuRes.ok) {
        setTodayMealsError("Unable to load today's menu schedule.");
        return false;
      }

      const menuJson = (await menuRes.json().catch(() => ({}))) as {
        days?: Array<{ meals?: ResolvedMealDto[] }>;
      };
      const meals = menuJson.days?.[0]?.meals ?? [];
      setTodayMenus(meals);

      const nextCalcs: Partial<
        Record<MealType, AuthoritativeCalculationResponseDto>
      > = {};
      await Promise.all(
        MEAL_ORDER.map(async (m, idx) => {
          const res = calcResponses[idx];
          if (res && res.ok) {
            const payload = (await res
              .json()
              .catch(() => null)) as AuthoritativeCalculationResponseDto | null;
            if (payload) {
              nextCalcs[m] = payload;
            }
          }
        })
      );
      setTodayCalcs(nextCalcs);
      setTodayMealsError(null);
      return true;
    } catch {
      setTodayMealsError("Unable to load today's meal overview.");
      return false;
    } finally {
      setTodayMealsLoading(false);
    }
  }, [todayIst, redirectIfUnauthorized]);

  const loadWasteAnalytics = useCallback(
    async (rangeToFetch: "7d" | "30d") => {
      setWasteLoading(true);
      try {
        const offsetDays = rangeToFetch === "7d" ? -6 : -29;
        const startDate = addIstDays(todayIst, offsetDays);
        const res = await fetch(
          `/api/admin/waste?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(todayIst)}`,
          { cache: "no-store" }
        );
        if (redirectIfUnauthorized(res.status)) return false;

        const json = (await res.json().catch(() => ({}))) as {
          analytics?: WasteAnalyticsOverviewDto;
          error?: { message?: string };
        };

        if (!res.ok) {
          setWasteError(
            json.error?.message ?? "Unable to load food-waste analytics."
          );
          return false;
        }

        setWasteAnalytics(json.analytics ?? null);
        setWasteError(null);
        return true;
      } catch {
        setWasteError("Unable to reach food-waste analytics endpoint.");
        return false;
      } finally {
        setWasteLoading(false);
      }
    },
    [todayIst, redirectIfUnauthorized]
  );

  const loadSlotContext = useCallback(
    async (targetDate: string, targetMeal: MealType) => {
      setLoadingContext(true);
      setSlotContextError(null);
      try {
        const [menuRes, calcRes] = await Promise.all([
          fetch(
            `/api/admin/menu?startDate=${encodeURIComponent(targetDate)}&days=1`,
            { cache: "no-store" }
          ),
          fetch(
            `/api/admin/recipes/calculate?mealDate=${encodeURIComponent(targetDate)}&mealType=${encodeURIComponent(targetMeal)}`,
            { cache: "no-store" }
          ),
        ]);

        if (
          redirectIfUnauthorized(menuRes.status) ||
          redirectIfUnauthorized(calcRes.status)
        ) {
          return;
        }

        if (menuRes.ok) {
          const menuJson = (await menuRes.json().catch(() => ({}))) as {
            days?: Array<{ meals?: ResolvedMealDto[] }>;
          };
          const found =
            menuJson.days?.[0]?.meals?.find((m) => m.mealType === targetMeal) ??
            null;
          setCurrentMeal(found);
          setTargetDishToReplace((prev) => {
            if (!found || found.dishes.length === 0) return "";
            if (prev && found.dishes.includes(prev)) return prev;
            const nonChapati = found.dishes.find(
              (d) =>
                !(
                  targetMeal === MealType.LUNCH &&
                  d.trim().toLowerCase() === "chapati"
                )
            );
            return nonChapati ?? "";
          });
        } else {
          setSlotContextError("Failed to load menu for the selected slot.");
        }

        if (calcRes.ok) {
          const calcJson =
            (await calcRes.json()) as AuthoritativeCalculationResponseDto;
          setSlotCalculation(calcJson);
        } else {
          setSlotCalculation(null);
          setSlotContextError(
            "Failed to load authoritative meal counts for this slot."
          );
        }
      } catch {
        setSlotContextError("Failed to load slot menu & ingredient calculation.");
      } finally {
        setLoadingContext(false);
      }
    },
    [redirectIfUnauthorized]
  );

  // Initial overview load
  useEffect(() => {
    let active = true;
    void (async () => {
      const results = await Promise.all([
        loadProviderStatus(),
        loadRecommendations(),
        loadTodayMealsOverview(),
        loadWasteAnalytics("7d"),
      ]);
      if (active && results.some(Boolean)) {
        setLastUpdatedLabel(formatIstNowTimeLabel());
      }
    })();
    return () => {
      active = false;
    };
  }, [
    loadProviderStatus,
    loadRecommendations,
    loadTodayMealsOverview,
    loadWasteAnalytics,
  ]);

  // Reload active slot whenever Generate modal or Ingredient Planning tab opens or date/meal changes
  useEffect(() => {
    if (
      activeSection === "ingredients" ||
      activeModal?.kind === "generate"
    ) {
      void loadSlotContext(mealDate, mealType);
    }
  }, [activeSection, activeModal?.kind, mealDate, mealType, loadSlotContext]);

  const handleGlobalRefresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    const results = await Promise.all([
      loadProviderStatus(),
      loadRecommendations(),
      loadTodayMealsOverview(),
      loadWasteAnalytics(wasteRange),
    ]);
    if (
      activeSection === "ingredients" ||
      activeModal?.kind === "generate"
    ) {
      await loadSlotContext(mealDate, mealType);
    }
    if (results.every((r) => !r)) {
      setRefreshError("Refresh failed. Check server connectivity.");
    } else {
      setLastUpdatedLabel(formatIstNowTimeLabel());
    }
    setRefreshing(false);
  };

  const handleWasteRangeChange = (next: "7d" | "30d") => {
    setWasteRange(next);
    void loadWasteAnalytics(next);
  };

  const handleOpenGenerate = (presetMeal?: MealType) => {
    setActionError(null);
    if (presetMeal) {
      setMealDate(todayIst);
      setMealType(presetMeal);
    }
    setActiveModal({ kind: "generate", presetMeal });
  };

  const handleInspectRecommendation = async (id: string) => {
    setDetailLoading(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/admin/ai-recommendations/${encodeURIComponent(id)}`,
        { cache: "no-store" }
      );
      if (redirectIfUnauthorized(res.status)) return;
      const json = (await res.json().catch(() => ({}))) as {
        recommendation?: AiRecommendationDto;
        error?: { message?: string };
      };
      if (!res.ok || !json.recommendation) {
        setActionError(
          json.error?.message ?? "Unable to load recommendation details."
        );
        return;
      }
      setActiveModal({
        kind: "review",
        recommendation: json.recommendation,
      });
    } catch {
      setActionError("Network error loading recommendation details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmitGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setActionError(null);
    setProviderActionError(null);

    try {
      const cleanInstructions = instructions.trim();
      const res = await fetch("/api/admin/ai-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mealDate,
          mealType,
          targetDishToReplace: targetDishToReplace.trim() || null,
          ...(cleanInstructions ? { instructions: cleanInstructions } : {}),
        }),
      });
      if (redirectIfUnauthorized(res.status)) return;

      const json = (await res.json().catch(() => ({}))) as {
        recommendation?: AiRecommendationDto;
        error?: { message?: string };
      };

      if (!res.ok || !json.recommendation) {
        const message =
          json.error?.message ??
          "AI provider could not generate a recommendation right now.";
        setActionError(message);
        setProviderActionError(message);
        await loadProviderStatus();
        return;
      }

      setInstructions("");
      setActiveModal({
        kind: "generated-result",
        recommendation: json.recommendation,
      });
      await Promise.all([loadRecommendations(), loadProviderStatus()]);
      setLastUpdatedLabel(formatIstNowTimeLabel());
    } catch {
      const msg = "Network error communicating with recommendation endpoint.";
      setActionError(msg);
      setProviderActionError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleReview = async (
    id: string,
    decision: "APPROVE" | "REJECT",
    note?: string
  ) => {
    setActionLoadingId(id);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/admin/ai-recommendations/${encodeURIComponent(id)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            reviewNote: note?.trim() || undefined,
          }),
        }
      );
      if (redirectIfUnauthorized(res.status)) return;

      const json = (await res.json().catch(() => ({}))) as {
        recommendation?: AiRecommendationDto;
        error?: { message?: string };
      };

      if (!res.ok) {
        setActionError(json.error?.message ?? "Review decision failed.");
        return;
      }

      if (
        json.recommendation &&
        activeModal &&
        (activeModal.kind === "review" ||
          activeModal.kind === "generated-result") &&
        activeModal.recommendation.id === id
      ) {
        setActiveModal({
          kind: "review",
          recommendation: json.recommendation,
        });
      }

      await loadRecommendations();
      setLastUpdatedLabel(formatIstNowTimeLabel());
    } catch {
      setActionError("Network error updating recommendation review.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleApply = async (id: string) => {
    setActionLoadingId(id);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/admin/ai-recommendations/${encodeURIComponent(id)}/apply`,
        { method: "POST" }
      );
      if (redirectIfUnauthorized(res.status)) return;

      const json = (await res.json().catch(() => ({}))) as {
        recommendation?: AiRecommendationDto;
        error?: { message?: string };
      };

      if (!res.ok) {
        setActionError(
          json.error?.message ?? "Failed to apply recommendation to menu."
        );
        return;
      }

      if (
        json.recommendation &&
        activeModal &&
        (activeModal.kind === "review" ||
          activeModal.kind === "generated-result") &&
        activeModal.recommendation.id === id
      ) {
        setActiveModal({
          kind: "review",
          recommendation: json.recommendation,
        });
      }

      await Promise.all([
        loadRecommendations(),
        loadTodayMealsOverview(),
        loadSlotContext(mealDate, mealType),
      ]);
      setLastUpdatedLabel(formatIstNowTimeLabel());
    } catch {
      setActionError("Network error applying recommendation to menu.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleApproveRecipe = async (recipeId: string) => {
    setApprovingRecipeId(recipeId);
    setSlotContextError(null);
    try {
      const res = await fetch(
        `/api/admin/recipes/${encodeURIComponent(recipeId)}/approve`,
        { method: "POST" }
      );
      if (redirectIfUnauthorized(res.status)) return;
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setSlotContextError(
          json.error?.message ?? "Failed to approve recipe."
        );
        return;
      }
      await Promise.all([
        loadSlotContext(mealDate, mealType),
        loadRecommendations(),
      ]);
    } finally {
      setApprovingRecipeId(null);
    }
  };

  // Build normalized Today's 3-Meal Overview slots
  const todayOverviewSlots: DailyMealOverviewSlot[] = useMemo(() => {
    return MEAL_ORDER.map((m) => {
      const resolved = todayMenus.find((item) => item.mealType === m);
      const calc = todayCalcs[m] ?? null;
      const slotRecs = recommendations.filter(
        (r) => r.mealDate === todayIst && r.mealType === m
      );
      const hasPending = slotRecs.some(
        (r) => r.status === RecommendationStatus.PENDING
      );
      const hasApprovedOrApplied = slotRecs.some(
        (r) =>
          r.status === RecommendationStatus.APPROVED ||
          r.status === RecommendationStatus.APPLIED
      );

      const isClosed = Boolean(resolved?.isMealClosed || calc?.isMealClosed);
      let planningStatus: DailyMealPlanningStatus = "Not Planned";
      if (isClosed) {
        planningStatus = "Closed";
      } else if (hasPending) {
        planningStatus = "Pending";
      } else if ((resolved?.dishes.length ?? 0) > 0 || hasApprovedOrApplied) {
        planningStatus = "Planned";
      }

      return {
        mealDate: todayIst,
        mealType: m,
        label: MEAL_META[m].label,
        timingLabel: MEAL_META[m].timingLabel,
        source: resolved?.source ?? "NONE",
        dishes: resolved?.dishes ?? [],
        isPublished: Boolean(resolved?.isPublished),
        isMealClosed: isClosed,
        closedReason: resolved?.closedReason ?? calc?.closedReason ?? null,
        studentCount: calc ? calc.authoritativeCounts.prepCount : null,
        planningStatus,
        relatedRecommendation: slotRecs[0] ?? null,
        calculation: calc,
      };
    });
  }, [todayMenus, todayCalcs, recommendations, todayIst]);

  const latestRecommendation = recommendations[0] ?? null;

  // Single consolidated plain-language provider alert (never duplicates or leaks keys)
  const singleProviderBannerMessage = useMemo(() => {
    if (providerActionError) return providerActionError;
    if (providerError) return providerError;
    if (
      providerStatus &&
      !providerStatus.gemini.configured &&
      !providerStatus.nvidia.configured
    ) {
      return "AI providers are not configured. Set server-side Gemini or NVIDIA credentials in environment configuration to enable generation and assistant replies.";
    }
    return null;
  }, [providerActionError, providerError, providerStatus]);

  return (
    <AdminShell>
      <MotionConfig reducedMotion="user">
        <div className="-mx-3.5 -my-5 min-h-full bg-[#FAF8F5] px-3.5 py-5 font-body text-[#243447] sm:-mx-6 sm:px-6 lg:-mx-8 lg:-my-6 lg:px-8 lg:py-6">
          <div className="mx-auto flex max-w-[1380px] flex-col gap-5 sm:gap-6">
            {/* Page Header + Workspace Switcher */}
            <AiIntelligenceHeader
              providerStatus={providerStatus}
              providerError={providerError}
              refreshing={refreshing}
              refreshError={refreshError}
              lastUpdatedLabel={lastUpdatedLabel}
              activeSection={activeSection}
              onSectionChange={setActiveSection}
              onRefresh={handleGlobalRefresh}
              onOpenGenerate={() => handleOpenGenerate()}
            />

            {/* Single plain-language AI Provider Banner (never exposes keys) */}
            {singleProviderBannerMessage && (
              <div
                data-testid="ai-provider-error"
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12px] sm:text-[13px] font-medium text-[#A61E36]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{singleProviderBannerMessage}</span>
              </div>
            )}

            {activeSection === "overview" && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="flex flex-col gap-5 sm:gap-6"
              >
                {/* 1. Overview Stats (2 cols mobile/tablet, 4 cols desktop) */}
                <AiOverviewStats
                  counts={counts}
                  countsLoading={recsLoading}
                  countsError={recsError}
                  wasteAnalytics={wasteAnalytics}
                  wasteLoading={wasteLoading}
                  wasteError={wasteError}
                  wasteRangeLabel={wasteRange}
                  onOpenTotalDetails={() => setActiveModal({ kind: "total-details" })}
                  onFocusPendingApprovals={() => {
                    const el = document.getElementById("pending-approvals-section");
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  onFocusWasteSection={() => {
                    const el = document.getElementById("food-waste-trends-section");
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />

                {/* 2. Today's Meal Overview (1 col mobile, 3 cols tablet/desktop) */}
                <TodaysMealOverview
                  todayDate={todayIst}
                  meals={todayOverviewSlots}
                  loading={todayMealsLoading}
                  error={todayMealsError}
                  onRetry={() => void loadTodayMealsOverview()}
                  onSelectMeal={(slot) =>
                    setActiveModal({ kind: "meal-details", meal: slot })
                  }
                />

                {/* 3. Adaptive Main Grid: Latest + Pending, then Waste Trends + AI Assistant */}
                <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-12 lg:gap-5">
                  <div className="md:col-span-5">
                    <LatestRecommendationCard
                      recommendation={latestRecommendation}
                      loading={recsLoading}
                      error={recsError}
                      lastUpdatedLabel={lastUpdatedLabel}
                      onViewDetails={(rec) =>
                        void handleInspectRecommendation(rec.id)
                      }
                      onReview={(rec) =>
                        void handleInspectRecommendation(rec.id)
                      }
                      onOpenGenerate={() => handleOpenGenerate()}
                    />
                  </div>

                  <div className="md:col-span-7">
                    <PendingApprovalsCard
                      recommendations={recommendations}
                      loading={recsLoading}
                      error={recsError}
                      onRetry={() => void loadRecommendations()}
                      onReview={(rec) =>
                        void handleInspectRecommendation(rec.id)
                      }
                      onViewAll={() => setActiveModal({ kind: "view-all" })}
                      onApplyApproved={(rec) =>
                        void handleInspectRecommendation(rec.id)
                      }
                    />
                  </div>

                  <div className="md:col-span-6 lg:col-span-5">
                    <FoodWasteTrendsCard
                      analytics={wasteAnalytics}
                      loading={wasteLoading}
                      error={wasteError}
                      range={wasteRange}
                      onRangeChange={handleWasteRangeChange}
                      onRetry={() => void loadWasteAnalytics(wasteRange)}
                      onOpenWasteLogger={() => setActiveSection("waste")}
                    />
                  </div>

                  <div className="md:col-span-6 lg:col-span-7">
                    <MessMateAiAssistantCard providerStatus={providerStatus} />
                  </div>
                </div>
              </motion.div>
            )}

            {activeSection === "ingredients" && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-4"
              >
                <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#E8E2D9] bg-white p-4 shadow-[0_1px_3px_rgba(36,52,71,0.04)]">
                  <div>
                    <h2 className="font-headline text-[16px] font-bold text-[#243447]">
                      Authoritative Slot Context
                    </h2>
                    <p className="text-[12px] text-[#526071]">
                      Select any date and meal category to compute deterministic ingredient quantities from approved recipes.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="flex items-center gap-1.5 rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-2 text-[12px] font-semibold text-[#243447]">
                      <Calendar className="h-3.5 w-3.5 text-[#A61E36]" aria-hidden="true" />
                      <input
                        aria-label="Ingredient planning date"
                        type="date"
                        value={mealDate}
                        onChange={(e) => setMealDate(e.target.value)}
                        className="bg-transparent outline-none tabular-nums"
                      />
                    </label>
                    <select
                      aria-label="Ingredient planning meal"
                      value={mealType}
                      onChange={(e) => setMealType(e.target.value as MealType)}
                      className="min-h-[38px] rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-1.5 text-[12px] font-semibold text-[#243447] outline-none"
                    >
                      <option value={MealType.BREAKFAST}>Breakfast</option>
                      <option value={MealType.LUNCH}>Lunch</option>
                      <option value={MealType.DINNER}>Dinner</option>
                    </select>
                  </div>
                </div>

                <IngredientPlanningPanel
                  calculation={slotCalculation}
                  loading={loadingContext}
                  error={slotContextError}
                  onApproveRecipe={handleApproveRecipe}
                  approvingRecipeId={approvingRecipeId}
                />
              </motion.div>
            )}

            {activeSection === "waste" && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
              >
                <FoodWastePanel />
              </motion.div>
            )}
          </div>
        </div>

        {/* All 6 Modal Workflows */}
        <AiHelperModals
          modal={activeModal}
          counts={counts}
          recommendations={recommendations}
          mealDate={mealDate}
          mealType={mealType}
          targetDishToReplace={targetDishToReplace}
          instructions={instructions}
          currentMeal={currentMeal}
          slotCalculation={slotCalculation}
          loadingContext={loadingContext}
          generating={generating}
          actionLoadingId={actionLoadingId}
          actionError={actionError}
          detailLoading={detailLoading}
          onMealDateChange={setMealDate}
          onMealTypeChange={setMealType}
          onTargetDishChange={setTargetDishToReplace}
          onInstructionsChange={setInstructions}
          onClose={() => {
            setActionError(null);
            setActiveModal(null);
          }}
          onSubmitGenerate={handleSubmitGenerate}
          onSwitchToGenerate={handleOpenGenerate}
          onInspectRecommendation={(id) => void handleInspectRecommendation(id)}
          onReview={handleReview}
          onApply={handleApply}
        />
      </MotionConfig>
    </AdminShell>
  );
}
