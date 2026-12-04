"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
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
      const json = (await res.json()) as { role?: string; error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "OTP verification failed.");
        return;
      }
      router.push("/admin");
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppShell navLinks={[{ href: "/", label: "Home" }]}>
      <div className="mx-auto max-w-md">
        <Card>
          <CardHeader>
            <CardTitle>Admin Login</CardTitle>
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
                  <Input
                    id="adminPassword"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Checking..." : "Send Login OTP"}
                </Button>
                <div className="text-right text-xs">
                  <Link href="/reset-password" className="text-primary hover:underline">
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
