"use client";

import React from "react";
import { RecommendationStatus } from "@prisma/client";
import { AlertTriangle, Sparkles, UtensilsCrossed } from "lucide-react";
import { resolveDishThumbnail } from "@/lib/menu/dish-images";
import type { AiRecommendationDto } from "./types";

interface LatestRecommendationCardProps {
  recommendation: AiRecommendationDto | null;
  loading: boolean;
  error: string | null;
  lastUpdatedLabel: string | null;
  onViewDetails: (rec: AiRecommendationDto) => void;
  onReview: (rec: AiRecommendationDto) => void;
  onOpenGenerate: () => void;
}

function getStatusPillStyle(status: RecommendationStatus) {
  if (status === RecommendationStatus.APPROVED) {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (status === RecommendationStatus.APPLIED) {
    return "border-[#243447]/20 bg-[#F3E8D5] text-[#243447]";
  }
  if (status === RecommendationStatus.REJECTED) {
    return "border-red-200 bg-red-50 text-[#A61E36]";
  }
  if (status === RecommendationStatus.STALE) {
    return "border-amber-300 bg-amber-100 text-amber-900";
  }
  return "border-amber-200 bg-amber-50 text-amber-800";
}

function formatMealTitle(meal: string) {
  return meal.charAt(0) + meal.slice(1).toLowerCase();
}

export function LatestRecommendationCard({
  recommendation,
  loading,
  error,
  lastUpdatedLabel,
  onViewDetails,
  onReview,
  onOpenGenerate,
}: LatestRecommendationCardProps) {
  const thumb = recommendation ? resolveDishThumbnail(recommendation.suggestedDish) : null;

  return (
    <section
      aria-label="Latest AI Recommendation"
      className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] flex flex-col gap-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-headline text-[15px] sm:text-[16px] font-bold text-[#243447]">
            Latest AI Recommendation
          </h2>
          <p className="text-[11px] text-[#526071] tabular-nums">
            {lastUpdatedLabel ? `Updated ${lastUpdatedLabel}` : "Live queue"}
          </p>
        </div>

        {recommendation && (
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getStatusPillStyle(recommendation.status)}`}
          >
            {recommendation.status.charAt(0) + recommendation.status.slice(1).toLowerCase()}
          </span>
        )}
      </div>

      {error ? (
        <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-4 text-[12px] text-[#A61E36]">
          {error}
        </div>
      ) : loading && !recommendation ? (
        <div className="h-36 animate-pulse rounded-xl bg-[#FAF8F5]" />
      ) : !recommendation ? (
        <div className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] py-6 px-4 text-center flex flex-col items-center gap-2.5">
          <UtensilsCrossed className="h-6 w-6 text-[#526071]" aria-hidden="true" />
          <p className="text-[13px] font-semibold text-[#243447]">No recommendations yet</p>
          <p className="text-[12px] text-[#526071]">
            Generate a vegetarian dish suggestion for upcoming meals.
          </p>
          <button
            type="button"
            onClick={onOpenGenerate}
            className="mt-1 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#A61E36] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#8E182D]"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Generate Recommendation</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="latest-generated-recommendation"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center gap-3.5">
            {thumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumb.src}
                alt={thumb.alt}
                loading="lazy"
                className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl border border-[#E8E2D9] object-cover shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-headline text-[14px] sm:text-[15px] font-bold text-[#243447] truncate">
                {recommendation.suggestedDish}
              </div>
              <div className="mt-0.5 text-[11px] sm:text-[12px] text-[#526071] tabular-nums">
                {formatMealTitle(recommendation.mealType)} · Target: {recommendation.mealDate} ·{" "}
                {recommendation.provider}
              </div>
            </div>
          </div>

          {recommendation.isCurrentlyStale && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{recommendation.staleReason ?? "Context changed; review carefully."}</span>
            </div>
          )}

          <p className="rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3 text-[12px] leading-relaxed text-[#526071] line-clamp-3">
            {recommendation.reasoning}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={() => onViewDetails(recommendation)}
              className="flex-1 min-h-[40px] rounded-xl border border-[#E8E2D9] bg-white px-3 py-2 text-[12px] font-semibold text-[#243447] transition hover:bg-[#FAF8F5]"
            >
              View Details
            </button>
            <button
              type="button"
              onClick={() => onReview(recommendation)}
              className="flex-1 min-h-[40px] rounded-xl bg-[#A61E36] px-3 py-2 text-[12px] font-semibold text-white transition hover:bg-[#8E182D]"
            >
              {recommendation.status === RecommendationStatus.PENDING
                ? "Review Recommendation"
                : "Inspect Status"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
