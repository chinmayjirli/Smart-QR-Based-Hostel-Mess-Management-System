"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoAdmin, setDemoAdmin] = useState<{ email: string; password: string } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("expired") === "1") {
        setInfo("Your admin session expired. Please sign in again.");
      }
    }
    fetch("/api/public/demo-info")
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            demoMode?: boolean;
            accounts?: Array<{ role: string; email: string; password: string }>;
          } | null
        ) => {
          if (data?.demoMode && Array.isArray(data.accounts)) {
            const adm = data.accounts.find((a) => a.role === "ADMIN");
            if (adm) setDemoAdmin({ email: adm.email, password: adm.password });
          }
        }
      )
      .catch(() => undefined);
  }, []);

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, portal: "ADMIN" }),
      });
      const json = (await res.json()) as {
        requiresOtp?: boolean;
        challengeToken?: string;
        role?: string;
        message?: string;
        error?: { message: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Invalid credentials.");
        return;
      }
      if (json.role !== "ADMIN") {
        setError("This portal is for administrators only.");
        return;
      }
      setChallengeToken(json.challengeToken ?? null);
      setInfo(json.message ?? "Admin OTP sent to your email.");
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: otpCode, rememberDevice: false }),
      });
      const json = (await res.json()) as {
        role?: string;
        redirectTo?: string;
        error?: { message: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "OTP verification failed.");
        return;
      }
      if (json.role !== "ADMIN") {
        setError("This portal is for administrators only.");
        return;
      }
      clearAllAccountOfflineData();
      window.location.assign(json.redirectTo === "/admin" ? "/admin" : "/admin");
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell subtitle="Admin Command Center" navLinks={[{ href: "/", label: "Home" }]}>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Card>
          <CardHeader>
            <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-light-primary-soft px-2.5 py-1 text-xs font-semibold text-light-on-primary-soft">
              <ShieldCheck className="h-3.5 w-3.5" />
              Staff Access
            </div>
            <CardTitle className="text-xl">Admin Login</CardTitle>
            <CardDescription>Email OTP is required on every administrator sign-in.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            {info && <Alert variant="success">{info}</Alert>}

            {!challengeToken ? (
              <form onSubmit={handlePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="adminEmail">Admin Email</Label>
                  <Input
                    id="adminEmail"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="adminPassword">Password</Label>
                  <PasswordInput
                    id="adminPassword"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Checking..." : "Send Login OTP"}
                </Button>
                <div className="flex items-center justify-between text-xs">
                  {demoAdmin ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(demoAdmin.email);
                        setPassword(demoAdmin.password);
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-light-primary hover:underline"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Fill Demo Admin
                    </button>
                  ) : (
                    <span />
                  )}
                  <Link
                    href="/reset-password"
                    className="font-semibold text-light-primary hover:underline"
                  >
                    Reset password
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="adminOtp">6-Digit Admin OTP</Label>
                  <Input
                    id="adminOtp"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="font-mono tracking-widest"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Verifying..." : "Sign in to Admin Portal"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
