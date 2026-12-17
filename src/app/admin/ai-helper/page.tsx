"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType, RecommendationStatus } from "@prisma/client";
import { Calculator, Scale, Utensils } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { MotionConfig } from "motion/react";
import { AiOverviewPanel } from "@/components/admin/ai/ai-overview-panel";
import { ApprovalReviewPanel } from "@/components/admin/ai/approval-review-panel";
import { MealRecommendationsPanel } from "@/components/admin/ai/meal-recommendations-panel";

const IngredientPlanningPanel = dynamic(
  () =>
    import("@/components/admin/ai/ingredient-planning-panel").then(
      (mod) => mod.IngredientPlanningPanel
    ),
  {
    loading: () => (
      <div className="h-64 animate-pulse rounded-lg border border-[#E8B89D] bg-white" />
    ),
  }
);

const FoodWastePanel = dynamic(
  () =>
    import("@/components/admin/ai/food-waste-panel").then((mod) => mod.FoodWastePanel),
  {
    loading: () => (
      <div className="h-64 animate-pulse rounded-lg border border-[#E8B89D] bg-white" />
    ),
  }
);
import type {
  AiRecommendationDto,
  AuthoritativeCalculationResponseDto,
  ProviderStatusDto,
  RecommendationCountsDto,
  ResolvedMealDto,
} from "@/components/admin/ai/types";
import { AdminShell } from "@/components/layout/admin-shell";
import { toIstDateString } from "@/lib/time/ist";

type WorkspaceTab = "recommendations" | "ingredients" | "waste";

const EMPTY_COUNTS: RecommendationCountsDto = {
  total: 0,
  pending: 0,
  approved: 0,
  rejected: 0,
  applied: 0,
  stale: 0,
};

function formatFriendlyAiError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("missing") || lower.includes("placeholder") || lower.includes("not configured")) {
    return "No AI provider is active on the server yet. Please add a valid Gemini or NVIDIA server key to generate meal recommendations.";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "The AI service took too long to respond. Please try again in a moment.";
  }
  if (lower.includes("rate limit") || lower.includes("quota") || lower.includes("429")) {
    return "The AI provider rate limit was reached. Please wait briefly before trying again.";
  }
  if (lower.includes("unavailable") || lower.includes("both ai providers failed")) {
    return "AI recommendation providers are temporarily unavailable. Please try again shortly.";
  }
  return rawMessage;
}

