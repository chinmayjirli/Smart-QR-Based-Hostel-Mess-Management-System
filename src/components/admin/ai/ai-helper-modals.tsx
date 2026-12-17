"use client";

import React, { useEffect, useState } from "react";
import { MealType, RecommendationStatus } from "@prisma/client";
import { AlertTriangle, Check, ShieldCheck, Sparkles, X } from "lucide-react";
import type {
  AiRecommendationDto,
  AuthoritativeCalculationResponseDto,
  DailyMealOverviewSlot,
  RecommendationCountsDto,
  ResolvedMealDto,
} from "./types";

export type ActiveAiModal =
  | { kind: "total-details" }
  | { kind: "meal-details"; meal: DailyMealOverviewSlot }
  | { kind: "generate"; presetMeal?: MealType }
  | { kind: "generated-result"; recommendation: AiRecommendationDto }
  | { kind: "review"; recommendation: AiRecommendationDto }
  | { kind: "view-all" }
  | null;

interface AiHelperModalsProps {
  modal: ActiveAiModal;
  counts: RecommendationCountsDto;
  recommendations: AiRecommendationDto[];
  mealDate: string;
  mealType: MealType;
  targetDishToReplace: string;
  instructions: string;
  currentMeal: ResolvedMealDto | null;
  slotCalculation: AuthoritativeCalculationResponseDto | null;
  loadingContext: boolean;
  generating: boolean;
  actionLoadingId: string | null;
  actionError: string | null;
  detailLoading: boolean;
  onMealDateChange: (val: string) => void;
  onMealTypeChange: (val: MealType) => void;
  onTargetDishChange: (val: string) => void;
  onInstructionsChange: (val: string) => void;
  onClose: () => void;
  onSubmitGenerate: (e: React.FormEvent) => Promise<void>;
  onSwitchToGenerate: (presetMeal?: MealType) => void;
  onInspectRecommendation: (id: string) => void;
  onReview: (id: string, decision: "APPROVE" | "REJECT", note?: string) => Promise<void>;
  onApply: (id: string) => Promise<void>;
}

