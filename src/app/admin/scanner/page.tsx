"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType, PaymentMode } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import {
  DemoScannerHelpers,
  type DemoMealOverrideOption,
} from "@/components/scanner/demo-scanner-helpers";
import { GateQrScanner } from "@/components/scanner/gate-qr-scanner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  INVALID_PAUSE_RESUME_MS,
  SCANNER_SOUND_STORAGE_KEY,
  VALID_PAUSE_RESUME_MS,
  getCameraErrorDetails,
  getCameraStatusBadge,
  type FriendlyCameraError,
  type ScannerCameraStatus,
} from "@/lib/scanner/camera-errors";
import { playScanSound, triggerScanVibration } from "@/lib/scanner/feedback";
import { toIstDateString } from "@/lib/time/ist";

interface ScanResultDto {
  verdict: string;
  message: string;
  isGuest?: boolean;
  serveMethod?: string;
  gateName?: string;
  servedByName?: string;
  planState?: string;
  mealDate?: string;
  mealType?: MealType;
  servedAtIst?: string;
  student?: {
    name: string;
    messId: string | null;
    roomNumber: string;
    photoThumbUrl: string;
  };
}

interface RecentScanRowDto {
  id: string;
  verdictCode: string;
  studentName: string | null;
  messId: string | null;
  mealDate: string | null;
  mealType: MealType | null;
  serveMethod: string | null;
  gateName: string;
  scannedAtIst: string;
  createdAtIso: string;
}

interface ScannerSummaryDto {
  gateName: string;
  autoRotateSec: number;
  isDemoMode: boolean;
  todayIst: string;
  verifiedCount: number;
  rejectedCount: number;
  passRate: number | null;
  recentScans: RecentScanRowDto[];
  successfulScans?: RecentScanRowDto[];
}

