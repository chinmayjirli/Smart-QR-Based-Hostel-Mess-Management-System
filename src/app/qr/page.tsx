"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MealType } from "@prisma/client";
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
          color: { dark: "#111827", light: "#ffffff" },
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
      <div className="mx-auto max-w-md space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Live Rotating Meal QR Pass</CardTitle>
            <CardDescription>
              Rotates every 30 seconds with server-time sync. Screenshots fail automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                className="flex h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={mealDate}
                onChange={(e) => setMealDate(e.target.value)}
              />
              <select
                className="flex h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={mealType}
                onChange={(e) => setMealType(e.target.value as MealType)}
              >
                <option value={MealType.BREAKFAST}>Breakfast</option>
                <option value={MealType.LUNCH}>Lunch</option>
                <option value={MealType.DINNER}>Dinner</option>
              </select>
            </div>
            <Button onClick={fetchPass} className="w-full" disabled={loading}>
              {loading ? "Checking pass..." : "Load / Refresh Pass"}
            </Button>

            {error && <Alert variant="warning">{error}</Alert>}

            {passData && (
              <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-emerald-500/60 bg-white p-5 shadow-sm">
                <div className="flex w-full items-center justify-between text-xs">
                  <Badge variant={passData.pass.status === "SERVED" ? "secondary" : "success"}>
                    {passData.pass.status}
                  </Badge>
                  <span className="font-mono text-muted-foreground">Rotates in {secondsLeft}s</span>
                </div>

                {/* Moving anti-screenshot progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-1000"
                    style={{ width: `${(secondsLeft / 30) * 100}%` }}
                  />
                </div>

                {qrImageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrImageUrl}
                    alt="Rotating one-time meal QR code"
                    className="h-60 w-60 rounded-lg border p-1 animate-pulse"
                    style={{ animationDuration: "4s" }}
                  />
                )}

                <p className="font-mono text-xs text-foreground">{liveClock}</p>
                <p className="text-[11px] text-center text-muted-foreground">
                  No personal data is stored inside this QR code. Show this live screen at the
                  counter.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </StudentShell>
  );
}
