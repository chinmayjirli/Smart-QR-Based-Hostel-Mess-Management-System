"use client";

import React from "react";
import { AlertCircle, Bot, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ProviderStatusDto } from "./types";

interface AiOverviewPanelProps {
  providerStatus: ProviderStatusDto | null;
  providerError: string | null;
  loading: boolean;
  onRefresh: () => void;
}

export function AiOverviewPanel({
  providerStatus,
  providerError,
  loading,
  onRefresh,
}: AiOverviewPanelProps) {
  const renderGeminiStatus = () => {
    if (!providerStatus) return <Badge variant="outline">Checking...</Badge>;
    return providerStatus.gemini.configured ? (
      <Badge variant="success">Active</Badge>
    ) : (
      <Badge variant="warning">Not Configured</Badge>
    );
  };

  const renderNvidiaStatus = () => {
    if (!providerStatus) return <Badge variant="outline">Checking...</Badge>;
    if (!providerStatus.nvidia.enabled) {
      return <Badge variant="secondary">Disabled</Badge>;
    }
    return providerStatus.nvidia.configured ? (
      <Badge variant="success">Active</Badge>
    ) : (
      <Badge variant="warning">Not Configured</Badge>
    );
  };

  return (
    <section aria-label="AI Overview" className="space-y-3">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E8B89D] bg-white px-4 py-3.5 shadow-sm sm:px-5">
        <div>
          <h1 className="font-headline text-xl font-bold text-[#243447]">AI Meal Planning</h1>
          <p className="text-xs text-[#243447]/75">
            Manage meal recommendations and ingredient planning.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
          className="h-8 border-[#E8B89D] bg-white px-3 text-xs font-medium text-[#243447] hover:bg-[#F3E8D5]/60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh Status
        </Button>
      </div>

      {/* Compact Horizontal AI Provider Status */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div
          data-testid="gemini-status-card"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#E8B89D]/80 bg-white px-4 py-2.5 shadow-sm"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Bot className="h-4 w-4 shrink-0 text-[#A61E36]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#243447]">Google Gemini</p>
              <p className="truncate font-mono text-[11px] text-[#243447]/75">
                {providerStatus?.gemini.model ?? "—"}
              </p>
            </div>
          </div>
          {renderGeminiStatus()}
        </div>

        <div
          data-testid="nvidia-status-card"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#E8B89D]/80 bg-white px-4 py-2.5 shadow-sm"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Bot className="h-4 w-4 shrink-0 text-[#243447]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#243447]">NVIDIA NIM</p>
              <p className="truncate font-mono text-[11px] text-[#243447]/75">
                {providerStatus?.nvidia.model ?? "Not active"}
              </p>
            </div>
          </div>
          {renderNvidiaStatus()}
        </div>
      </div>

      {/* Single Clear Error Alert */}
      {providerError && (
        <Alert variant="destructive" data-testid="ai-provider-error">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="text-xs leading-relaxed">{providerError}</p>
          </div>
        </Alert>
      )}
    </section>
  );
}
