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

  const lastScannedRef = useRef<{ token: string; ts: number }>({ token: "", ts: 0 });

  const submitQrToken = useCallback(async (token: string) => {
    const res = await fetch("/api/admin/scanner/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const json = (await res.json()) as ScanResultDto;
    setLastResult(json);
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

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Dining Counter QR Scanner</h1>
            <p className="text-sm text-muted-foreground">
              Scan live rotating student/guest QRs over HTTPS or use MESS ID fallbacks.
            </p>
          </div>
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

        {cameraError && <Alert variant="warning">{cameraError}</Alert>}

        {lastResult && (
          <Alert variant={verdictVariant}>
            <div className="flex flex-wrap items-center gap-4">
              {lastResult.student?.photoThumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={lastResult.student.photoThumbUrl}
                  alt={lastResult.student.name}
                  className="h-20 w-20 rounded-xl border object-cover"
                />
              )}
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant={verdictVariant}>{lastResult.verdict}</Badge>
                  {lastResult.isGuest && <Badge variant="outline">Guest Pass</Badge>}
                </div>
                <p className="text-base font-semibold">{lastResult.message}</p>
                {lastResult.student && (
                  <p className="text-sm">
                    <strong>{lastResult.student.name}</strong> &middot;{" "}
                    {lastResult.student.messId ?? "No MESS ID"} &middot; Room{" "}
                    {lastResult.student.roomNumber}
                  </p>
                )}
              </div>
            </div>
          </Alert>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Camera &amp; Token Scan</CardTitle>
              <CardDescription>Point phone/laptop camera at student QR screen.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {cameraActive ? (
                <div className="relative overflow-hidden rounded-xl border border-light-outline-variant bg-charcoal">
                  <video
                    ref={videoRef}
                    className="max-h-72 w-full object-cover"
                    playsInline
                    muted
                  />
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              ) : (
                <div className="relative flex min-h-48 flex-col items-center justify-center gap-3 overflow-hidden rounded-xl bg-charcoal p-5 text-white">
                  <div className="relative flex h-36 w-36 items-center justify-center">
                    <span className="absolute left-0 top-0 h-5 w-5 rounded-tl-sm border-l-2 border-t-2 border-light-primary-container" />
                    <span className="absolute right-0 top-0 h-5 w-5 rounded-tr-sm border-r-2 border-t-2 border-light-primary-container" />
                    <span className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-sm border-b-2 border-l-2 border-light-primary-container" />
                    <span className="absolute bottom-0 right-0 h-5 w-5 rounded-br-sm border-b-2 border-r-2 border-light-primary-container" />
                    <div className="mm-scan-beam absolute inset-x-3 top-1 h-0.5 rounded-full bg-light-primary-container" />
                    <span className="font-mono text-xs text-white/80">Gate Viewfinder Ready</span>
                  </div>
                  <span className="text-xs text-white/75">
                    Start Camera Scanner or paste a rotating token below
                  </span>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitQrToken(manualToken);
                }}
                className="flex gap-2"
              >
                <Input
                  placeholder="Paste QR token (v1....)"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                />
                <Button type="submit">Verify Token</Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Manual Lookup &amp; Overrides</CardTitle>
              <CardDescription>
                Lookup by MESS ID, mark served manually, or apply late-arrival override with a
                reason.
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
        </div>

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
