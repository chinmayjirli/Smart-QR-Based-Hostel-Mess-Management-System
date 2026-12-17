"use client";

import React from "react";
import { CheckCircle2, Clock3, Leaf, Sparkles } from "lucide-react";
import type { RecommendationCountsDto, WasteAnalyticsOverviewDto } from "./types";

interface AiOverviewStatsProps {
  counts: RecommendationCountsDto;
  countsLoading: boolean;
  countsError: string | null;
  wasteAnalytics: WasteAnalyticsOverviewDto | null;
  wasteLoading: boolean;
  wasteError: string | null;
  wasteRangeLabel: "7d" | "30d";
  onOpenTotalDetails: () => void;
  onFocusPendingApprovals: () => void;
  onFocusWasteSection: () => void;
}

export function AiOverviewStats({
  counts,
  countsLoading,
  countsError,
  wasteAnalytics,
  wasteLoading,
  wasteError,
  wasteRangeLabel,
  onOpenTotalDetails,
  onFocusPendingApprovals,
  onFocusWasteSection,
}: AiOverviewStatsProps) {
  const loggedSlots = wasteAnalytics?.range.loggedMealSlots ?? 0;
  const totalKgText = wasteError
    ? "Unavailable"
    : wasteLoading && !wasteAnalytics
      ? "…"
      : loggedSlots > 0
        ? `${wasteAnalytics!.totals.totalLeftoverFoodKg.toFixed(1)} kg`
        : "0.0 kg";

  return (
    <section
      aria-label="Overview Statistics"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {/* 1. Total Recommendations (clickable -> detail summary modal) */}
      <button
        type="button"
        data-testid="stat-card-total"
        onClick={onOpenTotalDetails}
        className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 text-left shadow-[0_1px_3px_rgba(36,52,71,0.04)] transition hover:-translate-y-0.5 hover:border-[#D5CBBF] hover:shadow-[0_6px_16px_rgba(36,52,71,0.06)] flex flex-col justify-between gap-3"
      >
        <div className="flex items-center justify-between w-full gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3E8D5] text-[#243447] shrink-0">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline text-[11px] font-semibold text-[#A61E36]">
            View breakdown
          </span>
        </div>
        <div>
          <div className="font-headline text-[24px] sm:text-[28px] font-bold leading-none text-[#243447] tabular-nums">
            {countsLoading ? "…" : countsError ? "—" : counts.total}
          </div>
          <div className="mt-1.5 text-[12px] sm:text-[13px] font-semibold text-[#243447]">
            Total Recommendations
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-[#526071]">
            Click for status summary
          </div>
        </div>
      </button>

      {/* 2. Pending Approvals (clickable -> pending queue) */}
      <button
        type="button"
        data-testid="stat-card-pending"
        onClick={onFocusPendingApprovals}
        className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 text-left shadow-[0_1px_3px_rgba(36,52,71,0.04)] transition hover:-translate-y-0.5 hover:border-[#D5CBBF] hover:shadow-[0_6px_16px_rgba(36,52,71,0.06)] flex flex-col justify-between gap-3"
      >
        <div className="flex items-center justify-between w-full gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-800 shrink-0">
            <Clock3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline text-[11px] font-semibold text-amber-800">
            {counts.pending > 0 ? "Action needed" : "Up to date"}
          </span>
        </div>
        <div>
          <div
            data-testid="ai-count-pending"
            className="font-headline text-[24px] sm:text-[28px] font-bold leading-none text-[#A61E36] tabular-nums"
          >
            {countsLoading ? "…" : countsError ? "—" : counts.pending}
          </div>
          <div className="mt-1.5 text-[12px] sm:text-[13px] font-semibold text-[#243447]">
            Pending Approvals
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-[#526071]">
            Awaiting warden review
          </div>
        </div>
      </button>

      {/* 3. Approved Recommendations */}
      <div className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between w-full gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 shrink-0">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline text-[11px] font-semibold text-emerald-800">
            Ready to apply
          </span>
        </div>
        <div>
          <div
            data-testid="ai-count-approved"
            className="font-headline text-[24px] sm:text-[28px] font-bold leading-none text-[#243447] tabular-nums"
          >
            {countsLoading ? "…" : countsError ? "—" : counts.approved}
          </div>
          <div className="mt-1.5 text-[12px] sm:text-[13px] font-semibold text-[#243447]">
            Approved Recommendations
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-[#526071]">
            {counts.applied} applied to active menu
          </div>
        </div>
      </div>

      {/* 4. Food Waste Overview (clickable -> waste monitoring section) */}
      <button
        type="button"
        data-testid="stat-card-waste"
        onClick={onFocusWasteSection}
        className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 text-left shadow-[0_1px_3px_rgba(36,52,71,0.04)] transition hover:-translate-y-0.5 hover:border-[#D5CBBF] hover:shadow-[0_6px_16px_rgba(36,52,71,0.06)] flex flex-col justify-between gap-3"
      >
        <div className="flex items-center justify-between w-full gap-2">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8B89D]/35 text-[#243447] shrink-0">
            <Leaf className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="hidden sm:inline text-[11px] font-semibold text-[#526071]">
            Last {wasteRangeLabel === "7d" ? "7 days" : "30 days"}
          </span>
        </div>
        <div>
          <div className="font-headline text-[24px] sm:text-[28px] font-bold leading-none text-[#243447] tabular-nums">
            {totalKgText}
          </div>
          <div className="mt-1.5 text-[12px] sm:text-[13px] font-semibold text-[#243447]">
            Food Waste Overview
          </div>
          <div className="hidden sm:block mt-0.5 text-[11px] text-[#526071]">
            {wasteError
              ? "Waste service unavailable"
              : loggedSlots > 0
                ? `Logged across ${loggedSlots} meal service(s)`
                : "No waste records logged yet"}
          </div>
        </div>
      </button>
    </section>
  );
}
