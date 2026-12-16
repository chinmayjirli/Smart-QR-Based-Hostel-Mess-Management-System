"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";

function resolveSafePostLoginTarget(payload: {
  role?: string;
  approvalStatus?: string | null;
  redirectTo?: string;
}): "/admin" | "/dashboard" | "/pending" {
  if (payload.role === "ADMIN") return "/admin";
  if (payload.redirectTo === "/dashboard" || payload.approvalStatus === "APPROVED") {
    return "/dashboard";
  }
  return "/pending";
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [rememberDevice, setRememberDevice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("expired") === "1") {
        setInfo("Your session expired. Please sign in again.");
      }
    }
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
        redirectTo?: string;
        message?: string;
        error?: { message: string };
      };

      if (!res.ok) {
        setError(json.error?.message ?? "Invalid email or password.");
        return;
      }

      if (!json.requiresOtp) {
        clearAllAccountOfflineData();
        window.location.assign(resolveSafePostLoginTarget(json));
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
        redirectTo?: string;
        error?: { message: string };
      };

      if (!res.ok) {
        setError(json.error?.message ?? "OTP verification failed.");
        return;
      }

      clearAllAccountOfflineData();
      window.location.assign(resolveSafePostLoginTarget(json));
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
      </div>
    </AppShell>
  );
}
