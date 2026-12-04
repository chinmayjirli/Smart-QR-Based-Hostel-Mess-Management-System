"use client";

import React, { useState } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Unit = "g" | "kg" | "ml" | "l" | "pcs" | "tsp" | "tbsp";

interface IngredientRow {
  name: string;
  quantityPerServing: number;
  unit: Unit;
  totalQuantity?: number;
  displayTotal?: string;
}

interface AiHelperResponse {
  dishName: string;
  source: string;
  disclaimer: string;
  fallbackRequired: boolean;
  message?: string;
  ingredients: IngredientRow[];
}

export default function AdminAiHelperPage() {
  const [dishName, setDishName] = useState("Masala Dosa");
  const [studentCount, setStudentCount] = useState(120);
  const [result, setResult] = useState<AiHelperResponse | null>(null);
  const [editableRows, setEditableRows] = useState<IngredientRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ai-ingredients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishName, studentCount }),
      });
      const json = (await res.json()) as AiHelperResponse & { error?: { message: string } };
      if (!res.ok) return setError(json.error?.message ?? "Request failed.");
      setResult(json);
      if (json.ingredients.length > 0) {
        setEditableRows(json.ingredients);
      } else {
        setEditableRows([{ name: "", quantityPerServing: 50, unit: "g" }]);
      }
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveEdits = async () => {
    setError(null);
    setMessage(null);
    const cleaned = editableRows.filter(
      (r) => r.name.trim().length > 0 && r.quantityPerServing > 0
    );
    if (cleaned.length === 0) return setError("Add at least one valid ingredient.");

    const res = await fetch("/api/admin/ai-ingredients", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dishName,
        studentCount,
        ingredients: cleaned.map((r) => ({
          name: r.name,
          quantityPerServing: Number(r.quantityPerServing),
          unit: r.unit,
        })),
      }),
    });
    const json = (await res.json()) as AiHelperResponse & { error?: { message: string } };
    if (!res.ok) return setError(json.error?.message ?? "Failed to save edits.");
    setResult(json);
    setEditableRows(json.ingredients);
    setMessage("Saved edited per-serving recipe to cache for future reuse.");
  };

  return (
    <AdminShell>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>AI Ingredient Helper (Veg Procurement Estimator)</CardTitle>
            <CardDescription>
              Gemini estimates per-serving quantities only; server code deterministically scales by
              student count. Cached by normalised dish name.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            {message && <Alert variant="success">{message}</Alert>}

            <form onSubmit={handleGenerate} className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Veg Dish Name</Label>
                <Input value={dishName} onChange={(e) => setDishName(e.target.value)} required />
              </div>
              <div>
                <Label>Target Student Count</Label>
                <Input
                  type="number"
                  min={1}
                  max={5000}
                  value={studentCount}
                  onChange={(e) => setStudentCount(Number(e.target.value))}
                  required
                />
              </div>
              <div className="flex items-end">
                <Button type="submit" disabled={loading}>
                  {loading ? "Calculating..." : "Get Scaled Ingredients"}
                </Button>
              </div>
            </form>

            {result && (
              <div className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <strong className="text-sm">{result.dishName}</strong>
                    <Badge variant="outline">{result.source}</Badge>
                  </div>
                  <Badge variant="warning">{result.disclaimer}</Badge>
                </div>

                {result.fallbackRequired && result.message && (
                  <Alert variant="warning">{result.message}</Alert>
                )}

                <div className="space-y-2">
                  {editableRows.map((row, idx) => (
                    <div key={idx} className="grid gap-2 sm:grid-cols-4 items-center">
                      <Input
                        placeholder="Ingredient"
                        value={row.name}
                        onChange={(e) =>
                          setEditableRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                          )
                        }
                      />
                      <Input
                        type="number"
                        step="0.1"
                        placeholder="Qty / serving"
                        value={row.quantityPerServing}
                        onChange={(e) =>
                          setEditableRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantityPerServing: Number(e.target.value) } : r
                            )
                          )
                        }
                      />
                      <select
                        className="h-10 rounded-md border border-input bg-background px-2 text-sm"
                        value={row.unit}
                        onChange={(e) =>
                          setEditableRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, unit: e.target.value as Unit } : r
                            )
                          )
                        }
                      >
                        {["g", "kg", "ml", "l", "pcs", "tsp", "tbsp"].map((u) => (
                          <option key={u} value={u}>
                            {u} / serving
                          </option>
                        ))}
                      </select>
                      <div className="text-xs font-medium text-emerald-700">
                        Total ({studentCount}): {row.displayTotal ?? "Save to scale"}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setEditableRows((prev) => [
                        ...prev,
                        { name: "", quantityPerServing: 20, unit: "g" },
                      ])
                    }
                  >
                    + Add Row
                  </Button>
                  <Button type="button" size="sm" onClick={handleSaveEdits}>
                    Save &amp; Cache Edited Quantities
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AdminShell>
  );
}
