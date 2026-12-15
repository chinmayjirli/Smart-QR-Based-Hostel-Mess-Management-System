"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { Pencil, Plus, Scale, Sparkles, Trash2 } from "lucide-react";
import { motion } from "motion/react";
import { MM_EASE } from "@/components/motion/student-motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toIstDateString } from "@/lib/time/ist";

type WasteUnit = "g" | "kg" | "ml" | "l" | "pcs" | "tsp" | "tbsp";

interface IngredientWastageRow {
  ingredientName: string;
  wastedQuantity: number;
  unit: WasteUnit;
}

interface MealWasteLogDto {
  id: string;
  mealDate: string;
  mealType: MealType;
  preparedServings: number;
  servedServings: number;
  servedExceedsPreparedException: string | null;
  leftoverFoodKg: number;
  comparablePreparedKg: number | null;
  ingredientWastageJson: IngredientWastageRow[] | null;
  notes: string | null;
  revisionCount: number;
  createdAt: string;
  updatedAt: string;
}

interface WasteAnalyticsDto {
  range: {
    startDate: string;
    endDate: string;
    totalDays: number;
    totalMealSlotsInRange: number;
    loggedMealSlots: number;
    unloggedMealSlots: number;
    zeroLeftoverSlots: number;
  };
  hasSufficientTrendData: boolean;
  statusMessage: string | null;
  totals: {
    totalPreparedServings: number;
    totalServedServings: number;
    totalLeftoverFoodKg: number;
    comparableWeightSampleCount: number;
    comparableLeftoverFoodKg: number;
    comparablePreparedFoodKg: number;
    weightWastePercentage: number | null;
    wastePercentageUnavailableReason: string | null;
  };
  byMealType: Array<{
    mealType: MealType;
    loggedCount: number;
    preparedServings: number;
    servedServings: number;
    leftoverFoodKg: number;
    comparableWeightSampleCount: number;
    weightWastePercentage: number | null;
  }>;
  trendSeries: Array<{
    id: string;
    mealDate: string;
    mealType: MealType;
    preparedServings: number;
    servedServings: number;
    leftoverFoodKg: number;
    comparablePreparedKg: number | null;
    weightWastePercentage: number | null;
  }>;
  ingredientBreakdown: Array<{
    ingredientName: string;
    totalQuantity: number;
    unit: WasteUnit;
    displayTotal: string;
    occurrences: number;
  }>;
  historicalComparison: {
    hasComparableBaseline: boolean;
    message: string;
    baselinePeriod: string | null;
    currentPeriod: string | null;
    baselineSampleSize: number;
    currentSampleSize: number;
    baselineWastePercentage: number | null;
    currentWastePercentage: number | null;
    changePercentagePoints: number | null;
  };
}

interface AiWasteExplanationDto {
  explanationAvailable: boolean;
  message?: string;
  label?: string;
  provider?: string;
  model?: string;
  explanation?: {
    summary: string;
    observations: string[];
    suggestions: string[];
    caveats: string;
  } | null;
}

