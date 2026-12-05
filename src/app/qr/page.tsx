"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
import { Info, RefreshCw, Utensils } from "lucide-react";
import QRCode from "qrcode";
import { StudentShell } from "@/components/layout/student-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { formatIstDateTime, getDefaultQrMealTarget } from "@/lib/time/ist";

interface PassPayload {
  pass: {
    id: string;
    code: string;
    secret: string;
    status: string;
    mealDate: string;
    mealType: MealType;
    servedAt: string | null;
  };
  rotatingToken: string;
  secondsRemaining: number;
  serverTimeMs: number;
}

const MEAL_TIMINGS_TEXT: Record<MealType, string> = {
  BREAKFAST: "7:30 – 10:30 AM IST",
  LUNCH: "12:30 – 3:00 PM IST",
  DINNER: "8:00 – 9:30 PM IST",
};

export default function StudentQrPage() {
  const [initialTarget] = useState(() => getDefaultQrMealTarget());
  const [mealDate, setMealDate] = useState(initialTarget.mealDate);
  const [mealType, setMealType] = useState<MealType>(initialTarget.mealType as MealType);
  const [passData, setPassData] = useState<PassPayload | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [liveToken, setLiveToken] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [liveClock, setLiveClock] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchPass = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPassData(null);
    setQrImageUrl(null);
    try {
      const res = await fetch("/api/student/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType }),
      });
      const json = (await res.json()) as PassPayload & { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "QR pass unavailable.");
        return;
      }
      setPassData(json);
      setServerOffsetMs(json.serverTimeMs - Date.now());
    } catch {
      setError("Network error while fetching QR pass.");
    } finally {
      setLoading(false);
    }
  }, [mealDate, mealType]);

  useEffect(() => {
    void fetchPass();
  }, [fetchPass]);

  useEffect(() => {
    if (!passData) return;
    let active = true;

    const tick = async () => {
      const correctedNowMs = Date.now() + serverOffsetMs;
      setLiveClock(formatIstDateTime(new Date(correctedNowMs)));

      const rot = await generateRotatingQrToken(
        passData.pass.code,
        passData.pass.secret,
        correctedNowMs
      );
      if (!active) return;

      setSecondsLeft(rot.secondsRemaining);
      if (rot.token !== liveToken) {
        setLiveToken(rot.token);
        const dataUrl = await QRCode.toDataURL(rot.token, {
          width: 260,
          margin: 2,
          color: { dark: "#18181B", light: "#FFFFFF" },
        });
        if (active) setQrImageUrl(dataUrl);
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [liveToken, passData, serverOffsetMs]);

  return (
    <StudentShell approved>
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Top Hero Strip + Meal Tab Switcher (MessMate QR Pass) */}
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-light-on-surface sm:text-3xl">
                Mess QR Pass
              </h1>
              <p className="text-sm text-light-on-surface-variant">
                Rotates every 30s synced to server IST clock · Anti-screenshot enforced
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Meal date"
                className="flex h-10 rounded-lg border border-light-outline-variant bg-light-surface px-3 font-mono text-xs font-semibold tabular-nums"
                value={mealDate}
                onChange={(e) => setMealDate(e.target.value)}
              />
              <div
                role="tablist"
                aria-label="Select meal for QR code"
                className="inline-flex items-center gap-1 rounded-lg border border-light-outline-variant bg-light-surface-subtle p-1"
              >
                {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mealType === m}
                    onClick={() => setMealType(m)}
                    className={
                      mealType === m
                        ? "rounded-md bg-light-primary px-3 py-1.5 text-xs font-semibold text-light-on-primary shadow-sm"
                        : "rounded-md px-3 py-1.5 text-xs font-semibold text-light-on-surface-variant hover:bg-light-surface"
                    }
                  >
                    {m.charAt(0) + m.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Active QR Pass */}
          <Card className="lg:col-span-7">
            <CardHeader className="border-b border-light-outline-variant pb-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">
                    {mealType.charAt(0) + mealType.slice(1).toLowerCase()} Pass · {mealDate}
                  </CardTitle>
                  <CardDescription>{MEAL_TIMINGS_TEXT[mealType]}</CardDescription>
                </div>
                {passData && (
                  <Badge variant={passData.pass.status === "SERVED" ? "secondary" : "success"}>
                    {passData.pass.status}
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4 pt-5">
              {error && <Alert variant="warning">{error}</Alert>}

              {passData && (
                <div className="flex flex-col items-center gap-4 rounded-xl border border-light-outline-variant bg-light-surface-subtle p-5">
                  <div className="flex w-full items-center justify-between font-mono text-xs">
                    <span className="font-semibold text-light-on-surface-variant">
                      Code: {passData.pass.code.slice(0, 8).toUpperCase()}
                    </span>
                    <span className="font-semibold text-light-primary tabular-nums">
                      Rotates in {secondsLeft}s
                    </span>
                  </div>

                  {/* Anti-screenshot progress bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-light-surface-container">
                    <div
                      className="h-full bg-light-primary transition-all duration-1000"
                      style={{ width: `${(secondsLeft / 30) * 100}%` }}
                    />
                  </div>

                  {qrImageUrl && (
                    <div className="rounded-xl border border-light-outline-variant bg-light-surface p-3 shadow-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qrImageUrl}
                        alt="Rotating one-time meal QR code"
                        className="h-56 w-56 rounded-lg"
                      />
                    </div>
                  )}

                  <p className="font-mono text-xs font-semibold text-light-on-surface tabular-nums">
                    {liveClock}
                  </p>
                </div>
              )}

              <Button onClick={fetchPass} className="w-full" disabled={loading}>
                <RefreshCw className="h-4 w-4" />
                {loading ? "Checking pass..." : "Load / Refresh Pass"}
              </Button>
            </CardContent>
          </Card>

          {/* Right Guidelines Panel */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Utensils className="h-4 w-4 text-light-primary" />
                Dining Counter Rules
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs text-light-on-surface-variant">
              <div className="rounded-lg border border-light-outline-variant bg-light-surface-subtle p-3">
                <strong className="text-light-on-surface">One-Time Atomic Serve</strong>
                <p className="mt-1">
                  Once scanned at the counter, the pass locks immediately (`SERVED`) and cannot be
                  reused at another device or queue.
                </p>
              </div>
              <div className="rounded-lg border border-light-outline-variant bg-light-surface-subtle p-3">
                <strong className="text-light-on-surface">Anti-Screenshot Protection</strong>
                <p className="mt-1">
                  Tokens rotate every 30 seconds. Any captured screenshot older than 35 seconds is
                  automatically rejected (`INVALID`).
                </p>
              </div>
              <div className="flex items-start gap-2 pt-1">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-light-primary" />
                <span>
                  No personal PII (email, phone, USN) is stored inside the QR code payload — only a
                  rotating HMAC signature.
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </StudentShell>
  );
}
