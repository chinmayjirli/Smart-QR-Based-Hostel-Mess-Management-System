"use client";

import React from "react";
import { AlertTriangle, Bot, CheckCircle2, Clock, RefreshCw, Sparkles, XCircle } from "lucide-react";
import { motion } from "motion/react";
import { MM_EASE } from "@/components/motion/student-motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatIstDateTime } from "@/lib/time/ist";
import type {
  AiRecommendationDto,
  ProviderStatusDto,
  RecommendationCountsDto,
} from "./types";

interface AiOverviewPanelProps {
  providerStatus: ProviderStatusDto | null;
  counts: RecommendationCountsDto;
  recentRecommendations: AiRecommendationDto[];
  providerError: string | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectRecommendation?: (rec: AiRecommendationDto) => void;
}

export function AiOverviewPanel({
  providerStatus,
  counts,
  recentRecommendations,
  providerError,
  loading,
  onRefresh,
  onSelectRecommendation,
}: AiOverviewPanelProps) {
  return (
    <motion.section
      aria-label="AI Overview"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MM_EASE }}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm sm:p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F3E8D5] px-2.5 py-0.5 text-xs font-semibold text-[#243447]">
              <Sparkles className="h-3.5 w-3.5 text-[#A61E36]" aria-hidden="true" />
              AI Overview
            </span>
            <span className="text-xs text-[#243447]/75">
              Server-side providers · Human approval required
            </span>
          </div>
          <h2 className="font-headline text-xl font-bold text-[#243447]">
            AI Recommendation &amp; Planning Hub
          </h2>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
          className="border-[#E8B89D] bg-[#F3E8D5]/55 text-[#243447] hover:bg-[#F3E8D5]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh Status
        </Button>
      </div>

      {providerError && (
        <Alert variant="destructive" data-testid="ai-provider-error">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Latest AI Provider Error</p>
              <p className="text-xs opacity-90">{providerError}</p>
            </div>
          </div>
        </Alert>
      )}

      {/* Provider Configuration Cards (Keys Never Exposed) */}
      <div className="grid gap-4 md:grid-cols-2">
        <div
          data-testid="gemini-status-card"
          className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
              <h3 className="font-headline text-sm font-bold text-[#243447]">
                Google Gemini (Primary)
              </h3>
            </div>
            {providerStatus ? (
              providerStatus.gemini.configured ? (
                <Badge variant="success">Configured</Badge>
              ) : (
                <Badge variant="warning">Not Configured</Badge>
              )
            ) : (
              <Badge variant="outline">Checking...</Badge>
            )}
          </div>
          <p className="mt-2 text-xs text-[#243447]/80">
            Model:{" "}
            <span className="font-mono font-semibold text-[#243447]">
              {providerStatus?.gemini.model ?? "—"}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-[#243447]/70">
            {providerStatus?.gemini.configured
              ? "Server key configured safely. No API credentials leave the server."
              : "Set GEMINI_API_KEY in server environment variables to enable generation."}
          </p>
        </div>

        <div
          data-testid="nvidia-status-card"
          className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-[#243447]" aria-hidden="true" />
              <h3 className="font-headline text-sm font-bold text-[#243447]">
                NVIDIA NIM (Optional Secondary)
              </h3>
            </div>
            {providerStatus ? (
              providerStatus.nvidia.configured ? (
                <Badge variant="success">Enabled &amp; Configured</Badge>
              ) : providerStatus.nvidia.enabled ? (
                <Badge variant="warning">Enabled · Missing Key/Model</Badge>
              ) : (
                <Badge variant="secondary">Disabled (Default)</Badge>
              )
            ) : (
              <Badge variant="outline">Checking...</Badge>
            )}
          </div>
          <p className="mt-2 text-xs text-[#243447]/80">
            Model:{" "}
            <span className="font-mono font-semibold text-[#243447]">
              {providerStatus?.nvidia.model ?? "Not active"}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-[#243447]/70">
            Optional fallback only when NVIDIA_ENABLED=true, NVIDIA_API_KEY, and NVIDIA_MODEL are set.
          </p>
        </div>
      </div>

      {/* Recommendation Status Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#243447]/75">
            Pending Review
          </p>
          <p
            data-testid="ai-count-pending"
            className="mt-1 font-headline text-2xl font-bold text-[#A61E36] tabular-nums"
          >
            {counts.pending}
          </p>
        </div>
        <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#243447]/75">
            Approved
          </p>
          <p
            data-testid="ai-count-approved"
            className="mt-1 font-headline text-2xl font-bold text-[#243447] tabular-nums"
          >
            {counts.approved}
          </p>
        </div>
        <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#243447]/75">
            Applied to Menu
          </p>
          <p
            data-testid="ai-count-applied"
            className="mt-1 font-headline text-2xl font-bold text-light-success tabular-nums"
          >
            {counts.applied}
          </p>
        </div>
        <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#243447]/75">
            Rejected
          </p>
          <p
            data-testid="ai-count-rejected"
            className="mt-1 font-headline text-2xl font-bold text-light-error tabular-nums"
          >
            {counts.rejected}
          </p>
        </div>
        <div className="col-span-2 rounded-lg border border-[#E8B89D] bg-[#F3E8D5]/65 p-3.5 shadow-sm sm:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#243447]/75">
            Stale
          </p>
          <p
            data-testid="ai-count-stale"
            className="mt-1 font-headline text-2xl font-bold text-light-warning tabular-nums"
          >
            {counts.stale}
          </p>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 pb-2">
          <h3 className="font-headline text-sm font-bold text-[#243447]">
            Recent Recommendation Activity
          </h3>
          <span className="text-xs text-[#243447]/70 tabular-nums">{counts.total} total logged</span>
        </div>
        {recentRecommendations.length === 0 ? (
          <p className="rounded-md border border-[#E8B89D]/60 bg-[#F3E8D5]/45 px-3 py-4 text-center text-xs text-[#243447]/80">
            No AI recommendations generated yet. Use Meal Recommendations below to create the first
            review item.
          </p>
        ) : (
          <div className="grid gap-2">
            {recentRecommendations.slice(0, 4).map((rec) => (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E8B89D]/70 bg-[#F3E8D5]/40 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {rec.status === "APPLIED" || rec.status === "APPROVED" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-light-success" aria-hidden="true" />
                  ) : rec.status === "REJECTED" ? (
                    <XCircle className="h-4 w-4 shrink-0 text-light-error" aria-hidden="true" />
                  ) : (
                    <Clock className="h-4 w-4 shrink-0 text-[#A61E36]" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[#243447] truncate">
                      {rec.suggestedDish}{" "}
                      <span className="font-normal text-[#243447]/75">
                        ({rec.mealDate} · {rec.mealType})
                      </span>
                    </p>
                    <p className="text-[11px] text-[#243447]/70 truncate">
                      {rec.provider} · {rec.model} · {formatIstDateTime(new Date(rec.createdAt))}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{rec.status}</Badge>
                  {onSelectRecommendation && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onSelectRecommendation(rec)}
                      className="h-7 border-[#E8B89D] text-[11px]"
                    >
                      Inspect
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.section>
  );
}
