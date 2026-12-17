"use client";

import React from "react";
import { RecommendationStatus } from "@prisma/client";
import { CheckCircle2 } from "lucide-react";
import type { AiRecommendationDto } from "./types";

interface PendingApprovalsCardProps {
  recommendations: AiRecommendationDto[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onReview: (rec: AiRecommendationDto) => void;
  onViewAll: () => void;
  onApplyApproved?: (rec: AiRecommendationDto) => void;
}

function formatMealTitle(meal: string) {
  return meal.charAt(0) + meal.slice(1).toLowerCase();
}

export function PendingApprovalsCard({
  recommendations,
  loading,
  error,
  onRetry,
  onReview,
  onViewAll,
  onApplyApproved,
}: PendingApprovalsCardProps) {
  const pendingItems = recommendations.filter((r) => r.status === RecommendationStatus.PENDING);
  const readyApproved = recommendations.filter((r) => r.status === RecommendationStatus.APPROVED);
  const visiblePending = pendingItems.slice(0, 3);

  return (
    <section
      id="pending-approvals-section"
      aria-label="Pending Approvals"
      className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-[16px] sm:text-[18px] font-bold text-[#243447]">
            Pending Approvals
          </h2>
          <p className="text-[12px] text-[#526071]">
            Latest 3 vegetarian recommendations awaiting review
          </p>
        </div>

        <button
          type="button"
          data-testid="btn-view-all-pending"
          onClick={onViewAll}
          className="inline-flex min-h-[36px] shrink-0 items-center rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#A61E36] sm:text-[#243447] transition hover:bg-[#FAF8F5]"
        >
          View All
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-5 text-center space-y-2">
          <p className="text-[13px] font-semibold text-[#A61E36]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#243447]"
          >
            Retry Queue
          </button>
        </div>
      ) : loading && recommendations.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-[#FAF8F5]" />
          ))}
        </div>
      ) : visiblePending.length === 0 ? (
        <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-6 text-center flex flex-col items-center gap-2">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="text-[14px] font-semibold text-[#243447]">No pending approvals</p>
          <p className="text-[12px] text-[#526071]">
            All AI meal recommendations have been reviewed.
          </p>
          {readyApproved.length > 0 && (
            <button
              type="button"
              onClick={onViewAll}
              className="mt-1 rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#243447] hover:bg-[#F3E8D5]"
            >
              {readyApproved.length} Approved — View Queue to Apply
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visiblePending.map((item) => (
            <div
              key={item.id}
              data-testid={`recommendation-card-${item.id}`}
              className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#243447] px-2 py-0.5 text-[10px] font-semibold text-white">
                    {formatMealTitle(item.mealType)}
                  </span>
                  <span className="text-[11px] text-[#526071] tabular-nums">
                    Target: {item.mealDate}
                  </span>
                  {item.isCurrentlyStale && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                      Stale
                    </span>
                  )}
                </div>
                <div className="mt-1 font-headline text-[14px] sm:text-[15px] font-bold text-[#243447] truncate">
                  {item.suggestedDish}
                </div>
                <div className="mt-0.5 text-[11px] text-[#526071] tabular-nums">
                  {item.provider} · Prep count: {item.mealCountUsed} · Recipe:{" "}
                  {item.recipeAvailability}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onReview(item)}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#243447] transition hover:border-[#A61E36]"
              >
                Review
              </button>
            </div>
          ))}

          {readyApproved.length > 0 && onApplyApproved && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-emerald-900">
                <strong>{readyApproved[0]!.suggestedDish}</strong> ({readyApproved[0]!.mealDate}{" "}
                {formatMealTitle(readyApproved[0]!.mealType)}) is approved and ready to publish.
              </span>
              <button
                type="button"
                onClick={() => onApplyApproved(readyApproved[0]!)}
                className="rounded-lg bg-[#243447] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#1b2837]"
              >
                Apply to Menu
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
