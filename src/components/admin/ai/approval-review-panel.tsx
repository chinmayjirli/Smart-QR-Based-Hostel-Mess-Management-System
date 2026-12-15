"use client";

import React, { useState } from "react";
import { RecommendationStatus } from "@prisma/client";
import {
  AlertTriangle,
  Check,
  ClipboardCheck,
  Eye,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { MM_EASE } from "@/components/motion/student-motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AiRecommendationDto, RecommendationCountsDto } from "./types";

interface ApprovalReviewPanelProps {
  recommendations: AiRecommendationDto[];
  counts: RecommendationCountsDto;
  statusFilter: "ALL" | RecommendationStatus;
  selectedDetail: AiRecommendationDto | null;
  detailLoading: boolean;
  actionLoadingId: string | null;
  actionError: string | null;
  actionSuccess: string | null;
  onFilterChange: (status: "ALL" | RecommendationStatus) => void;
  onInspect: (id: string) => void;
  onReview: (id: string, decision: "APPROVE" | "REJECT", reviewNote?: string) => void;
  onApply: (id: string) => Promise<void> | void;
  onCloseDetail: () => void;
}

function statusBadgeVariant(status: RecommendationStatus) {
  if (status === RecommendationStatus.APPROVED) return "default" as const;
  if (status === RecommendationStatus.APPLIED) return "success" as const;
  if (status === RecommendationStatus.REJECTED) return "destructive" as const;
  if (status === RecommendationStatus.STALE) return "warning" as const;
  return "secondary" as const;
}

export function ApprovalReviewPanel({
  recommendations,
  counts,
  statusFilter,
  selectedDetail,
  detailLoading,
  actionLoadingId,
  actionError,
  actionSuccess,
  onFilterChange,
  onInspect,
  onReview,
  onApply,
  onCloseDetail,
}: ApprovalReviewPanelProps) {
  const [reviewNotesById, setReviewNotesById] = useState<Record<string, string>>({});
  const [applyConfirmTarget, setApplyConfirmTarget] = useState<AiRecommendationDto | null>(null);

  const filterButtons: Array<{
    key: "ALL" | RecommendationStatus;
    label: string;
    count: number;
  }> = [
    { key: "ALL", label: "All", count: counts.total },
    { key: RecommendationStatus.PENDING, label: "Pending", count: counts.pending },
    { key: RecommendationStatus.APPROVED, label: "Approved", count: counts.approved },
    { key: RecommendationStatus.APPLIED, label: "Applied", count: counts.applied },
    { key: RecommendationStatus.REJECTED, label: "Rejected", count: counts.rejected },
    { key: RecommendationStatus.STALE, label: "Stale", count: counts.stale },
  ];

  const handleConfirmApply = async () => {
    if (!applyConfirmTarget) return;
    const id = applyConfirmTarget.id;
    setApplyConfirmTarget(null);
    await onApply(id);
  };

  return (
    <motion.section
      aria-label="Approval Review"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MM_EASE }}
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8B89D]/60 pb-3">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#243447] flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
            Recommendation Review &amp; Approval Queue
          </h2>
          <p className="text-xs text-[#243447]/75">
            Approving records human sign-off only. Updating the daily menu requires explicit confirmation
            via Apply to Menu.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter recommendations by status">
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => onFilterChange(btn.key)}
              className={
                statusFilter === btn.key
                  ? "rounded-full bg-[#A61E36] px-3 py-1 text-xs font-semibold text-white shadow-sm transition"
                  : "rounded-full border border-[#E8B89D] bg-[#F3E8D5]/60 px-3 py-1 text-xs font-semibold text-[#243447] transition hover:bg-[#F3E8D5]"
              }
            >
              {btn.label} ({btn.count})
            </button>
          ))}
        </div>
      </div>

      {actionError && <Alert variant="destructive">{actionError}</Alert>}
      {actionSuccess && <Alert variant="success">{actionSuccess}</Alert>}

      {/* Detail Inspection Drawer */}
      <AnimatePresence>
        {(selectedDetail || detailLoading) && (
          <motion.div
            data-testid="recommendation-detail-panel"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: MM_EASE }}
            className="rounded-lg border-2 border-[#243447] bg-[#F3E8D5]/35 p-4 space-y-3"
          >
            {detailLoading && !selectedDetail ? (
              <p className="text-xs text-[#243447]">Loading recommendation details and checking freshness...</p>
            ) : (
              selectedDetail && (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A61E36]">
                        Recommendation Detail · {selectedDetail.mealDate} · {selectedDetail.mealType}
                      </p>
                      <h3 className="font-headline text-base font-bold text-[#243447]">
                        Suggested: {selectedDetail.suggestedDish}
                        {selectedDetail.targetDishToReplace
                          ? ` (Replaces ${selectedDetail.targetDishToReplace})`
                          : ""}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={statusBadgeVariant(selectedDetail.status)}>
                        {selectedDetail.status}
                      </Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={onCloseDetail}
                        className="h-7 px-2 text-xs text-[#243447]"
                      >
                        Close
                      </Button>
                    </div>
                  </div>

                  {(selectedDetail.status === RecommendationStatus.STALE ||
                    selectedDetail.isCurrentlyStale) && (
                    <Alert variant="warning" data-testid="stale-recommendation-warning">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div>
                          <p className="font-semibold">Stale Recommendation Warning</p>
                          <p className="text-xs">
                            {selectedDetail.staleReason ??
                              "Menu items, meal closure status, count, or recipe version changed since generation. Generate a fresh recommendation before applying."}
                          </p>
                        </div>
                      </div>
                    </Alert>
                  )}

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-md border border-[#E8B89D] bg-white p-3 space-y-2 text-xs text-[#243447]">
                      <p>
                        <strong>AI Explanation:</strong> {selectedDetail.reasoning}
                      </p>
                      <p>
                        <strong>Current Dishes:</strong>{" "}
                        {selectedDetail.currentDishes.join(", ") || "None"}
                      </p>
                      <p>
                        <strong>Proposed Menu After Apply:</strong>{" "}
                        {selectedDetail.proposedDishes.join(", ")}
                      </p>
                      <p>
                        <strong>Alternative Dishes:</strong>{" "}
                        {selectedDetail.alternativeDishes.join(", ")}
                      </p>
                      {selectedDetail.missingDataNotes && (
                        <p className="text-light-warning">
                          <strong>Missing Data Notes:</strong> {selectedDetail.missingDataNotes}
                        </p>
                      )}
                    </div>

                    <div className="rounded-md border border-[#E8B89D] bg-white p-3 space-y-2 text-xs text-[#243447]">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline">
                          Recipe: {selectedDetail.recipeAvailability}
                          {selectedDetail.recipeVersion ? ` (v${selectedDetail.recipeVersion})` : ""}
                        </Badge>
                        <Badge variant="secondary">
                          Meal Count Used: {selectedDetail.mealCountUsed}
                        </Badge>
                        <Badge variant="outline">
                          {selectedDetail.provider} · {selectedDetail.model}
                        </Badge>
                      </div>
                      {selectedDetail.ingredientSummaryJson ? (
                        <div className="overflow-x-auto pt-1">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-[#E8B89D]/60 text-[11px] text-[#243447]/70">
                                <th className="py-1">Ingredient</th>
                                <th className="py-1">Per Serving</th>
                                <th className="py-1 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {selectedDetail.ingredientSummaryJson.ingredients.map((ing) => (
                                <tr
                                  key={ing.normalizedName}
                                  className="border-b border-[#E8B89D]/30 last:border-0"
                                >
                                  <td className="py-1 font-medium">{ing.name}</td>
                                  <td className="py-1 font-mono">
                                    {ing.quantityPerServing} {ing.perServingUnit}
                                  </td>
                                  <td className="py-1 text-right font-mono font-semibold">
                                    {ing.displayTotal}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="rounded bg-[#F3E8D5]/60 p-2 text-xs text-light-warning">
                          Deterministic ingredient quantities are unavailable until this recipe is
                          admin-approved.
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Queue List */}
      {recommendations.length === 0 ? (
        <p className="rounded-md border border-[#E8B89D]/70 bg-[#F3E8D5]/45 px-4 py-8 text-center text-sm text-[#243447]/80">
          No recommendations match this filter.
        </p>
      ) : (
        <div className="grid gap-3">
          {recommendations.map((rec) => {
            const busy = actionLoadingId === rec.id;
            const isStale = rec.status === RecommendationStatus.STALE || rec.isCurrentlyStale;
            return (
              <div
                key={rec.id}
                data-testid={`recommendation-card-${rec.id}`}
                className="rounded-lg border border-[#E8B89D] bg-[#F3E8D5]/25 p-4 space-y-3 transition-shadow hover:shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-headline text-base font-bold text-[#243447]">
                        {rec.suggestedDish}
                      </span>
                      <Badge variant={statusBadgeVariant(rec.status)}>{rec.status}</Badge>
                      {isStale && rec.status !== RecommendationStatus.STALE && (
                        <Badge variant="warning">Context Changed (Stale)</Badge>
                      )}
                      <Badge
                        variant={rec.recipeAvailability === "APPROVED" ? "success" : "warning"}
                      >
                        Recipe: {rec.recipeAvailability}
                        {rec.recipeVersion ? ` v${rec.recipeVersion}` : ""}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#243447]/80">
                      {rec.mealDate} · {rec.mealType} · Count: <strong>{rec.mealCountUsed}</strong>{" "}
                      · Current: {rec.currentDishes.join(", ") || "None"}
                    </p>
                    <p className="text-xs text-[#243447]">{rec.reasoning}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onInspect(rec.id)}
                      className="border-[#E8B89D] bg-white text-[#243447]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Details
                    </Button>

                    {rec.status === RecommendationStatus.PENDING && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || Boolean(isStale)}
                          onClick={() => onReview(rec.id, "APPROVE", reviewNotesById[rec.id])}
                          className="bg-[#243447] text-white hover:bg-[#1a2634]"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => onReview(rec.id, "REJECT", reviewNotesById[rec.id])}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </>
                    )}

                    {rec.status === RecommendationStatus.APPROVED && !isStale && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => setApplyConfirmTarget(rec)}
                        className="bg-[#A61E36] text-white hover:bg-[#8E182D]"
                      >
                        Apply to Menu
                      </Button>
                    )}
                  </div>
                </div>

                {rec.status === RecommendationStatus.PENDING && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E8B89D]/50 pt-2">
                    <Label
                      htmlFor={`review-note-${rec.id}`}
                      className="text-[11px] font-semibold text-[#243447]/80"
                    >
                      Review note (optional):
                    </Label>
                    <Input
                      id={`review-note-${rec.id}`}
                      value={reviewNotesById[rec.id] ?? ""}
                      onChange={(e) =>
                        setReviewNotesById((prev) => ({ ...prev, [rec.id]: e.target.value }))
                      }
                      placeholder="Add verification or rejection reason..."
                      className="h-8 max-w-md border-[#E8B89D] bg-white text-xs"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Explicit Menu Application Confirmation Dialog */}
      {applyConfirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apply-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-[#E8B89D] bg-white p-5 shadow-xl space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#A61E36]">
                Confirm Daily Menu Override
              </p>
              <h3 id="apply-confirm-title" className="font-headline text-lg font-bold text-[#243447]">
                Apply &ldquo;{applyConfirmTarget.suggestedDish}&rdquo; to {applyConfirmTarget.mealDate}{" "}
                ({applyConfirmTarget.mealType})?
              </h3>
            </div>
            <div className="rounded-md border border-[#E8B89D] bg-[#F3E8D5]/45 p-3 text-xs text-[#243447] space-y-1">
              <p>
                <strong>Before:</strong> {applyConfirmTarget.currentDishes.join(", ") || "None"}
              </p>
              <p>
                <strong>After:</strong> {applyConfirmTarget.proposedDishes.join(", ")}
              </p>
              <p className="pt-1 text-[11px] text-[#243447]/80">
                This writes a daily override only and preserves the finalized 14-day MenuCycle intact.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setApplyConfirmTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirmApply()}
                className="bg-[#A61E36] text-white hover:bg-[#8E182D]"
              >
                Confirm &amp; Apply Daily Override
              </Button>
            </div>
          </div>
        </div>
      )}
    </motion.section>
  );
}