export default function AdminAiHelperPage() {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("recommendations");
  const [providerStatus, setProviderStatus] = useState<ProviderStatusDto | null>(null);
  const [recommendations, setRecommendations] = useState<AiRecommendationDto[]>([]);
  const [counts, setCounts] = useState<RecommendationCountsDto>(EMPTY_COUNTS);
  const [statusFilter, setStatusFilter] = useState<"ALL" | RecommendationStatus>("ALL");
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [providerError, setProviderError] = useState<string | null>(null);

  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [targetDishToReplace, setTargetDishToReplace] = useState("");
  const [currentMeal, setCurrentMeal] = useState<ResolvedMealDto | null>(null);
  const [slotCalculation, setSlotCalculation] =
    useState<AuthoritativeCalculationResponseDto | null>(null);
  const [contextLoading, setContextLoading] = useState(true);
  const [contextError, setContextError] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [latestGenerated, setLatestGenerated] = useState<AiRecommendationDto | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<AiRecommendationDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [approvingRecipeId, setApprovingRecipeId] = useState<string | null>(null);

  const loadOverviewAndQueue = useCallback(
    async (filter: "ALL" | RecommendationStatus = statusFilter) => {
      setOverviewLoading(true);
      try {
        const listUrl =
          filter === "ALL"
            ? "/api/admin/ai-recommendations"
            : `/api/admin/ai-recommendations?status=${encodeURIComponent(filter)}`;
        const [statusRes, listRes] = await Promise.all([
          fetch("/api/admin/ai-recommendations/status", { cache: "no-store" }),
          fetch(listUrl, { cache: "no-store" }),
        ]);

        if (statusRes.status === 401 || statusRes.status === 403 || listRes.status === 401) {
          routerRef.current.push("/admin/login");
          return;
        }

        if (statusRes.ok) {
          const stJson = (await statusRes.json()) as ProviderStatusDto;
          setProviderStatus(stJson);
          if (!stJson.gemini.configured && !stJson.nvidia.configured) {
            setProviderError(
              "No AI provider is active right now. Add a server AI key in deployment settings to enable new recommendations."
            );
          } else {
            setProviderError(null);
          }
        }
        if (listRes.ok) {
          const listJson = (await listRes.json()) as {
            recommendations?: AiRecommendationDto[];
            counts?: RecommendationCountsDto;
          };
          setRecommendations(listJson.recommendations ?? []);
          setCounts(listJson.counts ?? EMPTY_COUNTS);
        }
      } catch {
        setProviderError("Unable to reach the AI status service. Please refresh to try again.");
      } finally {
        setOverviewLoading(false);
      }
    },
    [statusFilter]
  );

  const loadSlotContext = useCallback(async (dateVal: string, mealVal: MealType) => {
    setContextLoading(true);
    setContextError(null);
    try {
      const [menuRes, calcRes] = await Promise.all([
        fetch(`/api/admin/menu?startDate=${encodeURIComponent(dateVal)}&days=1`, {
          cache: "no-store",
        }),
        fetch(
          `/api/admin/recipes/calculate?mealDate=${encodeURIComponent(dateVal)}&mealType=${encodeURIComponent(mealVal)}`,
          { cache: "no-store" }
        ),
      ]);

      if (menuRes.status === 401 || calcRes.status === 401) {
        routerRef.current.push("/admin/login");
        return;
      }

      if (menuRes.ok) {
        const menuJson = (await menuRes.json()) as {
          days?: Array<{ meals?: ResolvedMealDto[] }>;
        };
        const foundMeal =
          menuJson.days?.[0]?.meals?.find((m) => m.mealType === mealVal) ?? null;
        setCurrentMeal(foundMeal);
      }

      if (calcRes.ok) {
        const calcJson = (await calcRes.json()) as AuthoritativeCalculationResponseDto;
        setSlotCalculation(calcJson);
      } else {
        const errJson = (await calcRes.json().catch(() => ({}))) as { error?: { message: string } };
        setContextError(errJson.error?.message ?? "Failed to load meal ingredient calculations.");
      }
    } catch {
      setContextError("Network error while loading live menu and meal calculations.");
    } finally {
      setContextLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverviewAndQueue(statusFilter);
  }, [loadOverviewAndQueue, statusFilter]);

  useEffect(() => {
    void loadSlotContext(mealDate, mealType);
  }, [loadSlotContext, mealDate, mealType]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setProviderError(null);
    setActionError(null);
    setActionSuccess(null);

    try {
      const res = await fetch("/api/admin/ai-recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mealDate,
          mealType,
          targetDishToReplace: targetDishToReplace || null,
        }),
      });

      const json = (await res.json()) as {
        recommendation?: AiRecommendationDto;
        error?: { message: string; code?: string };
      };

      if (!res.ok) {
        const raw = json.error?.message ?? "Failed to generate recommendation.";
        setProviderError(formatFriendlyAiError(raw));
        return;
      }

      if (json.recommendation) {
        setLatestGenerated(json.recommendation);
        setSelectedDetail(json.recommendation);
      }
      await loadOverviewAndQueue(statusFilter);
    } catch {
      setProviderError("Network error while generating recommendation. Please check your connection.");
    } finally {
      setGenerating(false);
    }
  };

  const handleInspectDetail = async (id: string) => {
    setDetailLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/ai-recommendations/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        recommendation?: AiRecommendationDto;
        error?: { message: string };
      };
      if (!res.ok || !json.recommendation) {
        setActionError(json.error?.message ?? "Could not load recommendation details.");
        return;
      }
      setSelectedDetail(json.recommendation);
    } catch {
      setActionError("Network error while fetching recommendation details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleReview = async (
    id: string,
    decision: "APPROVE" | "REJECT",
    reviewNote?: string
  ) => {
    setActionLoadingId(id);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await fetch(`/api/admin/ai-recommendations/${encodeURIComponent(id)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          reviewNote: reviewNote?.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        recommendation?: AiRecommendationDto;
        error?: { message: string };
      };
      if (!res.ok) {
        setActionError(json.error?.message ?? "Review action failed.");
        await Promise.all([loadOverviewAndQueue(statusFilter), handleInspectDetail(id)]);
        return;
      }

      setActionSuccess(
        decision === "APPROVE"
          ? "Recommendation approved. Click Apply to Menu when ready to publish the daily override."
          : "Recommendation rejected."
      );
      if (json.recommendation && selectedDetail?.id === id) {
        setSelectedDetail(json.recommendation);
      }
      await loadOverviewAndQueue(statusFilter);
    } catch {
      setActionError("Network error during recommendation review.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleApply = async (id: string) => {
    setActionLoadingId(id);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await fetch(`/api/admin/ai-recommendations/${encodeURIComponent(id)}/apply`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        recommendation?: AiRecommendationDto;
        error?: { message: string };
      };
      if (!res.ok) {
        setActionError(json.error?.message ?? "Could not apply recommendation to menu.");
        await Promise.all([loadOverviewAndQueue(statusFilter), handleInspectDetail(id)]);
        return;
      }

      setActionSuccess("Approved recommendation applied as daily menu override.");
      if (json.recommendation) {
        setSelectedDetail(json.recommendation);
      }
      await Promise.all([
        loadOverviewAndQueue(statusFilter),
        loadSlotContext(mealDate, mealType),
      ]);
    } catch {
      setActionError("Network error while applying approved recommendation.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleApproveRecipe = async (recipeId: string) => {
    setApprovingRecipeId(recipeId);
    setContextError(null);
    try {
      const res = await fetch(`/api/admin/recipes/${encodeURIComponent(recipeId)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewNote: "Verified from AI Meal Planning workspace" }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
        setContextError(json.error?.message ?? "Failed to approve recipe.");
        return;
      }
      await loadSlotContext(mealDate, mealType);
    } catch {
      setContextError("Network error while approving recipe.");
    } finally {
      setApprovingRecipeId(null);
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "recommendations", label: "Meal Recommendations", icon: Utensils },
    { id: "ingredients", label: "Ingredient Planning", icon: Calculator },
    { id: "waste", label: "Food Waste Analytics", icon: Scale },
  ];

  return (
    <AdminShell>
      <MotionConfig reducedMotion="user">
        <div className="space-y-4">
          <AiOverviewPanel
            providerStatus={providerStatus}
            providerError={providerError}
            loading={overviewLoading}
            onRefresh={() => {
              void loadOverviewAndQueue(statusFilter);
              void loadSlotContext(mealDate, mealType);
            }}
          />

          {/* Clean Section Tabs */}
          <div
            role="tablist"
            aria-label="AI Planning Sections"
            className="flex flex-wrap gap-2 border-b border-[#E8B89D]/80 pb-2"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    selected
                      ? "inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md bg-[#243447] px-3.5 py-2 text-xs font-semibold text-white shadow-sm"
                      : "inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-md border border-[#E8B89D] bg-white px-3.5 py-2 text-xs font-medium text-[#243447] hover:bg-[#F3E8D5]/60"
                  }
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === "recommendations" && (
            <div role="tabpanel" aria-label="Meal Recommendations" className="space-y-4">
              <MealRecommendationsPanel
                mealDate={mealDate}
                mealType={mealType}
                targetDishToReplace={targetDishToReplace}
                currentMeal={currentMeal}
                slotCalculation={slotCalculation}
                latestGenerated={latestGenerated}
                generating={generating}
                loadingContext={contextLoading}
                onMealDateChange={(val) => {
                  setMealDate(val);
                  setTargetDishToReplace("");
                }}
                onMealTypeChange={(val) => {
                  setMealType(val);
                  setTargetDishToReplace("");
                }}
                onTargetDishChange={setTargetDishToReplace}
                onGenerate={handleGenerate}
                onInspectInReview={(rec) => void handleInspectDetail(rec.id)}
              />

              <ApprovalReviewPanel
                recommendations={recommendations}
                counts={counts}
                statusFilter={statusFilter}
                selectedDetail={selectedDetail}
                detailLoading={detailLoading}
                actionLoadingId={actionLoadingId}
                actionError={actionError}
                actionSuccess={actionSuccess}
                onFilterChange={setStatusFilter}
                onInspect={(id) => void handleInspectDetail(id)}
                onReview={(id, decision, note) => void handleReview(id, decision, note)}
                onApply={handleApply}
                onCloseDetail={() => setSelectedDetail(null)}
              />
            </div>
          )}

          {activeTab === "ingredients" && (
            <div role="tabpanel" aria-label="Ingredient Planning">
              <IngredientPlanningPanel
                calculation={slotCalculation}
                loading={contextLoading}
                error={contextError}
                onApproveRecipe={handleApproveRecipe}
                approvingRecipeId={approvingRecipeId}
              />
            </div>
          )}

          {activeTab === "waste" && (
            <div role="tabpanel" aria-label="Food Waste Analytics">
              <FoodWastePanel />
            </div>
          )}
        </div>
      </MotionConfig>
    </AdminShell>
  );
}
