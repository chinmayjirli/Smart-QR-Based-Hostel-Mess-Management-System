"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatIstDateTime } from "@/lib/time/ist";

interface DemoOtpEntry {
  id: string;
  email: string;
  purpose: string;
  code: string;
  createdAt: string;
  expiresAt: string;
  consumed: boolean;
}

export function DemoOtpCard() {
  const [otps, setOtps] = useState<DemoOtpEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);

  const loadOtps = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/demo-otps", { cache: "no-store" });
      if (res.status === 404) {
        setAvailable(false);
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as { otps?: DemoOtpEntry[] };
      setOtps(json.otps ?? []);
    } catch {
      // ignore transient error in helper
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    void loadOtps();
    const onRefresh = () => {
      void loadOtps();
    };
    window.addEventListener("messmate:admin-queue-refresh", onRefresh);
    return () => window.removeEventListener("messmate:admin-queue-refresh", onRefresh);
  }, [loadOtps]);

  if (process.env.NODE_ENV === "production" || !available) {
    return null;
  }

  return (
    <Card
      data-testid="demo-otp-helper"
      className="border-light-warning/40 bg-light-surface shadow-sm"
    >
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 font-headline text-sm">
            <KeyRound className="h-4 w-4 text-light-warning" />
            Demo OTP Helper (Latest 5)
          </CardTitle>
          <CardDescription className="text-xs">
            Visible only in non-production DEMO_MODE so slow email never stalls a live walkthrough.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadOtps()}
          disabled={loading}
          className="h-8 gap-1.5 text-xs"
        >
          <RefreshCw className="h-3 w-3" />
          Refresh OTPs
        </Button>
      </CardHeader>
      <CardContent>
        {otps.length === 0 ? (
          <p className="text-xs text-light-on-surface-variant">
            No demo OTP codes issued yet in this session.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {otps.map((o) => (
              <div
                key={o.id}
                className="rounded border border-light-outline-variant bg-light-surface-subtle p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-base font-bold text-light-primary tabular-nums">
                    {o.code}
                  </span>
                  <Badge variant={o.consumed ? "outline" : "warning"}>
                    {o.consumed ? "Used" : o.purpose}
                  </Badge>
                </div>
                <p className="mt-1 truncate font-medium text-light-on-surface" title={o.email}>
                  {o.email}
                </p>
                <p className="mt-0.5 text-[11px] text-light-on-surface-variant tabular-nums">
                  {formatIstDateTime(new Date(o.createdAt))}
                </p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
