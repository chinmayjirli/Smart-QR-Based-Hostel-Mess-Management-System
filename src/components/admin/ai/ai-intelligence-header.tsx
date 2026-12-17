"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Calculator, RefreshCw, Scale, Sparkles } from "lucide-react";
import type { ProviderStatusDto } from "./types";

export type AiWorkspaceSection = "overview" | "ingredients" | "waste";

interface AiIntelligenceHeaderProps {
  providerStatus: ProviderStatusDto | null;
  providerError: string | null;
  refreshing: boolean;
  refreshError: string | null;
  lastUpdatedLabel: string | null;
  activeSection: AiWorkspaceSection;
  onSectionChange: (section: AiWorkspaceSection) => void;
  onRefresh: () => void;
  onOpenGenerate: () => void;
}

export function AiIntelligenceHeader({
  providerStatus,
  providerError,
  refreshing,
  refreshError,
  lastUpdatedLabel,
  activeSection,
  onSectionChange,
  onRefresh,
  onOpenGenerate,
}: AiIntelligenceHeaderProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const anyProviderConfigured = Boolean(
    providerStatus?.gemini.configured || providerStatus?.nvidia.configured
  );

  const statusLabel = !providerStatus
    ? "Checking AI"
    : anyProviderConfigured
      ? "AI Active"
      : "AI Not Configured";

  return (
    <section className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#E8B89D]/60 bg-[#F3E8D5] text-[#A61E36]">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-headline text-[22px] sm:text-[24px] lg:text-[26px] font-bold leading-tight text-[#243447]">
                AI Meal Intelligence
              </h1>

              {/* Compact AI Availability Indicator with Tooltip */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="ai-availability-pill"
                  aria-expanded={tooltipOpen}
                  onClick={() => setTooltipOpen((prev) => !prev)}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] sm:text-[12px] font-semibold transition ${
                    !providerStatus
                      ? "border-[#E8E2D9] bg-white text-[#526071]"
                      : anyProviderConfigured
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      !providerStatus
                        ? "bg-[#526071]"
                        : anyProviderConfigured
                          ? "bg-emerald-600"
                          : "bg-amber-600"
                    }`}
                  />
                  <span>{statusLabel}</span>
                </button>

                {tooltipOpen && (
                  <div
                    role="tooltip"
                    data-testid="ai-provider-tooltip"
                    className="absolute left-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[#E8E2D9] bg-white p-3.5 text-[12px] text-[#243447] shadow-lg space-y-2"
                  >
                    <p className="font-semibold text-[#243447]">Server AI Provider Status</p>
                    <div
                      data-testid="gemini-status-card"
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold">Google Gemini</div>
                        <div className="truncate font-mono text-[11px] text-[#526071]">
                          {providerStatus?.gemini.model ?? "—"}
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          providerStatus?.gemini.configured
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {providerStatus?.gemini.configured ? "Active" : "Not Configured"}
                      </span>
                    </div>
                    <div
                      data-testid="nvidia-status-card"
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E8E2D9] bg-[#FAF8F5] px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold">NVIDIA NIM (Fallback)</div>
                        <div className="truncate font-mono text-[11px] text-[#526071]">
                          {providerStatus?.nvidia.model ?? "Not active"}
                        </div>
                      </div>
                      <span className="rounded-full bg-[#F3E8D5] px-2 py-0.5 text-[10px] font-semibold text-[#243447]">
                        {!providerStatus?.nvidia.enabled
                          ? "Disabled"
                          : providerStatus.nvidia.configured
                            ? "Active"
                            : "Not Configured"}
                      </span>
                    </div>
                    {providerError && (
                      <p className="text-[11px] text-[#A61E36]">{providerError}</p>
                    )}
                    <Link
                      href="/admin/settings"
                      className="inline-block font-semibold text-[#A61E36] hover:underline"
                    >
                      Open Admin Settings
                    </Link>
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label="Refresh dashboard"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-[#E8E2D9] bg-white text-[#526071] transition hover:bg-[#FAF8F5] hover:text-[#243447] disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>

              <span
                data-testid="ai-last-updated"
                className="text-[12px] text-[#526071] tabular-nums"
              >
                {refreshing
                  ? "Refreshing..."
                  : refreshError
                    ? "Refresh failed"
                    : lastUpdatedLabel
                      ? `Updated ${lastUpdatedLabel}`
                      : "Loading..."}
              </span>
            </div>

            <p className="mt-1 text-[12px] sm:text-[13px] lg:text-[14px] text-[#526071]">
              Understand meal patterns, review AI recommendations, and monitor food waste.
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-[#526071]">
              100% Vegetarian Mess · Human approval required before menu changes
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="btn-open-generate"
          onClick={onOpenGenerate}
          className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#A61E36] px-5 py-2.5 text-[13px] sm:text-[14px] font-semibold text-white shadow-sm transition hover:bg-[#8E182D] active:scale-[0.99] lg:w-auto"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          <span>Generate Recommendation</span>
        </button>
      </div>

      {refreshError && (
        <div
          role="alert"
          className="rounded-xl border border-[#A61E36]/30 bg-red-50 px-3.5 py-2.5 text-[12px] text-[#A61E36]"
        >
          {refreshError}
        </div>
      )}

      {/* Workspace Mode Switcher preserving Overview, Deterministic Ingredient Planning & Waste CRUD */}
      <div
        role="tablist"
        aria-label="AI Workspace Views"
        className="flex flex-wrap items-center gap-2 border-b border-[#E8E2D9] pb-2.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "overview"}
          onClick={() => onSectionChange("overview")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold transition ${
            activeSection === "overview"
              ? "bg-[#243447] text-white shadow-sm"
              : "border border-[#E8E2D9] bg-white text-[#526071] hover:text-[#243447]"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>AI Intelligence Overview</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "ingredients"}
          onClick={() => onSectionChange("ingredients")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold transition ${
            activeSection === "ingredients"
              ? "bg-[#243447] text-white shadow-sm"
              : "border border-[#E8E2D9] bg-white text-[#526071] hover:text-[#243447]"
          }`}
        >
          <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Ingredient Planning</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "waste"}
          onClick={() => onSectionChange("waste")}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold transition ${
            activeSection === "waste"
              ? "bg-[#243447] text-white shadow-sm"
              : "border border-[#E8E2D9] bg-white text-[#526071] hover:text-[#243447]"
          }`}
        >
          <Scale className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Record Food Waste</span>
        </button>
      </div>
    </section>
  );
}
