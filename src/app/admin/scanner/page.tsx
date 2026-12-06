"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType, PaymentMode } from "@prisma/client";
import jsQR from "jsqr";
import { AdminShell } from "@/components/layout/admin-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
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

  const lastScannedRef = useRef<{ token: string; ts: number }>({ token: "", ts: 0 });

  const submitQrToken = useCallback(async (token: string) => {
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
  }, []);

  useEffect(() => {
    if (!cameraActive) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    const startCamera = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (!videoRef.current || stopped) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        const scanFrame = () => {
          if (stopped || !videoRef.current || !canvasRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height);
              if (code?.data) {
                const nowMs = Date.now();
                if (
                  code.data !== lastScannedRef.current.token ||
                  nowMs - lastScannedRef.current.ts > 2500
                ) {
                  lastScannedRef.current = { token: code.data, ts: nowMs };
                  void submitQrToken(code.data);
                }
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };
        rafId = requestAnimationFrame(scanFrame);
      } catch {
        setCameraError(
          "Camera unavailable (requires HTTPS and camera permission). Use manual paste or MESS ID lookup below."
        );
        setCameraActive(false);
      }
    };

    void startCamera();
    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraActive, submitQrToken]);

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
            <span className="inline-flex items-center gap-1.5 rounded-full bg-light-success-container px-3 py-1.5 font-label text-xs font-semibold text-light-on-success-container">
              <span className="h-2 w-2 rounded-full bg-light-success" aria-hidden="true" />
              {cameraActive ? "Camera · Live" : "Counter · Ready"}
            </span>
            <Button
              variant={cameraActive ? "destructive" : "default"}
              onClick={() => {
                setCameraError(null);
                setCameraActive((prev) => !prev);
              }}
            >
              {cameraActive ? "Stop Camera" : "Start Camera Scanner"}
            </Button>
          </div>
        </header>

        {cameraError && <Alert variant="warning">{cameraError}</Alert>}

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

            {cameraActive ? (
              <div className="relative overflow-hidden rounded-md border border-light-outline-variant bg-charcoal">
                <video ref={videoRef} className="max-h-72 w-full object-cover" playsInline muted />
                <canvas ref={canvasRef} className="hidden" />
              </div>
            ) : (
              <div className="relative flex min-h-60 flex-col items-center justify-center gap-4 overflow-hidden rounded-md bg-charcoal p-gutter-lg text-white">
                <div className="flex w-full items-center justify-between text-xs">
                  <span className="rounded bg-light-secondary px-2.5 py-1 font-label text-light-on-secondary">
                    HD Optical Scanner
                  </span>
                  <span className="font-mono text-light-on-secondary/80">Dining Gate A</span>
                </div>
                <div className="relative flex h-40 w-40 items-center justify-center">
                  <span className="absolute left-0 top-0 h-6 w-6 rounded-tl-sm border-l-2 border-t-2 border-light-primary-container" />
                  <span className="absolute right-0 top-0 h-6 w-6 rounded-tr-sm border-r-2 border-t-2 border-light-primary-container" />
                  <span className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-sm border-b-2 border-l-2 border-light-primary-container" />
                  <span className="absolute bottom-0 right-0 h-6 w-6 rounded-br-sm border-b-2 border-r-2 border-light-primary-container" />
                  <div className="mm-scan-beam absolute inset-x-3 top-1 h-0.5 rounded-full bg-light-primary-container" />
                  <span className="font-mono text-xs text-white/80">Gate Viewfinder Ready</span>
                </div>
                <span className="font-label text-xs text-white/75">
                  Start Camera Scanner or paste rotating token below
                </span>
              </div>
            )}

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