export function AiHelperModals({
  modal,
  counts,
  recommendations,
  mealDate,
  mealType,
  targetDishToReplace,
  instructions,
  currentMeal,
  slotCalculation,
  loadingContext,
  generating,
  actionLoadingId,
  actionError,
  detailLoading,
  onMealDateChange,
  onMealTypeChange,
  onTargetDishChange,
  onInstructionsChange,
  onClose,
  onSubmitGenerate,
  onSwitchToGenerate,
  onInspectRecommendation,
  onReview,
  onApply,
}: AiHelperModalsProps) {
  const [reviewNote, setReviewNote] = useState("");
  const [applyConfirmId, setApplyConfirmId] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<"ALL" | RecommendationStatus>("ALL");

  useEffect(() => {
    setApplyConfirmId(null);
    setReviewNote("");
  }, [modal]);

  useEffect(() => {
    if (!modal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal, onClose]);

  if (!modal) return null;

  const isChapatiProtected = (dish: string) =>
    mealType === MealType.LUNCH && dish.trim().toLowerCase() === "chapati";

  const title =
    modal.kind === "total-details"
      ? "Total Recommendations Details"
      : modal.kind === "meal-details"
        ? `${modal.meal.label} — Meal Details`
        : modal.kind === "generate"
          ? "Generate Recommendation"
          : modal.kind === "generated-result"
            ? "Generated Recommendation Result"
            : modal.kind === "review"
              ? "Recommendation Review"
              : "All AI Recommendations";

  const filteredQueue =
    queueFilter === "ALL"
      ? recommendations
      : recommendations.filter((r) => r.status === queueFilter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#243447]/45 p-3 sm:p-6 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-modal-title"
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E8E2D9] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#E8E2D9] px-5 py-4">
          <h3 id="ai-modal-title" className="font-headline text-[17px] font-bold text-[#243447]">
            {title}
          </h3>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E8E2D9] text-[#526071] hover:bg-[#FAF8F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-[13px] text-[#243447] space-y-4">
          {actionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-[#A61E36]">
              {actionError}
            </div>
          )}

          {/* Modal 1: Total Recommendations Breakdown */}
          {modal.kind === "total-details" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3.5">
                <div className="text-[11px] text-[#526071]">Total Generated</div>
                <div className="font-headline text-[22px] font-bold text-[#243447] tabular-nums">
                  {counts.total}
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
                <div className="text-[11px] text-amber-800">Pending Review</div>
                <div className="font-headline text-[22px] font-bold text-amber-900 tabular-nums">
                  {counts.pending}
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5">
                <div className="text-[11px] text-emerald-800">Approved</div>
                <div className="font-headline text-[22px] font-bold text-emerald-800 tabular-nums">
                  {counts.approved}
                </div>
              </div>
              <div className="rounded-xl border border-[#E8B89D] bg-[#F3E8D5] p-3.5">
                <div className="text-[11px] text-[#243447]">Applied to Menu</div>
                <div
                  data-testid="ai-count-applied"
                  className="font-headline text-[22px] font-bold text-[#243447] tabular-nums"
                >
                  {counts.applied}
                </div>
              </div>
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5">
                <div className="text-[11px] text-[#A61E36]">Rejected</div>
                <div
                  data-testid="ai-count-rejected"
                  className="font-headline text-[22px] font-bold text-[#A61E36] tabular-nums"
                >
                  {counts.rejected}
                </div>
              </div>
              <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3.5">
                <div className="text-[11px] text-[#526071]">Stale</div>
                <div className="font-headline text-[22px] font-bold text-[#526071] tabular-nums">
                  {counts.stale}
                </div>
              </div>
            </div>
          )}

          {/* Modal 2: Today's Meal Details */}
          {modal.kind === "meal-details" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3">
                  <span className="text-[11px] font-semibold text-[#526071]">PLANNING STATUS</span>
                  <div className="mt-0.5 font-bold text-[#243447]">{modal.meal.planningStatus}</div>
                </div>
                <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3">
                  <span className="text-[11px] font-semibold text-[#526071]">PREP COUNT</span>
                  <div className="mt-0.5 font-bold text-[#243447] tabular-nums">
                    {modal.meal.studentCount !== null
                      ? `${modal.meal.studentCount} students`
                      : "Unavailable"}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#E8E2D9] p-3.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-[#526071]">
                  PLANNED MENU ({modal.meal.source})
                </span>
                {modal.meal.dishes.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {modal.meal.dishes.map((dish) => (
                      <span
                        key={dish}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2.5 py-1 text-[12px] font-medium"
                      >
                        {dish}
                        {modal.meal.mealType === MealType.LUNCH &&
                          dish.trim().toLowerCase() === "chapati" && (
                            <ShieldCheck className="h-3.5 w-3.5 text-[#A61E36]" />
                          )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#526071]">No dishes assigned yet.</p>
                )}
              </div>

              {modal.meal.relatedRecommendation && (
                <div className="rounded-xl border border-[#E8B89D] bg-[#F3E8D5]/40 p-3.5 space-y-1">
                  <span className="text-[11px] font-semibold text-[#A61E36]">
                    RELATED AI RECOMMENDATION ({modal.meal.relatedRecommendation.status})
                  </span>
                  <div className="font-bold text-[#243447]">
                    {modal.meal.relatedRecommendation.suggestedDish}
                  </div>
                  <p className="text-[12px] text-[#526071]">
                    {modal.meal.relatedRecommendation.reasoning}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Modal 3: Generate Recommendation Form */}
          {modal.kind === "generate" && (
            <form
              id="generate-recommendation-form"
              onSubmit={(e) => void onSubmitGenerate(e)}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ai-rec-date" className="text-[12px] font-semibold text-[#243447]">
                    Target Date
                  </label>
                  <input
                    id="ai-rec-date"
                    type="date"
                    value={mealDate}
                    onChange={(e) => onMealDateChange(e.target.value)}
                    required
                    className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] bg-white px-3 font-mono text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor="ai-rec-meal" className="text-[12px] font-semibold text-[#243447]">
                    Meal Type
                  </label>
                  <select
                    id="ai-rec-meal"
                    value={mealType}
                    onChange={(e) => onMealTypeChange(e.target.value as MealType)}
                    className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] bg-white px-3 text-[13px]"
                  >
                    <option value={MealType.BREAKFAST}>Breakfast</option>
                    <option value={MealType.LUNCH}>Lunch</option>
                    <option value={MealType.DINNER}>Dinner</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ai-rec-replace" className="text-[12px] font-semibold text-[#243447]">
                  Dish to Replace (Optional)
                </label>
                <select
                  id="ai-rec-replace"
                  value={targetDishToReplace}
                  onChange={(e) => onTargetDishChange(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] bg-white px-3 text-[13px]"
                >
                  <option value="">Suggest complementary vegetarian dish</option>
                  {(currentMeal?.dishes ?? []).map((dish) => {
                    const protectedChapati = isChapatiProtected(dish);
                    return (
                      <option key={dish} value={dish} disabled={protectedChapati}>
                        {dish}
                        {protectedChapati ? " (Protected in Lunch)" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ai-rec-instructions"
                  className="text-[12px] font-semibold text-[#243447]"
                >
                  Optional Instructions
                </label>
                <textarea
                  id="ai-rec-instructions"
                  rows={2}
                  maxLength={400}
                  value={instructions}
                  onChange={(e) => onInstructionsChange(e.target.value)}
                  placeholder="e.g. High-protein Karnataka style dinner; light spice"
                  className="mt-1 w-full rounded-xl border border-[#E8E2D9] bg-white px-3 py-2 text-[12px] text-[#243447] focus:border-[#A61E36] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#526071]">
                  100% vegetarian policy &amp; Lunch Chapati invariant remain enforced on server.
                </p>
              </div>

              <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3 text-[12px] space-y-1">
                <div className="flex items-center justify-between font-semibold text-[#243447]">
                  <span>Current Menu ({currentMeal?.source ?? "Loading..."})</span>
                  {slotCalculation && (
                    <span className="tabular-nums">
                      Authoritative Meal Count: {slotCalculation.mealCountUsed}
                    </span>
                  )}
                </div>
                <p className="text-[#526071]">
                  {loadingContext
                    ? "Loading current menu & counts..."
                    : currentMeal?.dishes.length
                      ? currentMeal.dishes.join(", ")
                      : "No dishes currently scheduled for this slot."}
                </p>
              </div>
            </form>
          )}

          {/* Modal 4 & 5: Generated Result / Review Recommendation */}
          {(modal.kind === "generated-result" || modal.kind === "review") && (
            <div className="space-y-3">
              {detailLoading ? (
                <div className="h-32 animate-pulse rounded-xl bg-[#FAF8F5]" />
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-headline text-[16px] font-bold text-[#243447]">
                        {modal.recommendation.suggestedDish}
                      </div>
                      <div className="text-[12px] text-[#526071] tabular-nums">
                        {modal.recommendation.mealType} · {modal.recommendation.mealDate} ·{" "}
                        {modal.recommendation.provider} ({modal.recommendation.model})
                      </div>
                    </div>
                    <span className="rounded-full border border-[#E8E2D9] bg-[#FAF8F5] px-2.5 py-0.5 text-[11px] font-semibold">
                      {modal.recommendation.status}
                    </span>
                  </div>

                  {modal.recommendation.isCurrentlyStale && (
                    <div
                      data-testid="stale-recommendation-warning"
                      className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-900"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {modal.recommendation.staleReason ??
                          "Menu, count, or recipe changed since this recommendation was generated."}
                      </span>
                    </div>
                  )}

                  <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3 text-[12px] space-y-1.5">
                    <div className="font-semibold text-[#243447]">AI Explanation</div>
                    <p className="leading-relaxed text-[#526071]">
                      {modal.recommendation.reasoning}
                    </p>
                    {modal.recommendation.alternativeDishes.length > 0 && (
                      <p className="pt-1 text-[11px] text-[#526071]">
                        <strong>Alternatives:</strong>{" "}
                        {modal.recommendation.alternativeDishes.join(", ")}
                      </p>
                    )}
                  </div>

                  {modal.recommendation.ingredientSummaryJson && (
                    <div className="rounded-xl border border-[#E8E2D9] p-3 text-[12px] space-y-1.5">
                      <div className="font-semibold text-[#243447]">
                        Deterministic Ingredients (v
                        {modal.recommendation.ingredientSummaryJson.recipeVersion} · Count{" "}
                        {modal.recommendation.mealCountUsed})
                      </div>
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-[#526071]">
                        {modal.recommendation.ingredientSummaryJson.ingredients.map((ing) => (
                          <li key={ing.normalizedName} className="flex justify-between gap-2">
                            <span>{ing.name}</span>
                            <span className="font-mono font-semibold text-[#243447]">
                              {ing.displayTotal}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {modal.recommendation.status === RecommendationStatus.PENDING && (
                    <div>
                      <label htmlFor="review-note" className="text-[12px] font-semibold">
                        Review Note (Optional)
                      </label>
                      <input
                        id="review-note"
                        type="text"
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                        placeholder="Add approval/rejection note..."
                        className="mt-1 h-10 w-full rounded-xl border border-[#E8E2D9] px-3 text-[12px]"
                      />
                    </div>
                  )}

                  {applyConfirmId === modal.recommendation.id && (
                    <div className="rounded-xl border border-[#A61E36]/40 bg-red-50/70 p-3.5 space-y-2.5">
                      <p className="text-[12px] font-semibold text-[#243447]">
                        Confirm publishing daily menu override for {modal.recommendation.mealDate} (
                        {modal.recommendation.mealType})?
                      </p>
                      <p className="text-[11px] text-[#526071]">
                        Proposed dishes: {modal.recommendation.proposedDishes.join(", ")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void onApply(modal.recommendation.id)}
                          disabled={actionLoadingId === modal.recommendation.id}
                          className="rounded-xl bg-[#A61E36] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-[#8E182D]"
                        >
                          Confirm &amp; Apply Daily Override
                        </button>
                        <button
                          type="button"
                          onClick={() => setApplyConfirmId(null)}
                          className="rounded-xl border border-[#E8E2D9] bg-white px-3 py-2 text-[12px] font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Modal 6: View All Pending & Queue */}
          {modal.kind === "view-all" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["ALL", "All", counts.total],
                    [RecommendationStatus.PENDING, "Pending", counts.pending],
                    [RecommendationStatus.APPROVED, "Approved", counts.approved],
                    [RecommendationStatus.APPLIED, "Applied", counts.applied],
                    [RecommendationStatus.REJECTED, "Rejected", counts.rejected],
                    [RecommendationStatus.STALE, "Stale", counts.stale],
                  ] as const
                ).map(([key, label, cnt]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setQueueFilter(key)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      queueFilter === key
                        ? "bg-[#243447] text-white"
                        : "border border-[#E8E2D9] bg-[#FAF8F5] text-[#526071]"
                    }`}
                  >
                    {label} ({cnt})
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {filteredQueue.length === 0 ? (
                  <p className="py-6 text-center text-[12px] text-[#526071]">
                    No recommendations match this filter.
                  </p>
                ) : (
                  filteredQueue.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#243447] truncate">
                          {item.suggestedDish}
                        </div>
                        <div className="text-[11px] text-[#526071] tabular-nums">
                          {item.mealType} · {item.mealDate} · {item.status}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspectRecommendation(item.id)}
                        className="rounded-lg border border-[#E8E2D9] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#243447] hover:border-[#A61E36]"
                      >
                        Review / Details
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E8E2D9] bg-[#FAF8F5] px-5 py-3.5">
          {modal.kind === "meal-details" && (
            <button
              type="button"
              onClick={() => onSwitchToGenerate(modal.meal.mealType)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#A61E36] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8E182D]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Generate for {modal.meal.label}</span>
            </button>
          )}

          {modal.kind === "generate" && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-xl border border-[#E8E2D9] bg-white px-4 py-2 text-[12px] font-semibold text-[#243447]"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="generate-recommendation-form"
                disabled={generating}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#A61E36] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8E182D] disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{generating ? "Generating..." : "Generate Recommendation"}</span>
              </button>
            </>
          )}

          {(modal.kind === "generated-result" || modal.kind === "review") && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#243447]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => onSwitchToGenerate(modal.recommendation.mealType)}
                className="min-h-[38px] rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#243447]"
              >
                Regenerate
              </button>
              {modal.recommendation.status === RecommendationStatus.PENDING && (
                <>
                  <button
                    type="button"
                    disabled={actionLoadingId === modal.recommendation.id}
                    onClick={() => void onReview(modal.recommendation.id, "REJECT", reviewNote)}
                    className="min-h-[38px] rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-[12px] font-semibold text-[#A61E36]"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={actionLoadingId === modal.recommendation.id}
                    onClick={() => void onReview(modal.recommendation.id, "APPROVE", reviewNote)}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#A61E36] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#8E182D]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Approve</span>
                  </button>
                </>
              )}
              {modal.recommendation.status === RecommendationStatus.APPROVED &&
                applyConfirmId !== modal.recommendation.id && (
                  <button
                    type="button"
                    onClick={() => setApplyConfirmId(modal.recommendation.id)}
                    className="min-h-[38px] rounded-xl bg-[#243447] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#1b2837]"
                  >
                    Apply to Menu
                  </button>
                )}
            </>
          )}

          {(modal.kind === "total-details" || modal.kind === "view-all" || modal.kind === "meal-details") && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] rounded-xl bg-[#243447] px-4 py-2 text-[12px] font-semibold text-white"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
