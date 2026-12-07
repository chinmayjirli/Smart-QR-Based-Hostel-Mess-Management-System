"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType, PaymentMode } from "@prisma/client";
import { AdminShell } from "@/components/layout/admin-shell";
import { GateQrScanner } from "@/components/scanner/gate-qr-scanner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  INVALID_PAUSE_RESUME_MS,
  VALID_PAUSE_RESUME_MS,
  getCameraErrorDetails,
  getCameraStatusBadge,
  type FriendlyCameraError,
  type ScannerCameraStatus,
} from "@/lib/scanner/camera-errors";
import { toIstDateString } from "@/lib/time/ist";

interface ScanResultDto {
  verdict: string;
  message: string;
  isGuest?: boolean;
  servedAtIst?: string;
  student?: {
    name: string;
    messId: string | null;
    roomNumber: string;
    photoThumbUrl: string;
  };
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
  const [lastResult, setLastResult] = useState<ScanResultDto | null>(null);

  const [mealDate, setMealDate] = useState(() => toIstDateString());
  const [mealType, setMealType] = useState<MealType>(MealType.LUNCH);
  const [messId, setMessId] = useState("");
  const [manualReason, setManualReason] = useState("");

  const [walkInCount, setWalkInCount] = useState(1);
  const [walkInMode, setWalkInMode] = useState<PaymentMode>(PaymentMode.CASH);
  const [walkInHostMessId, setWalkInHostMessId] = useState("");
  const [walkInMsg, setWalkInMsg] = useState<string | null>(null);
  const [scanHistory, setScanHistory] = useState<
    Array<{ id: number; verdict: string; name: string; messId: string; time: string }>
  >([]);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);

  const resumeTimerRef = useRef<number | null>(null);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearResumeTimer, [clearResumeTimer]);

  const submitQrToken = useCallback(async (token: string): Promise<ScanResultDto> => {
    const res = await fetch("/api/admin/scanner/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const json = (await res.json()) as ScanResultDto;
    setLastResult(json);
    if (json.verdict === "VALID") {
      setVerifiedCount((c) => c + 1);
    } else {
      setRejectedCount((c) => c + 1);
    }
    setScanHistory((prev) => [
      {
        id: Date.now(),
        verdict: json.verdict,
        name: json.student?.name ?? "Unknown Pass",
        messId: json.student?.messId ?? "—",
        time: new Date().toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      },
      ...prev.slice(0, 4),
    ]);
    return json;
  }, []);

  const startCamera = useCallback(() => {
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
  }, [clearResumeTimer]);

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
    [clearResumeTimer],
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
    [clearResumeTimer],
  );

  const handleCameraTokenDecoded = useCallback(
    (token: string) => {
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
            isValid ? VALID_PAUSE_RESUME_MS : INVALID_PAUSE_RESUME_MS,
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
    [clearResumeTimer, submitQrToken],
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

  const verdictVariant =
    lastResult?.verdict === "VALID"
      ? "success"
      : lastResult?.verdict === "ALREADY_SERVED" || lastResult?.verdict === "TOO_EARLY"
        ? "warning"
        : "destructive";

  const totalScans = verifiedCount + rejectedCount;
  const passRate = totalScans > 0 ? `${Math.round((verifiedCount / totalScans) * 100)}%` : "—";

  const statusBadge = getCameraStatusBadge(cameraStatus);
  const statusPillClasses =
    statusBadge.tone === "green"
      ? "bg-light-success-container text-light-on-success-container"
      : statusBadge.tone === "red"
        ? "bg-light-error-container text-light-on-error-container"
        : statusBadge.tone === "yellow"
          ? "bg-light-warning-container text-light-on-warning-container"
          : "bg-light-surface-container text-light-on-surface-variant";
  const statusDotClasses =
    statusBadge.tone === "green"
      ? "bg-light-success"
      : statusBadge.tone === "red"
        ? "bg-light-error"
        : statusBadge.tone === "yellow"
          ? "bg-light-warning"
          : "bg-light-outline";

  return (
    <AdminShell>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-light-outline-variant pb-4">
          <div>
            <h1 className="font-headline text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
              QR Scanner
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Verify student meal passes at the dining hall entrance in real time or via MESS ID.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-label text-xs font-semibold ${statusPillClasses}`}
              data-testid="scanner-status-pill"
            >
              <span className={`h-2 w-2 rounded-full ${statusDotClasses}`} aria-hidden="true" />
              {statusBadge.label}
            </span>
            <Button
              variant={cameraActive ? "destructive" : "default"}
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

        {/* Main 12-Col Stitch Scanner + Instant Result Split */}
        <section className="grid grid-cols-1 gap-gutter-lg lg:grid-cols-12 items-stretch">
          {/* Left 7 cols: Gate Camera Viewfinder & Token Form */}
          <div className="lg:col-span-7 rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  Gate Camera Viewfinder
                </h2>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Point camera at student QR pass or paste a v1 token
                </span>
              </div>
              <span className="rounded-full bg-light-primary-soft px-2.5 py-1 font-label text-label-sm text-light-on-primary-soft tabular-nums">
                Auto-Rotate 30s
              </span>
            </div>

            <GateQrScanner
              active={cameraActive}
              paused={cameraPaused}
              pauseOutcome={pauseOutcome}
              gateName="Dining Gate A"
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
              className="flex flex-wrap gap-2"
            >
              <Input
                className="flex-1 min-w-[200px]"
                placeholder="Paste QR token (v1....)"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
              />
              <Button type="submit">Verify Token</Button>
            </form>
          </div>

          {/* Right 5 cols: Instant Verification Result & Session Stats + Recent Scans */}
          <div className="lg:col-span-5 flex flex-col gap-gutter-md">
            <div
              className={`rounded-md border bg-light-surface p-gutter-lg shadow-sm flex flex-col gap-gutter-md ${
                lastResult?.verdict === "VALID"
                  ? "border-light-success"
                  : lastResult
                    ? "border-light-warning"
                    : "border-light-outline-variant"
              }`}
              aria-live="polite"
            >
              {lastResult ? (
                <>
                  <div
                    className={`flex items-center justify-between gap-2 rounded px-3 py-2.5 ${
                      lastResult.verdict === "VALID"
                        ? "bg-light-success-container text-light-on-success-container"
                        : "bg-light-warning-container text-light-on-warning-container"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant={verdictVariant}>{lastResult.verdict}</Badge>
                      {lastResult.isGuest && <Badge variant="outline">Guest Pass</Badge>}
                    </div>
                    <span className="font-mono text-xs tabular-nums">
                      {lastResult.servedAtIst ?? "Live"}
                    </span>
                  </div>
                  <p className="font-label text-sm font-semibold text-light-on-surface">
                    {lastResult.message}
                  </p>
                  {lastResult.student && (
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={lastResult.student.photoThumbUrl}
                        alt={lastResult.student.name}
                        className="h-14 w-14 rounded-full border border-light-outline-variant object-cover"
                      />
                      <div className="flex flex-col">
                        <span className="font-headline text-base font-bold text-light-on-surface">
                          {lastResult.student.name}
                        </span>
                        <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                          {lastResult.student.messId ?? "No MESS ID"} · Room{" "}
                          {lastResult.student.roomNumber}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded bg-light-surface-subtle border border-light-outline-variant p-4 text-center">
                  <p className="font-label text-sm font-semibold text-light-on-surface">
                    Awaiting Next Pass Scan
                  </p>
                  <p className="font-body text-xs text-light-on-surface-variant mt-1">
                    Verification verdict, student photo, and MESS ID will appear here immediately.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 border-t border-light-outline-variant pt-3 text-center">
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-2">
                  <div className="font-headline text-lg font-bold text-light-on-surface tabular-nums">
                    {verifiedCount}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Verified
                  </div>
                </div>
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-2">
                  <div className="font-headline text-lg font-bold text-light-error tabular-nums">
                    {rejectedCount}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Rejected
                  </div>
                </div>
                <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-2">
                  <div className="font-headline text-lg font-bold text-light-success tabular-nums">
                    {passRate}
                  </div>
                  <div className="font-label text-[11px] text-light-on-surface-variant">
                    Pass Rate
                  </div>
                </div>
              </div>
            </div>

            {/* Session Gate Scan Feed */}
            <div className="flex-1 rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  Recent Gate Scans
                </h2>
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Session Feed
                </span>
              </div>
              {scanHistory.length === 0 ? (
                <p className="py-4 text-center text-xs text-light-on-surface-variant">
                  No tokens scanned in this browser session yet.
                </p>
              ) : (
                <ul className="divide-y divide-light-outline-variant">
                  {scanHistory.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="flex flex-col">
                        <span className="font-semibold text-light-on-surface">{item.name}</span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                          {item.messId} · {item.time}
                        </span>
                      </div>
                      <Badge variant={item.verdict === "VALID" ? "success" : "warning"}>
                        {item.verdict}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Manual Lookup &amp; Overrides</CardTitle>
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

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Walk-In Veg Guest (Counter Entry)</CardTitle>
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
      </div>
    </AdminShell>
  );
}