export default function AdminScannerPage() {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<ScannerCameraStatus>("idle");
  const [cameraPaused, setCameraPaused] = useState(false);
  const [pauseOutcome, setPauseOutcome] = useState<{
    valid: boolean;
    verdict: string;
    message: string;
  } | null>(null);
  const [cameraError, setCameraError] = useState<FriendlyCameraError | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [lastResult, setLastResult] = useState<ScanResultDto | null>(null);

  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [messId, setMessId] = useState("");
  const [manualReason, setManualReason] = useState("");

  const [walkInCount, setWalkInCount] = useState(1);
  const [walkInMode, setWalkInMode] = useState<PaymentMode>(PaymentMode.CASH);
  const [walkInHostMessId, setWalkInHostMessId] = useState("");
  const [walkInMsg, setWalkInMsg] = useState<string | null>(null);
  const [successfulScans, setSuccessfulScans] = useState<RecentScanRowDto[]>([]);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [gateName, setGateName] = useState("Dining Gate A");
  const [isDemoModeFlag, setIsDemoModeFlag] = useState(false);
  const [demoMealOverride, setDemoMealOverride] = useState<DemoMealOverrideOption>("REAL_TIME");
  const [soundEnabled, setSoundEnabled] = useState(false);

  const resumeTimerRef = useRef<number | null>(null);
  const inFlightVerifyRef = useRef(false);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearResumeTimer, [clearResumeTimer]);

  useEffect(() => {
    try {
      const savedSound = window.localStorage.getItem(SCANNER_SOUND_STORAGE_KEY);
      if (savedSound === "true") {
        setSoundEnabled(true);
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SCANNER_SOUND_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/scanner/summary", { cache: "no-store" });
      if (!res.ok) return;
      const summary = (await res.json()) as ScannerSummaryDto;
      setGateName(summary.gateName);
      setIsDemoModeFlag(summary.isDemoMode);
      setVerifiedCount(summary.verifiedCount);
      setRejectedCount(summary.rejectedCount);
      const validOnly = Array.isArray(summary.successfulScans)
        ? summary.successfulScans
        : (summary.recentScans ?? []).filter((r) => r.verdictCode === "VALID");
      setSuccessfulScans(validOnly);
    } catch {
      // Keep previous summary on transient network errors.
    }
  }, []);

  useEffect(() => {
    void refreshSummary();
    const intervalId = window.setInterval(() => {
      void refreshSummary();
    }, 15_000);
    return () => window.clearInterval(intervalId);
  }, [refreshSummary]);

  const submitQrToken = useCallback(
    async (rawToken: string): Promise<ScanResultDto> => {
      const trimmed = rawToken.trim();
      if (!trimmed) {
        const emptyResult: ScanResultDto = {
          verdict: "INVALID",
          message: "Please scan or paste a QR token.",
        };
        setLastResult(emptyResult);
        return emptyResult;
      }

      if (inFlightVerifyRef.current) {
        return (
          lastResult ?? {
            verdict: "INVALID",
            message: "Verification already in progress.",
          }
        );
      }

      inFlightVerifyRef.current = true;
      setVerifying(true);
      try {
        const res = await fetch("/api/admin/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: trimmed,
            ...(isDemoModeFlag && demoMealOverride !== "REAL_TIME" ? { demoMealOverride } : {}),
          }),
        });

        let result: ScanResultDto;
        if (!res.ok) {
          const errPayload = (await res.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          result = {
            verdict: "INVALID",
            message: errPayload.error?.message ?? "Scan request rejected.",
          };
        } else {
          result = (await res.json()) as ScanResultDto;
        }

        const isValid = result.verdict === "VALID";
        setLastResult(result);
        triggerScanVibration(isValid);
        playScanSound(isValid, soundEnabled);
        await refreshSummary();
        return result;
      } finally {
        inFlightVerifyRef.current = false;
        setVerifying(false);
      }
    },
    [demoMealOverride, isDemoModeFlag, lastResult, refreshSummary, soundEnabled]
  );

  const startCamera = useCallback(() => {
    if (cameraActive) return;
    clearResumeTimer();
    setCameraNotice(null);
    setPauseOutcome(null);
    setCameraPaused(false);
    if (typeof window !== "undefined" && !window.isSecureContext) {
      const err = getCameraErrorDetails({ kind: "insecure-context" });
      setCameraError(err);
      setCameraStatus(err.status);
      setCameraActive(false);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const err = getCameraErrorDetails({ kind: "unsupported" });
      setCameraError(err);
      setCameraStatus(err.status);
      setCameraActive(false);
      return;
    }
    setCameraError(null);
    setCameraStatus("starting");
    setCameraActive(true);
  }, [cameraActive, clearResumeTimer]);

  const stopCamera = useCallback(
    (reason?: string) => {
      clearResumeTimer();
      setCameraActive(false);
      setCameraPaused(false);
      setPauseOutcome(null);
      setCameraStatus("idle");
      if (reason) {
        setCameraNotice(reason);
      }
    },
    [clearResumeTimer]
  );

  const handleResumeScanner = useCallback(() => {
    clearResumeTimer();
    setCameraPaused(false);
    setPauseOutcome(null);
    setCameraStatus("scanning");
  }, [clearResumeTimer]);

  const handleCameraReady = useCallback(() => {
    setCameraError(null);
    setCameraStatus((prev) => (prev === "paused" ? "paused" : "scanning"));
  }, []);

  const handleCameraError = useCallback(
    (err: FriendlyCameraError) => {
      clearResumeTimer();
      setCameraError(err);
      setCameraStatus(err.status);
      setCameraPaused(false);
      setCameraActive(false);
    },
    [clearResumeTimer]
  );

  const handleCameraTokenDecoded = useCallback(
    (token: string) => {
      if (inFlightVerifyRef.current || cameraPaused) return;
      clearResumeTimer();
      setCameraPaused(true);
      setCameraStatus("paused");

      void (async () => {
        try {
          const result = await submitQrToken(token);
          const isValid = result.verdict === "VALID";
          setPauseOutcome({
            valid: isValid,
            verdict: result.verdict,
            message: result.message,
          });
          resumeTimerRef.current = window.setTimeout(
            () => {
              resumeTimerRef.current = null;
              setCameraPaused(false);
              setPauseOutcome(null);
              setCameraStatus((prev) => (prev === "paused" ? "scanning" : prev));
            },
            isValid ? VALID_PAUSE_RESUME_MS : INVALID_PAUSE_RESUME_MS
          );
        } catch {
          setPauseOutcome({
            valid: false,
            verdict: "INVALID",
            message: "Unable to verify pass right now.",
          });
          resumeTimerRef.current = window.setTimeout(() => {
            resumeTimerRef.current = null;
            setCameraPaused(false);
            setPauseOutcome(null);
            setCameraStatus((prev) => (prev === "paused" ? "scanning" : prev));
          }, INVALID_PAUSE_RESUME_MS);
        }
      })();
    },
    [cameraPaused, clearResumeTimer, submitQrToken]
  );

  const handleManualAction = async (action: "LOOKUP" | "MANUAL_SERVE" | "LATE_OVERRIDE") => {
    const res = await fetch("/api/admin/scanner/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messId,
        mealDate,
        mealType,
        action,
        reason: manualReason || undefined,
      }),
    });
    const json = (await res.json()) as ScanResultDto & { error?: { message: string } };
    if (!res.ok) {
      setLastResult({
        verdict: "INVALID",
        message: json.error?.message ?? "Manual action failed.",
      });
      return;
    }
    setLastResult(json);
    if (action !== "LOOKUP") {
      void refreshSummary();
    }
  };

  const handleWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalkInMsg(null);
    const res = await fetch("/api/admin/guests/walk-in", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mealDate,
        mealType,
        guestCount: walkInCount,
        paymentMode: walkInMode,
        hostMessId: walkInHostMessId || undefined,
      }),
    });
    const json = (await res.json()) as { error?: { message: string } };
    if (!res.ok) {
      setWalkInMsg(json.error?.message ?? "Failed to record walk-in guest.");
      return;
    }
    setWalkInMsg(`Recorded ${walkInCount} walk-in veg guest(s).`);
  };

  const statusBadge = getCameraStatusBadge(cameraStatus);
  const statusPillClasses =
    statusBadge.tone === "green"
      ? "bg-light-success-container text-light-on-success-container"
      : statusBadge.tone === "red"
        ? "bg-light-error-container text-light-on-error-container"
        : statusBadge.tone === "yellow"
          ? "bg-light-warning-container text-light-on-warning-container"
          : "bg-[#F3E8D5] text-[#243447]";
  const statusDotClasses =
    statusBadge.tone === "green"
      ? "bg-light-success"
      : statusBadge.tone === "red"
        ? "bg-light-error"
        : statusBadge.tone === "yellow"
          ? "bg-light-warning"
          : "bg-[#243447]/40";

  const isVerdictValid = lastResult?.verdict === "VALID";
  const isVerdictAlreadyUsed = lastResult?.verdict === "ALREADY_SERVED";
  const primaryResultTitle = isVerdictValid
    ? "VALID"
    : isVerdictAlreadyUsed
      ? "ALREADY USED"
      : "INVALID";

  return (
    <AdminShell>
      <RealtimeBridge
        events={[
          "qr.scan_recorded",
          "qr.served",
          "guest.served",
          "meal.closed",
          "meal.reopened",
          "settings.updated",
        ]}
        onEvent={() => void refreshSummary()}
        onResync={() => void refreshSummary()}
      />

      <div className="space-y-6">
        {/* 1. Page title & 2. Short instruction */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#243447]/15 pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-[#243447] sm:text-3xl">
              QR Scanner
            </h1>
            <p className="font-body text-sm text-[#243447]/75 mt-1">
              Scan a student QR meal pass with your camera to verify eligibility and record meal service.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-label text-xs font-semibold ${statusPillClasses}`}
              data-testid="scanner-status-pill"
            >
              <span className={`h-2 w-2 rounded-full ${statusDotClasses}`} aria-hidden="true" />
              {statusBadge.label}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={toggleSound}
              aria-pressed={soundEnabled}
            >
              {soundEnabled ? "Sound: On" : "Sound: Off"}
            </Button>
            <Button
              type="button"
              className={
                cameraActive
                  ? "bg-[#243447] text-white hover:bg-[#243447]/90"
                  : "bg-[#A61E36] text-white hover:bg-[#8E182D]"
              }
              onClick={() => {
                if (cameraActive) {
                  stopCamera();
                } else {
                  startCamera();
                }
              }}
            >
              {cameraActive ? "Stop Camera Scanner" : "Start Camera Scanner"}
            </Button>
          </div>
        </header>

        {cameraNotice && <Alert variant="default">{cameraNotice}</Alert>}

        {/* 3. Camera scanning area + 4. Camera controls + 5. Large verification result */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Camera Scanning Area & Controls */}
          <div className="lg:col-span-7 rounded-md border border-[#243447]/15 bg-white p-4 sm:p-5 shadow-sm space-y-4">
            <GateQrScanner
              active={cameraActive}
              paused={cameraPaused}
              pauseOutcome={pauseOutcome}
              gateName={gateName}
              status={cameraStatus}
              error={cameraError}
              onStartRequested={startCamera}
              onStopRequested={stopCamera}
              onResumeRequested={handleResumeScanner}
              onCameraReady={handleCameraReady}
              onCameraError={handleCameraError}
              onTokenDecoded={handleCameraTokenDecoded}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQrToken(manualToken);
              }}
              className="flex flex-wrap gap-2 pt-1"
            >
              <Input
                className="flex-1 min-w-[200px]"
                placeholder="Paste QR token (v1....)"
                aria-label="Paste QR token"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
              />
              <Button type="submit" variant="outline" disabled={verifying}>
                {verifying ? "Verifying..." : "Verify Token"}
              </Button>
            </form>
          </div>

          {/* 5. Large Verification Result */}
          <div
            className={`lg:col-span-5 rounded-md border bg-white p-5 shadow-sm flex flex-col gap-4 ${
              lastResult
                ? isVerdictValid
                  ? "border-light-success"
                  : isVerdictAlreadyUsed
                    ? "border-light-warning"
                    : "border-light-error"
                : "border-[#243447]/15"
            }`}
            data-testid="scan-verdict-panel"
            role="status"
            aria-live="assertive"
          >
            {lastResult ? (
              <>
                <div
                  className={`rounded-md px-4 py-4 flex items-center justify-between gap-2 ${
                    isVerdictValid
                      ? "bg-light-success text-white"
                      : isVerdictAlreadyUsed
                        ? "bg-light-warning text-white"
                        : "bg-light-error text-white"
                  }`}
                >
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span
                      className="font-headline text-2xl font-extrabold tracking-wide"
                      data-testid="scan-verdict-heading"
                    >
                      {primaryResultTitle}
                    </span>
                    {!isVerdictValid && lastResult.verdict !== primaryResultTitle && (
                      <span className="rounded bg-black/20 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                        {lastResult.verdict}
                      </span>
                    )}
                    {lastResult.isGuest && (
                      <span className="rounded bg-white/20 px-2 py-0.5 text-xs font-semibold text-white">
                        Guest Pass
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-white/95">
                    {lastResult.servedAtIst ?? lastResult.mealType ?? "Verified"}
                  </span>
                </div>

                <p className="font-label text-sm font-semibold text-[#243447]">
                  {lastResult.message}
                </p>

                {lastResult.student && (
                  <div className="flex items-center gap-3.5 rounded-md border border-[#243447]/10 bg-[#F3E8D5]/45 p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={lastResult.student.photoThumbUrl}
                      alt={lastResult.student.name}
                      className="h-16 w-16 rounded-full border border-[#243447]/20 object-cover shrink-0 bg-white"
                    />
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <span className="truncate font-headline text-lg font-bold text-[#243447]">
                        {lastResult.student.name}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#243447]/80 tabular-nums">
                        {lastResult.student.messId ?? "No MESS ID"} · Room{" "}
                        {lastResult.student.roomNumber}
                      </span>
                      {(lastResult.mealType || lastResult.mealDate || lastResult.planState) && (
                        <span className="font-mono text-xs text-[#243447]/75 tabular-nums">
                          {lastResult.mealType ?? ""}
                          {lastResult.mealDate ? ` · ${lastResult.mealDate}` : ""}
                          {lastResult.planState ? ` · Plan: ${lastResult.planState}` : ""}
                        </span>
                      )}
                      {lastResult.servedAtIst && (
                        <span className="font-mono text-xs text-[#243447]/75 tabular-nums">
                          Verified at: {lastResult.servedAtIst}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-md border border-[#243447]/15 bg-[#F3E8D5]/50 p-6 text-center">
                <p className="font-headline text-base font-bold text-[#243447]">
                  Ready to Verify Pass
                </p>
                <p className="font-body text-xs text-[#243447]/75 mt-1">
                  Start the camera or paste a rotating QR token to view VALID, ALREADY USED, or INVALID status here.
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 border-t border-[#243447]/10 pt-3 text-center">
              <div className="rounded border border-[#243447]/10 bg-[#F3E8D5]/40 p-2.5">
                <div className="font-headline text-xl font-bold text-light-success tabular-nums">
                  {verifiedCount}
                </div>
                <div className="font-label text-xs text-[#243447]/75">Verified Today</div>
              </div>
              <div className="rounded border border-[#243447]/10 bg-[#F3E8D5]/40 p-2.5">
                <div className="font-headline text-xl font-bold text-light-error tabular-nums">
                  {rejectedCount}
                </div>
                <div className="font-label text-xs text-[#243447]/75">Rejected Today</div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Recent Successful Scans List (VALID redemptions only) */}
        <section
          className="rounded-md border border-[#243447]/15 bg-white p-5 shadow-sm space-y-3"
          data-testid="successful-scans-list"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243447]/10 pb-3">
            <div>
              <h2 className="font-headline text-lg font-bold text-[#243447]">
                Recent Successful Scans
              </h2>
              <p className="font-body text-xs text-[#243447]/70">
                Verified meal redemptions recorded today. Invalid and already-used attempts are excluded.
              </p>
            </div>
            <span className="rounded-full bg-[#F3E8D5] px-3 py-1 font-label text-xs font-semibold text-[#243447] tabular-nums">
              {successfulScans.length} Recent Verified
            </span>
          </div>

          {successfulScans.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#243447]/70">
              No successful QR redemptions recorded today yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#243447]/15 text-[11px] uppercase tracking-wider text-[#243447]/70">
                    <th className="py-2 pr-3 font-semibold">Student Name</th>
                    <th className="py-2 px-3 font-semibold">MESS ID</th>
                    <th className="py-2 px-3 font-semibold">Meal</th>
                    <th className="py-2 px-3 font-semibold">Date</th>
                    <th className="py-2 px-3 font-semibold">Verification Time</th>
                    <th className="py-2 pl-3 text-right font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#243447]/10">
                  {successfulScans.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F3E8D5]/30">
                      <td className="py-2.5 pr-3 font-semibold text-[#243447]">
                        {item.studentName ?? "Guest Pass"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[#243447]/80 tabular-nums">
                        {item.messId ?? "—"}
                      </td>
                      <td className="py-2.5 px-3 font-label text-xs text-[#243447]">
                        {item.mealType ?? "—"}
                        {item.serveMethod === "MANUAL" ? " (Manual)" : ""}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[#243447]/80 tabular-nums">
                        {item.mealDate ?? "—"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[#243447]/80 tabular-nums">
                        {item.scannedAtIst}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Badge variant="success">{item.verdictCode}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Counter Override & Walk-in Tools */}
        <Card className="border-[#243447]/15 bg-white">
          <CardHeader>
            <CardTitle className="text-base text-[#243447]">
              Manual Lookup &amp; Overrides
            </CardTitle>
            <CardDescription>
              Lookup by MESS ID, mark served manually, or apply late-arrival override with a reason.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={mealDate} onChange={(e) => setMealDate(e.target.value)} />
              <select
                className="flex h-10 rounded-md border border-input bg-background px-2 text-sm"
                value={mealType}
                onChange={(e) => setMealType(e.target.value as MealType)}
              >
                <option value={MealType.BREAKFAST}>Breakfast</option>
                <option value={MealType.LUNCH}>Lunch</option>
                <option value={MealType.DINNER}>Dinner</option>
              </select>
            </div>
            <Input
              placeholder="MESS ID (e.g. MESS-0001)"
              value={messId}
              onChange={(e) => setMessId(e.target.value)}
            />
            <Input
              placeholder="Reason (required for Manual Serve / Late Override)"
              value={manualReason}
              onChange={(e) => setManualReason(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleManualAction("LOOKUP")}
              >
                Lookup MESS ID
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleManualAction("MANUAL_SERVE")}
              >
                Mark Served Manually
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void handleManualAction("LATE_OVERRIDE")}
              >
                Late-Arrival Override
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#243447]/15 bg-white">
          <CardHeader>
            <CardTitle className="text-base text-[#243447]">
              Walk-In Veg Guest (Counter Entry)
            </CardTitle>
            <CardDescription>
              Recorded directly at the counter until the meal ends (no QR issued).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {walkInMsg && <Alert variant="success">{walkInMsg}</Alert>}
            <form onSubmit={handleWalkIn} className="grid gap-3 sm:grid-cols-4">
              <div>
                <Label>Guest Count</Label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={walkInCount}
                  onChange={(e) => setWalkInCount(Number(e.target.value))}
                />
              </div>
              <div>
                <Label>Mode</Label>
                <select
                  className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                  value={walkInMode}
                  onChange={(e) => setWalkInMode(e.target.value as PaymentMode)}
                >
                  <option value={PaymentMode.CASH}>CASH</option>
                  <option value={PaymentMode.UPI}>UPI</option>
                </select>
              </div>
              <div>
                <Label>Host MESS ID (Optional)</Label>
                <Input
                  placeholder="MESS-0001"
                  value={walkInHostMessId}
                  onChange={(e) => setWalkInHostMessId(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button type="submit">Record Walk-in</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <DemoScannerHelpers
          enabled={isDemoModeFlag}
          demoMealOverride={demoMealOverride}
          onDemoMealOverrideChange={setDemoMealOverride}
          onTokenDecodedFromImage={async (token) => {
            await submitQrToken(token);
          }}
          onAfterReset={refreshSummary}
        />
      </div>
    </AdminShell>
  );
}
