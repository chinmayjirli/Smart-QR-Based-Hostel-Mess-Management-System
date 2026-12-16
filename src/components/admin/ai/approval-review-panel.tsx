"use client";

import React, { useState } from "react";
import { RecommendationStatus } from "@prisma/client";
import { AlertTriangle, Check, ClipboardCheck, Eye, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
    testId?: string;
  }> = [
    { key: "ALL", label: "All", count: counts.total },
    {
      key: RecommendationStatus.PENDING,
      label: "Pending",
      count: counts.pending,
      testId: "ai-count-pending",
    },
    {
      key: RecommendationStatus.APPROVED,
      label: "Approved",
      count: counts.approved,
      testId: "ai-count-approved",
    },
    {
      key: RecommendationStatus.APPLIED,
      label: "Applied",
      count: counts.applied,
      testId: "ai-count-applied",
    },
    {
      key: RecommendationStatus.REJECTED,
      label: "Rejected",
      count: counts.rejected,
      testId: "ai-count-rejected",
    },
    {
      key: RecommendationStatus.STALE,
      label: "Stale",
      count: counts.stale,
      testId: "ai-count-stale",
    },
  ];

  const handleConfirmApply = async () => {
    if (!applyConfirmTarget) return;
    const id = applyConfirmTarget.id;
    setApplyConfirmTarget(null);
    await onApply(id);
  };

  return (
    <section
      aria-label="Approval Review"
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8B89D]/60 pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
          <h2 className="font-headline text-base font-bold text-[#243447]">
            Recommendation Approvals
          </h2>
        </div>

        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filter recommendations by status"
        >
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => onFilterChange(btn.key)}
              className={
                statusFilter === btn.key
                  ? "rounded-md bg-[#A61E36] px-2.5 py-1 text-xs font-semibold text-white transition"
                  : "rounded-md border border-[#E8B89D] bg-[#F3E8D5]/45 px-2.5 py-1 text-xs font-medium text-[#243447] transition hover:bg-[#F3E8D5]"
              }
            >
              {btn.label} (
              <span data-testid={btn.testId} className="tabular-nums">
                {btn.count}
              </span>
              )
            </button>
          ))}
        </div>
      </div>

      {actionError && <Alert variant="destructive">{actionError}</Alert>}
      {actionSuccess && <Alert variant="success">{actionSuccess}</Alert>}

      {/* Detail Inspection Panel */}
      {(selectedDetail || detailLoading) && (
        <div
          data-testid="recommendation-detail-panel"
          className="rounded-md border border-[#243447]/35 bg-[#F3E8D5]/30 p-4 space-y-3"
        >
          {detailLoading && !selectedDetail ? (
            <p className="text-xs text-[#243447]">Loading recommendation details...</p>
          ) : (
            selectedDetail && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A61E36]">
                      Recommendation Detail · {selectedDetail.mealDate} · {selectedDetail.mealType}
                    </p>
                    <h3 className="font-headline text-base font-bold text-[#243447]">
                      {selectedDetail.suggestedDish}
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
                        <p className="font-semibold">Stale Recommendation</p>
                        <p className="text-xs">
                          {selectedDetail.staleReason ??
                            "Menu items, closure status, meal count, or recipe changed since generation. Generate a fresh recommendation before applying."}
                        </p>
                      </div>
                    </div>
                  </Alert>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-md border border-[#E8B89D]/80 bg-white p-3 space-y-1.5 text-xs text-[#243447]">
                    <p>
                      <strong>Explanation:</strong> {selectedDetail.reasoning}
                    </p>
                    <p>
                      <strong>Current Menu:</strong>{" "}
                      {selectedDetail.currentDishes.join(", ") || "None"}
                    </p>
                    <p>
                      <strong>After Apply:</strong> {selectedDetail.proposedDishes.join(", ")}
                    </p>
                    <p>
                      <strong>Alternatives:</strong>{" "}
                      {selectedDetail.alternativeDishes.join(", ")}
                    </p>
                    {selectedDetail.missingDataNotes && (
                      <p className="text-light-warning">
                        <strong>Note:</strong> {selectedDetail.missingDataNotes}
                      </p>
                    )}
                  </div>

                  <div className="rounded-md border border-[#E8B89D]/80 bg-white p-3 space-y-2 text-xs text-[#243447]">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        Recipe: {selectedDetail.recipeAvailability}
                        {selectedDetail.recipeVersion ? ` (v${selectedDetail.recipeVersion})` : ""}
                      </Badge>
                      <Badge variant="secondary">Count: {selectedDetail.mealCountUsed}</Badge>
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
                      <p className="rounded bg-[#F3E8D5]/55 p-2 text-xs text-light-warning">
                        Ingredient quantities will be calculated once the recipe is approved.
                      </p>
                    )}
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* Clean Approvals Table */}
      {recommendations.length === 0 ? (
        <p className="rounded-md border border-[#E8B89D]/60 bg-[#F3E8D5]/30 px-4 py-6 text-center text-xs text-[#243447]/80">
          No recommendations match this filter.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E8B89D]/80">
          <table className="w-full min-w-[680px] text-left text-xs text-[#243447]">
            <thead className="border-b border-[#E8B89D]/80 bg-[#F3E8D5]/55 text-[11px] font-semibold uppercase tracking-wide text-[#243447]/80">
              <tr>
                <th className="px-3 py-2.5">Recommended Dish</th>
                <th className="px-3 py-2.5">Meal Date &amp; Type</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8B89D]/50 bg-white">
              {recommendations.map((rec) => {
                const busy = actionLoadingId === rec.id;
                const isStale = rec.status === RecommendationStatus.STALE || rec.isCurrentlyStale;
                return (
                  <tr
                    key={rec.id}
                    data-testid={`recommendation-card-${rec.id}`}
                    className="hover:bg-[#F3E8D5]/20"
                  >
                    <td className="px-3 py-3 align-top">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[#243447]">{rec.suggestedDish}</p>
                        {rec.targetDishToReplace && (
                          <p className="text-[11px] text-[#243447]/70">
                            Replaces: {rec.targetDishToReplace}
                          </p>
                        )}
                        <p className="line-clamp-2 max-w-md text-[11px] text-[#243447]/75">
                          {rec.reasoning}
                        </p>
                        {rec.status === RecommendationStatus.PENDING && (
                          <Input
                            aria-label={`Review note for ${rec.suggestedDish}`}
                            value={reviewNotesById[rec.id] ?? ""}
                            onChange={(e) =>
                              setReviewNotesById((prev) => ({
                                ...prev,
                                [rec.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional review note..."
                            className="mt-1.5 h-7 max-w-xs border-[#E8B89D] bg-white text-[11px]"
                          />
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-3 align-top whitespace-nowrap">
                      <p className="font-mono font-medium text-[#243447]">{rec.mealDate}</p>
                      <p className="text-[11px] text-[#243447]/75">
                        {rec.mealType} · Count {rec.mealCountUsed}
                      </p>
                    </td>

                    <td className="px-3 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={statusBadgeVariant(rec.status)}>{rec.status}</Badge>
                        {isStale && rec.status !== RecommendationStatus.STALE && (
                          <Badge variant="warning">Stale</Badge>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-3 align-top text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onInspect(rec.id)}
                          className="h-8 border-[#E8B89D] bg-white px-2.5 text-xs text-[#243447]"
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
                              className="h-8 bg-[#243447] px-2.5 text-xs text-white hover:bg-[#1a2634]"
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
                              className="h-8 px-2.5 text-xs"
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
                            className="h-8 bg-[#A61E36] px-2.5 text-xs text-white hover:bg-[#8E182D]"
                          >
                            Apply to Menu
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                Updates this date&apos;s daily override while preserving the 14-day cycle.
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
    </section>
  );
}