export function FoodWastePanel() {
  const [analytics, setAnalytics] = useState<WasteAnalyticsDto | null>(null);
  const [logs, setLogs] = useState<MealWasteLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [preparedServings, setPreparedServings] = useState("100");
  const [servedServings, setServedServings] = useState("92");
  const [exceptionReason, setExceptionReason] = useState("");
  const [leftoverFoodKg, setLeftoverFoodKg] = useState("2.5");
  const [comparablePreparedKg, setComparablePreparedKg] = useState("");
  const [notes, setNotes] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [ingredientRows, setIngredientRows] = useState<IngredientWastageRow[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [aiExplainLoading, setAiExplainLoading] = useState(false);
  const [aiExplainResult, setAiExplainResult] = useState<AiWasteExplanationDto | null>(null);
  const [aiExplainError, setAiExplainError] = useState<string | null>(null);

  const loadWasteData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/waste", { cache: "no-store" });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
        setError(json.error?.message ?? "Failed to load food-waste records.");
        return;
      }
      const json = (await res.json()) as {
        analytics?: WasteAnalyticsDto;
        logs?: MealWasteLogDto[];
      };
      if (json.analytics) setAnalytics(json.analytics);
      setLogs(json.logs ?? []);
    } catch {
      setError("Network error while loading food-waste analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWasteData();
  }, [loadWasteData]);

  const resetForm = () => {
    setEditingId(null);
    setMealDate(toIstDateString());
    setMealType(MealType.LUNCH);
    setPreparedServings("100");
    setServedServings("92");
    setExceptionReason("");
    setLeftoverFoodKg("2.5");
    setComparablePreparedKg("");
    setNotes("");
    setCorrectionReason("");
    setIngredientRows([]);
  };

  const startEdit = (log: MealWasteLogDto) => {
    setEditingId(log.id);
    setMealDate(log.mealDate);
    setMealType(log.mealType);
    setPreparedServings(String(log.preparedServings));
    setServedServings(String(log.servedServings));
    setExceptionReason(log.servedExceedsPreparedException ?? "");
    setLeftoverFoodKg(String(log.leftoverFoodKg));
    setComparablePreparedKg(
      log.comparablePreparedKg !== null && log.comparablePreparedKg !== undefined
        ? String(log.comparablePreparedKg)
        : ""
    );
    setNotes(log.notes ?? "");
    setCorrectionReason("");
    setIngredientRows(
      Array.isArray(log.ingredientWastageJson) ? log.ingredientWastageJson : []
    );
    setError(null);
    setSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    const prepNum = Number(preparedServings);
    const servedNum = Number(servedServings);
    const leftoverNum = Number(leftoverFoodKg);
    const compNum = comparablePreparedKg.trim() === "" ? null : Number(comparablePreparedKg);

    const cleanedIngredients = ingredientRows
      .filter((r) => r.ingredientName.trim().length > 0)
      .map((r) => ({
        ingredientName: r.ingredientName.trim(),
        wastedQuantity: Number(r.wastedQuantity),
        unit: r.unit,
      }));

    try {
      const res = editingId
        ? await fetch(`/api/admin/waste/${encodeURIComponent(editingId)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              preparedServings: prepNum,
              servedServings: servedNum,
              servedExceedsPreparedException: exceptionReason.trim() || null,
              leftoverFoodKg: leftoverNum,
              comparablePreparedKg: compNum,
              ingredientWastage: cleanedIngredients,
              notes: notes.trim() || null,
              correctionReason: correctionReason.trim(),
            }),
          })
        : await fetch("/api/admin/waste", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mealDate,
              mealType,
              preparedServings: prepNum,
              servedServings: servedNum,
              servedExceedsPreparedException: exceptionReason.trim() || null,
              leftoverFoodKg: leftoverNum,
              comparablePreparedKg: compNum,
              ingredientWastage: cleanedIngredients.length > 0 ? cleanedIngredients : null,
              notes: notes.trim() || null,
            }),
          });

      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save food-waste record.");
        return;
      }

      setSuccess(
        editingId
          ? "Food-waste record updated with audit trail."
          : "Food-waste measurement saved."
      );
      resetForm();
      await loadWasteData();
    } catch {
      setError("Network error while saving food-waste log.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleExplainWaste = async () => {
    setAiExplainLoading(true);
    setAiExplainError(null);
    try {
      const res = await fetch("/api/admin/waste/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => ({}))) as AiWasteExplanationDto & {
        error?: { message: string };
      };
      if (!res.ok) {
        setAiExplainError(json.error?.message ?? "Could not generate AI waste explanation.");
        return;
      }
      setAiExplainResult(json);
    } catch {
      setAiExplainError("Network error while requesting AI explanation.");
    } finally {
      setAiExplainLoading(false);
    }
  };

  const servedExceedsPrepared = Number(servedServings) > Number(preparedServings);

  return (
    <motion.section
      aria-label="Food-Waste Recording and Analytics"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MM_EASE }}
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-5 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8B89D]/60 pb-3">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#243447] flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
            Food-Waste Recording &amp; Analytics
          </h2>
          <p className="text-xs text-[#243447]/75">
            Track physical prepared servings, served counts, leftover kg, and optional prepared
            weights. Missing measurements are never counted as zero waste.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={aiExplainLoading || loading}
          onClick={() => void handleExplainWaste()}
          className="border-[#243447] text-[#243447] hover:bg-[#243447] hover:text-white"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {aiExplainLoading ? "Analyzing..." : "Explain Verified Waste Trends (AI)"}
        </Button>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}
      {aiExplainError && <Alert variant="destructive">{aiExplainError}</Alert>}

      {/* Recording & Correction Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-[#E8B89D] bg-[#F3E8D5]/35 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline text-sm font-bold text-[#243447]">
            {editingId ? "Correct Existing Waste Record" : "Record Meal Leftover Measurement"}
          </h3>
          {editingId && (
            <Button type="button" size="sm" variant="outline" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <Label htmlFor="waste-date" className="text-xs font-semibold text-[#243447]">
              Meal Date
            </Label>
            <Input
              id="waste-date"
              type="date"
              value={mealDate}
              disabled={Boolean(editingId)}
              onChange={(e) => setMealDate(e.target.value)}
              className="mt-1 h-9 bg-white font-mono text-xs"
              required
            />
          </div>
          <div>
            <Label htmlFor="waste-meal-type" className="text-xs font-semibold text-[#243447]">
              Meal Type
            </Label>
            <select
              id="waste-meal-type"
              disabled={Boolean(editingId)}
              value={mealType}
              onChange={(e) => setMealType(e.target.value as MealType)}
              className="mt-1 flex h-9 w-full rounded-md border border-[#E8B89D] bg-white px-2 text-xs text-[#243447]"
            >
              <option value={MealType.BREAKFAST}>Breakfast</option>
              <option value={MealType.LUNCH}>Lunch</option>
              <option value={MealType.DINNER}>Dinner</option>
            </select>
          </div>
          <div>
            <Label htmlFor="waste-prepared" className="text-xs font-semibold text-[#243447]">
              Prepared Servings
            </Label>
            <Input
              id="waste-prepared"
              type="number"
              min={0}
              value={preparedServings}
              onChange={(e) => setPreparedServings(e.target.value)}
              className="mt-1 h-9 bg-white text-xs"
              required
            />
          </div>
          <div>
            <Label htmlFor="waste-served" className="text-xs font-semibold text-[#243447]">
              Served Servings
            </Label>
            <Input
              id="waste-served"
              type="number"
              min={0}
              value={servedServings}
              onChange={(e) => setServedServings(e.target.value)}
              className="mt-1 h-9 bg-white text-xs"
              required
            />
          </div>
          <div>
            <Label htmlFor="waste-leftover-kg" className="text-xs font-semibold text-[#243447]">
              Leftover Food (kg)
            </Label>
            <Input
              id="waste-leftover-kg"
              type="number"
              min={0}
              step="0.01"
              value={leftoverFoodKg}
              onChange={(e) => setLeftoverFoodKg(e.target.value)}
              className="mt-1 h-9 bg-white text-xs"
              required
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="waste-comparable-kg" className="text-xs font-semibold text-[#243447]">
              Comparable Prepared Food Weight (kg, optional)
            </Label>
            <Input
              id="waste-comparable-kg"
              type="number"
              min={0.01}
              step="0.01"
              placeholder="Leave blank if batch weight was not measured"
              value={comparablePreparedKg}
              onChange={(e) => setComparablePreparedKg(e.target.value)}
              className="mt-1 h-9 bg-white text-xs"
            />
          </div>
          <div>
            <Label htmlFor="waste-notes" className="text-xs font-semibold text-[#243447]">
              Kitchen Notes (optional)
            </Label>
            <Input
              id="waste-notes"
              placeholder="e.g. Rainy evening lowered dinner turnout"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 h-9 bg-white text-xs"
            />
          </div>
        </div>

        {servedExceedsPrepared && (
          <div>
            <Label htmlFor="waste-exception" className="text-xs font-semibold text-[#A61E36]">
              Documented Exception (Served exceeds Prepared) *
            </Label>
            <Input
              id="waste-exception"
              placeholder="Explain why served exceeds initial prepared servings (min 5 chars)"
              value={exceptionReason}
              onChange={(e) => setExceptionReason(e.target.value)}
              className="mt-1 h-9 border-[#A61E36] bg-white text-xs"
              required
            />
          </div>
        )}

        {editingId && (
          <div>
            <Label htmlFor="waste-correction-reason" className="text-xs font-semibold text-[#A61E36]">
              Audit Correction Reason *
            </Label>
            <Input
              id="waste-correction-reason"
              placeholder="Explain why this historical waste record is being corrected"
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              className="mt-1 h-9 border-[#A61E36] bg-white text-xs"
              required
            />
          </div>
        )}

        {/* Optional Ingredient Wastage Rows */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#243447]">
              Optional Ingredient Wastage Breakdown
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setIngredientRows((prev) => [
                  ...prev,
                  { ingredientName: "", wastedQuantity: 100, unit: "g" },
                ])
              }
              className="h-7 bg-white text-[11px]"
            >
              <Plus className="h-3 w-3" aria-hidden="true" /> Add Ingredient Waste
            </Button>
          </div>
          {ingredientRows.map((row, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-4 items-center">
              <Input
                placeholder="Ingredient (e.g. Rice)"
                value={row.ingredientName}
                onChange={(e) =>
                  setIngredientRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, ingredientName: e.target.value } : r))
                  )
                }
                className="h-8 bg-white text-xs"
              />
              <Input
                type="number"
                min={0.1}
                step="0.1"
                value={row.wastedQuantity}
                onChange={(e) =>
                  setIngredientRows((prev) =>
                    prev.map((r, i) =>
                      i === idx ? { ...r, wastedQuantity: Number(e.target.value) } : r
                    )
                  )
                }
                className="h-8 bg-white text-xs"
              />
              <select
                value={row.unit}
                onChange={(e) =>
                  setIngredientRows((prev) =>
                    prev.map((r, i) =>
                      i === idx ? { ...r, unit: e.target.value as WasteUnit } : r
                    )
                  )
                }
                className="h-8 rounded-md border border-[#E8B89D] bg-white px-2 text-xs"
              >
                {["g", "kg", "ml", "l", "pcs", "tsp", "tbsp"].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setIngredientRows((prev) => prev.filter((_, i) => i !== idx))}
                className="h-8 text-xs text-light-error"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={submitting}
            className="bg-[#A61E36] text-white hover:bg-[#8E182D]"
          >
            {submitting
              ? "Saving..."
              : editingId
                ? "Save Audited Correction"
                : "Save Waste Record"}
          </Button>
        </div>
      </form>

      {/* Deterministic Analytics View */}
      {analytics && (
        <div className="space-y-4">
          {!analytics.hasSufficientTrendData && (
            <Alert variant="warning" data-testid="waste-insufficient-data-banner">
              <p className="font-semibold">
                {analytics.statusMessage ?? "Insufficient data for food-waste analysis."}
              </p>
              <p className="text-xs opacity-90">
                Logged {analytics.range.loggedMealSlots} of{" "}
                {analytics.range.totalMealSlotsInRange} meal slots in{" "}
                {analytics.range.startDate} to {analytics.range.endDate}. Record at least 3 real
                meal measurements before trend or comparison analysis activates.
              </p>
            </Alert>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-[#243447]/75">
                Total Prepared Servings
              </p>
              <p
                data-testid="waste-total-prepared"
                className="mt-1 font-headline text-2xl font-bold text-[#243447] tabular-nums"
              >
                {analytics.totals.totalPreparedServings}
              </p>
            </div>
            <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-[#243447]/75">
                Total Served Servings
              </p>
              <p
                data-testid="waste-total-served"
                className="mt-1 font-headline text-2xl font-bold text-light-success tabular-nums"
              >
                {analytics.totals.totalServedServings}
              </p>
            </div>
            <div className="rounded-lg border border-[#E8B89D] bg-white p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-[#243447]/75">
                Recorded Leftover Weight
              </p>
              <p
                data-testid="waste-total-leftover-kg"
                className="mt-1 font-headline text-2xl font-bold text-[#A61E36] tabular-nums"
              >
                {analytics.totals.totalLeftoverFoodKg} kg
              </p>
            </div>
            <div className="rounded-lg border border-[#E8B89D] bg-[#F3E8D5]/55 p-3.5 shadow-sm">
              <p className="text-[11px] font-semibold uppercase text-[#243447]/75">
                Weight Waste % (Comparable)
              </p>
              <p
                data-testid="waste-weight-pct"
                className="mt-1 font-headline text-2xl font-bold text-[#243447] tabular-nums"
              >
                {analytics.totals.weightWastePercentage !== null
                  ? `${analytics.totals.weightWastePercentage}%`
                  : "Unavailable"}
              </p>
              <p className="mt-0.5 text-[10px] text-[#243447]/75">
                {analytics.totals.weightWastePercentage !== null
                  ? `From ${analytics.totals.comparableWeightSampleCount} weighed meals`
                  : analytics.totals.wastePercentageUnavailableReason}
              </p>
            </div>
          </div>

          {/* Missing vs Zero Leftover Distinction & Historical Comparison */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-md border border-[#E8B89D] bg-white p-3 text-xs text-[#243447] space-y-1">
              <p className="font-semibold">Measurement Coverage ({analytics.range.startDate} to {analytics.range.endDate})</p>
              <p>
                Logged Slots: <strong>{analytics.range.loggedMealSlots}</strong> · Zero-Waste
                Logged: <strong>{analytics.range.zeroLeftoverSlots}</strong> · Unlogged (Missing):{" "}
                <strong>{analytics.range.unloggedMealSlots}</strong>
              </p>
              <div className="grid grid-cols-3 gap-2 pt-2">
                {analytics.byMealType.map((m) => (
                  <div
                    key={m.mealType}
                    className="rounded border border-[#E8B89D]/70 bg-[#F3E8D5]/40 p-2"
                  >
                    <p className="font-semibold text-[11px]">{m.mealType}</p>
                    <p className="font-mono font-bold">{m.leftoverFoodKg} kg</p>
                    <p className="text-[10px] text-[#243447]/75">
                      {m.loggedCount} logs
                      {m.weightWastePercentage !== null ? ` · ${m.weightWastePercentage}%` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-md border border-[#E8B89D] bg-white p-3 text-xs text-[#243447] space-y-1.5">
              <p className="font-semibold">Historical Baseline Comparison</p>
              <p className="text-[#243447]/80">{analytics.historicalComparison.message}</p>
              {analytics.historicalComparison.hasComparableBaseline ? (
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono">
                  <div>
                    <p className="text-[10px] text-[#243447]/70">
                      Baseline (n={analytics.historicalComparison.baselineSampleSize})
                    </p>
                    <p className="font-bold">
                      {analytics.historicalComparison.baselineWastePercentage}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#243447]/70">
                      Current (n={analytics.historicalComparison.currentSampleSize})
                    </p>
                    <p className="font-bold">
                      {analytics.historicalComparison.currentWastePercentage}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#243447]/70">Delta</p>
                    <p className="font-bold">
                      {(analytics.historicalComparison.changePercentagePoints ?? 0) > 0 ? "+" : ""}
                      {analytics.historicalComparison.changePercentagePoints} pp
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* AI Explanation (Separated from Deterministic Metrics) */}
          {aiExplainResult && (
            <div
              data-testid="ai-waste-explanation"
              className="rounded-md border border-[#243447] bg-[#F3E8D5]/30 p-3 text-xs text-[#243447] space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="outline">
                  {aiExplainResult.label ?? "AI Explanation"}
                </Badge>
                {aiExplainResult.provider && (
                  <span className="font-mono text-[11px]">
                    {aiExplainResult.provider} · {aiExplainResult.model}
                  </span>
                )}
              </div>
              {aiExplainResult.explanation ? (
                <>
                  <p className="font-medium">{aiExplainResult.explanation.summary}</p>
                  <p className="text-[11px] text-[#243447]/80">
                    Caveat: {aiExplainResult.explanation.caveats}
                  </p>
                </>
              ) : (
                <p>{aiExplainResult.message}</p>
              )}
            </div>
          )}

          {/* Ingredient Wastage Breakdown */}
          {analytics.ingredientBreakdown.length > 0 && (
            <div className="rounded-md border border-[#E8B89D] bg-white p-3">
              <p className="mb-2 text-xs font-semibold text-[#243447]">
                Recorded Ingredient Wastage Breakdown
              </p>
              <div className="flex flex-wrap gap-2">
                {analytics.ingredientBreakdown.map((item) => (
                  <Badge key={`${item.ingredientName}-${item.unit}`} variant="secondary">
                    {item.ingredientName}: {item.displayTotal} ({item.occurrences} logs)
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Saved Records List with Audited Edit */}
      {logs.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#243447]">
            Recorded Food-Waste Logs ({logs.length})
          </h3>
          <div className="grid gap-2">
            {logs.slice(0, 10).map((log) => (
              <div
                key={log.id}
                data-testid={`waste-log-${log.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E8B89D]/80 bg-[#F3E8D5]/25 px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#243447]">
                    {log.mealDate} · {log.mealType}{" "}
                    <span className="font-normal text-[#243447]/80">
                      (Prep {log.preparedServings} / Served {log.servedServings} / Leftover{" "}
                      {log.leftoverFoodKg} kg
                      {log.comparablePreparedKg !== null
                        ? ` of ${log.comparablePreparedKg} kg`
                        : ""}
                      )
                    </span>
                  </p>
                  {log.notes && <p className="text-[11px] text-[#243447]/70">{log.notes}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">Rev #{log.revisionCount}</Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => startEdit(log)}
                    className="h-7 bg-white text-[11px]"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" /> Correct
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.section>
  );
}
