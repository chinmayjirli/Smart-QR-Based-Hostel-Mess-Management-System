"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";

interface DemoAccount {
  role: string;
  label: string;
  email: string;
  password: string;
  tag: string;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("expired") === "1") {
        setInfo("Your session expired. Please sign in again.");
      }
    }
    fetch("/api/public/demo-info")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { demoMode?: boolean; accounts?: DemoAccount[] } | null) => {
        if (data?.demoMode && Array.isArray(data.accounts)) {
          setDemoAccounts(data.accounts);
        }
      })
      .catch(() => undefined);
  }, []);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = (await res.json()) as {
        requiresOtp?: boolean;
        challengeToken?: string;
        role?: string;
        approvalStatus?: string | null;
        message?: string;
        error?: { message: string };
      };

      if (!res.ok) {
        setError(json.error?.message ?? "Invalid email or password.");
        return;
      }

      if (!json.requiresOtp) {
        clearAllAccountOfflineData();
        if (json.role === "ADMIN") {
          router.push("/admin");
        } else {
          router.push(json.approvalStatus === "APPROVED" ? "/dashboard" : "/pending");
        }
        return;
      }

      setChallengeToken(json.challengeToken ?? null);
      setInfo(json.message ?? "Enter the 6-digit OTP sent to your email.");
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeToken,
          code: otpCode,
          rememberDevice,
        }),
      });
      const json = (await res.json()) as {
        role?: string;
        approvalStatus?: string | null;
        error?: { message: string };
      };

      if (!res.ok) {
        setError(json.error?.message ?? "OTP verification failed.");
        return;
      }

      clearAllAccountOfflineData();
      if (json.role === "ADMIN") {
        router.push("/admin");
      } else {
        router.push(json.approvalStatus === "APPROVED" ? "/dashboard" : "/pending");
      }
    } catch {
      setError("Network error while verifying OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!challengeToken) return;
    setError(null);
    const res = await fetch("/api/auth/otp/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, purpose: "LOGIN", challengeToken }),
    });
    const json = (await res.json()) as { message?: string; error?: { message: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Could not resend OTP.");
      return;
    }
    setInfo(json.message ?? "New OTP sent.");
  };

  return (
    <AppShell
      navLinks={[
        { href: "/", label: "Home" },
        { href: "/register", label: "Register" },
      ]}
    >
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Sign In</CardTitle>
            <CardDescription>
              Sign in with your email, password, and OTP (students can trust a browser for 30 days).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {error && (
              <Alert variant="destructive" className="mb-4">
                {error}
              </Alert>
            )}
            {info && (
              <Alert variant="success" className="mb-4">
                {info}
              </Alert>
            )}

            {!challengeToken ? (
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <PasswordInput
                    id="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Signing in..." : "Continue"}
                </Button>
                <div className="flex items-center justify-between text-xs text-light-on-surface-variant">
                  <Link
                    href="/reset-password"
                    className="font-semibold text-light-primary hover:underline"
                  >
                    Forgot password?
                  </Link>
                  <Link
                    href="/register"
                    className="font-semibold text-light-primary hover:underline"
                  >
                    New student? Register
                  </Link>
                </div>
              </form>
            ) : (
              <form onSubmit={handleOtpSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="otp">6-Digit Email OTP</Label>
                  <Input
                    id="otp"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="font-mono tracking-widest"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-light-on-surface-variant">
                  <input
                    type="checkbox"
                    checked={rememberDevice}
                    onChange={(e) => setRememberDevice(e.target.checked)}
                  />
                  <span>Trust this device for 30 days (students only)</span>
                </label>
                <div className="flex gap-2">
                  <Button type="submit" className="flex-1" disabled={loading}>
                    {loading ? "Verifying..." : "Verify OTP & Login"}
                  </Button>
                  <Button type="button" variant="outline" onClick={handleResend}>
                    Resend
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        {demoAccounts.length > 0 && !challengeToken && (
          <Card className="border-light-primary/25 bg-light-primary-soft/50">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm text-light-on-primary-soft">
                <Sparkles className="h-4 w-4" />
                One-Click Demo Accounts
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1.5">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.password);
                  }}
                  className="flex items-center justify-between rounded-lg border border-light-outline-variant bg-light-surface px-3 py-2 text-left text-xs transition hover:bg-light-surface-container-low"
                >
                  <span className="font-semibold text-light-on-surface">{acc.label}</span>
                  <span className="rounded-full bg-light-secondary-container px-2 py-0.5 text-[11px] font-semibold text-light-on-surface-variant">
                    {acc.tag}
                  </span>
                </button>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
