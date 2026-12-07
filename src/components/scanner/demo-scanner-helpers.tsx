"use client";

import React, { useState } from "react";
import { MealType } from "@prisma/client";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { decodeQrFromImageFile } from "@/lib/scanner/decode-image";

export type DemoMealOverrideOption = "REAL_TIME" | MealType;

export interface DemoScannerHelpersProps {
  enabled: boolean;
  demoMealOverride: DemoMealOverrideOption;
  onDemoMealOverrideChange: (value: DemoMealOverrideOption) => void;
  onTokenDecodedFromImage: (token: string) => Promise<void>;
  onAfterReset: () => Promise<void>;
}

export function DemoScannerHelpers({
  enabled,
  demoMealOverride,
  onDemoMealOverrideChange,
  onTokenDecodedFromImage,
  onAfterReset,
}: DemoScannerHelpersProps) {
  const [resetMealType, setResetMealType] = useState<MealType>(MealType.LUNCH);
  const [resetBusy, setResetBusy] = useState(false);
  const [helperMsg, setHelperMsg] = useState<string | null>(null);
  const [helperErr, setHelperErr] = useState<string | null>(null);

  if (process.env.NODE_ENV === "production" || !enabled) {
    return null;
  }

  const handleResetScans = async () => {
    setResetBusy(true);
    setHelperMsg(null);
    setHelperErr(null);
    try {
      const res = await fetch("/api/admin/scanner/demo-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealType: resetMealType }),
      });
      const json = (await res.json()) as {
        resetPassesCount?: number;
        mealDate?: string;
        mealType?: MealType;
        error?: { message?: string };
      };
      if (!res.ok) {
        setHelperErr(json.error?.message ?? "Failed to reset today's demo scans.");
        return;
      }
      await onAfterReset();
      setHelperMsg(
        `Reset ${json.resetPassesCount ?? 0} ${json.mealType ?? resetMealType} pass(es) for ${json.mealDate ?? "today"} back to ISSUED.`
      );
    } catch {
      setHelperErr("Network error while resetting demo scans.");
    } finally {
      setResetBusy(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setHelperMsg(null);
    setHelperErr(null);
    try {
      const rawToken = await decodeQrFromImageFile(file);
      await onTokenDecodedFromImage(rawToken);
      setHelperMsg("Decoded QR from uploaded image and verified with gate server.");
    } catch (err) {
      setHelperErr(
        err instanceof Error ? err.message : "Could not decode a QR code from this image."
      );
    }
  };

  return (
    <Card className="border-light-outline-variant bg-light-surface-subtle">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Demo Walkthrough Tools</CardTitle>
          <Badge variant="outline">Non-Prod DEMO_MODE</Badge>
        </div>
        <CardDescription>
          Simulate gate meal windows, reset today&apos;s demo scans cleanly, or test screenshot
          rejection (`EXPIRED_CODE`) from an uploaded QR image.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {helperMsg && <Alert variant="success">{helperMsg}</Alert>}
        {helperErr && <Alert variant="warning">{helperErr}</Alert>}

        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="demo-time-select">Demo Gate Time</Label>
            <select
              id="demo-time-select"
              aria-label="Demo gate time override"
              value={demoMealOverride}
              onChange={(e) => onDemoMealOverrideChange(e.target.value as DemoMealOverrideOption)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="REAL_TIME">Real time (Strict IST)</option>
              <option value={MealType.BREAKFAST}>Breakfast Window</option>
              <option value={MealType.LUNCH}>Lunch Window</option>
              <option value={MealType.DINNER}>Dinner Window</option>
            </select>
            {demoMealOverride !== "REAL_TIME" && (
              <p className="text-[11px] text-light-on-surface-variant">
                Active: allowing {demoMealOverride} scans outside IST meal hours.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="demo-reset-meal">Reset Today&apos;s Scans</Label>
            <div className="flex gap-2">
              <select
                id="demo-reset-meal"
                aria-label="Select meal for demo scan reset"
                value={resetMealType}
                onChange={(e) => setResetMealType(e.target.value as MealType)}
                className="flex h-10 flex-1 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value={MealType.BREAKFAST}>Breakfast</option>
                <option value={MealType.LUNCH}>Lunch</option>
                <option value={MealType.DINNER}>Dinner</option>
              </select>
              <Button
                type="button"
                variant="outline"
                disabled={resetBusy}
                onClick={() => void handleResetScans()}
              >
                {resetBusy ? "Resetting..." : "Reset today's scans"}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="demo-scan-image-upload">Scan from image (Screenshot test)</Label>
            <input
              id="demo-scan-image-upload"
              aria-label="Scan QR from uploaded image"
              type="file"
              accept="image/*"
              onChange={(e) => void handleImageUpload(e)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs file:mr-2 file:rounded file:border-0 file:bg-light-primary-soft file:px-2 file:py-1 file:text-xs file:font-medium file:text-light-on-primary-soft"
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
