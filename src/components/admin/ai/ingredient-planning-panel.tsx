"use client";

import React, { useState } from "react";
import { Calculator, CheckCircle2, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import { motion } from "motion/react";
import { MM_EASE } from "@/components/motion/student-motion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AuthoritativeCalculationResponseDto } from "./types";

interface IngredientPlanningPanelProps {
  calculation: AuthoritativeCalculationResponseDto | null;
  loading: boolean;
  error: string | null;
  onApproveRecipe: (recipeId: string) => Promise<void>;
  approvingRecipeId: string | null;
}

type LegacyUnit = "g" | "kg" | "ml" | "l" | "pcs" | "tsp" | "tbsp";
interface LegacyIngredientRow {
  name: string;
  quantityPerServing: number;
  unit: LegacyUnit;
  displayTotal?: string;
}

export function IngredientPlanningPanel({
  calculation,
  loading,
  error,
  onApproveRecipe,
  approvingRecipeId,
}: IngredientPlanningPanelProps) {
  const [showLegacyEstimator, setShowLegacyEstimator] = useState(false);
  const [legacyDish, setLegacyDish] = useState("Masala Dosa");
  const [legacyCount, setLegacyCount] = useState(120);
  const [legacyRows, setLegacyRows] = useState<LegacyIngredientRow[]>([]);
  const [legacyStatus, setLegacyStatus] = useState<string | null>(null);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);
  const [legacyLoading, setLegacyLoading] = useState(false);

  const handleLegacyEstimate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLegacyErr(null);
    setLegacyStatus(null);
    setLegacyLoading(true);
    try {
      const res = await fetch("/api/admin/ai-ingredients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishName: legacyDish, studentCount: legacyCount }),
      });
      const json = (await res.json()) as {
        source?: string;
        fallbackRequired?: boolean;
        message?: string;
        ingredients?: LegacyIngredientRow[];
        error?: { message: string };
      };
      if (!res.ok) {
        setLegacyErr(json.error?.message ?? "Failed to estimate single dish.");
        return;
      }
      setLegacyRows(json.ingredients ?? []);
      setLegacyStatus(
        json.fallbackRequired && json.message
          ? json.message
          : `Loaded ${json.ingredients?.length ?? 0} ingredients (${json.source ?? "CACHED"}).`
      );
    } catch {
      setLegacyErr("Network error while calling AI ingredient estimator.");
    } finally {
      setLegacyLoading(false);
    }
  };

  return (
    <motion.section
      aria-label="Ingredient Planning"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: MM_EASE }}
      className="rounded-lg border border-[#E8B89D] bg-white p-4 shadow-sm space-y-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8B89D]/60 pb-3">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#243447] flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#A61E36]" aria-hidden="true" />
            Deterministic Ingredient Planning
          </h2>
          <p className="text-xs text-[#243447]/75">
            Quantities are calculated exclusively by the backend deterministic engine using approved
            recipes and authoritative counts (zero frontend arithmetic, zero cooking buffer).
          </p>
        </div>
        {calculation && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            <Badge variant="secondary">
              {calculation.mealDate} · {calculation.mealType}
            </Badge>
            <Badge variant={calculation.isMealClosed ? "destructive" : "default"}>
              Meal Count: {calculation.mealCountUsed}
            </Badge>
          </div>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}

      {loading && !calculation ? (
        <p className="py-6 text-center text-xs text-[#243447]/75">
          Loading authoritative ingredient calculations...
        </p>
      ) : calculation ? (
        <div className="space-y-4">
          {calculation.isMealClosed && (
            <Alert variant="warning">
              Meal is closed ({calculation.closedReason ?? "Closed by admin"}). Preparation demand is
              0 across all approved recipes.
            </Alert>
          )}

          {/* Approved Calculations */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#243447]">
              Approved Recipe Procurement Totals ({calculation.calculations.length} Approved Dishes)
            </h3>

            {calculation.calculations.length === 0 ? (
              <p className="rounded-md border border-[#E8B89D]/70 bg-[#F3E8D5]/45 px-3 py-4 text-xs text-[#243447]/80">
                No APPROVED recipes are attached to this meal&apos;s dishes yet. Approve sample recipes
                below to compute validated ingredient quantities.
              </p>
            ) : (
              <>
                {calculation.aggregatedIngredients.length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-[#E8B89D] bg-[#F3E8D5]/30 p-3">
                    <p className="mb-2 text-xs font-semibold text-[#243447]">
                      Combined Kitchen Totals (Approved Dishes Only)
                    </p>
                    <table className="w-full text-left text-xs text-[#243447]">
                      <thead>
                        <tr className="border-b border-[#E8B89D] text-[11px] text-[#243447]/75">
                          <th className="py-1.5 pr-3">Ingredient</th>
                          <th className="py-1.5 pr-3">Total Quantity</th>
                          <th className="py-1.5 pr-3">Unit</th>
                          <th className="py-1.5">Used In</th>
                        </tr>
                      </thead>
                      <tbody>
                        {calculation.aggregatedIngredients.map((agg) => (
                          <tr
                            key={`${agg.normalizedName}-${agg.unit}`}
                            className="border-b border-[#E8B89D]/40 last:border-0"
                          >
                            <td className="py-1.5 pr-3 font-medium">{agg.name}</td>
                            <td className="py-1.5 pr-3 font-mono font-bold">
                              {agg.totalQuantity}
                            </td>
                            <td className="py-1.5 pr-3 font-mono">{agg.unit}</td>
                            <td className="py-1.5 text-[11px] text-[#243447]/80">
                              {agg.sourceDishes.join(", ")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  {calculation.calculations.map((calc) => (
                    <div
                      key={calc.recipeId}
                      data-testid={`calc-recipe-${calc.normalizedDishName}`}
                      className="rounded-md border border-[#E8B89D] bg-white p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-semibold text-sm text-[#243447]">
                          {calc.recipeName}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="success">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />v
                            {calc.recipeVersion}
                          </Badge>
                          <Badge variant="outline">Count: {calc.mealCountUsed}</Badge>
                        </div>
                      </div>
                      <ul className="space-y-1 text-xs text-[#243447]">
                        {calc.ingredients.map((ing) => (
                          <li
                            key={ing.normalizedName}
                            className="flex items-center justify-between border-b border-[#E8B89D]/30 py-0.5 last:border-0"
                          >
                            <span>{ing.name}</span>
                            <span className="font-mono font-semibold">{ing.displayTotal}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Explicitly Separated Unavailable / Unapproved / Missing Recipes */}
          {(calculation.unapprovedRecipes.length > 0 || calculation.missingRecipes.length > 0) && (
            <div
              data-testid="unavailable-recipes-section"
              className="rounded-md border border-light-warning/40 bg-light-warning-container/35 p-3 space-y-2"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-light-on-warning-container">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                Unavailable Ingredient Calculations (Unapproved or Missing Recipes)
              </div>
              <p className="text-[11px] text-[#243447]/80">
                Sample unverified, draft, or missing recipes are excluded from validated procurement
                totals until reviewed and approved by an administrator.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                {calculation.unapprovedRecipes.map((rec) => (
                  <div
                    key={rec.recipeId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E8B89D] bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#243447]">{rec.recipeName}</p>
                      <p className="text-[11px] text-light-warning">
                        Status: {rec.status} (v{rec.version})
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={approvingRecipeId === rec.recipeId}
                      onClick={() => void onApproveRecipe(rec.recipeId)}
                      className="h-7 bg-[#243447] text-[11px] text-white hover:bg-[#1a2634]"
                    >
                      {approvingRecipeId === rec.recipeId ? "Approving..." : "Approve Recipe"}
                    </Button>
                  </div>
                ))}

                {calculation.missingRecipes.map((missing) => (
                  <div
                    key={missing.normalizedDishName}
                    className="flex items-center justify-between rounded border border-light-error/30 bg-white px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[#243447]">{missing.displayName}</span>
                    <Badge variant="destructive">Missing Recipe</Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Preserved Legacy Quick Estimator (/api/admin/ai-ingredients) */}
      <div className="border-t border-[#E8B89D]/60 pt-3">
        <button
          type="button"
          onClick={() => setShowLegacyEstimator((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#243447] hover:text-[#A61E36]"
        >
          {showLegacyEstimator ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Quick Single-Dish Estimator (RecipeCache Helper)
        </button>

        {showLegacyEstimator && (
          <div className="mt-3 rounded-md border border-[#E8B89D] bg-[#F3E8D5]/30 p-3 space-y-3">
            {legacyErr && <Alert variant="destructive">{legacyErr}</Alert>}
            {legacyStatus && <Alert variant="success">{legacyStatus}</Alert>}
            <form onSubmit={handleLegacyEstimate} className="grid gap-2 sm:grid-cols-3 items-end">
              <div>
                <Label className="text-xs text-[#243447]">Veg Dish Name</Label>
                <Input
                  value={legacyDish}
                  onChange={(e) => setLegacyDish(e.target.value)}
                  className="mt-1 h-9 bg-white text-xs"
                  required
                />
              </div>
              <div>
                <Label className="text-xs text-[#243447]">Reference Count</Label>
                <Input
                  type="number"
                  min={1}
                  max={5000}
                  value={legacyCount}
                  onChange={(e) => setLegacyCount(Number(e.target.value))}
                  className="mt-1 h-9 bg-white text-xs"
                  required
                />
              </div>
              <Button type="submit" size="sm" disabled={legacyLoading}>
                {legacyLoading ? "Estimating..." : "Estimate Dish"}
              </Button>
            </form>
            {legacyRows.length > 0 && (
              <div className="grid gap-1 text-xs text-[#243447]">
                {legacyRows.map((row) => (
                  <div key={row.name} className="flex justify-between border-b border-[#E8B89D]/30 py-1">
                    <span>{row.name}</span>
                    <span className="font-mono font-semibold">{row.displayTotal}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </motion.section>
  );
}
