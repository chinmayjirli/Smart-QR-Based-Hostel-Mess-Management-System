"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { PlanType } from "@prisma/client";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { AppShell } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money/paise";
import { registerFieldsSchema } from "@/lib/validation/auth";

type RegisterFormValues = z.infer<typeof registerFieldsSchema>;

interface PlanOption {
  id: string;
  type: PlanType;
  name: string;
  durationDays: number;
  feePaise: number;
  graceDays: number;
}

export default function RegisterPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpMessage, setOtpMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFieldsSchema),
    defaultValues: {
      preferredPlanType: PlanType.MONTHLY,
      consentAccepted: undefined,
      turnstileToken: "",
    },
  });

  useEffect(() => {
    fetch("/api/plans")
      .then((res) => res.json())
      .then((data: { plans?: PlanOption[] }) => {
        if (data.plans) setPlans(data.plans);
      })
      .catch(() => undefined);
  }, []);

  const handleTurnstile = useCallback(
    (token: string) => {
      setValue("turnstileToken", token, { shouldValidate: true });
    },
    [setValue]
  );

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    if (!photoFile) {
      setServerError("Please upload your passport/ID photo (JPEG, PNG, or WebP).");
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.set("name", values.name);
      formData.set("usn", values.usn);
      formData.set("roomNumber", values.roomNumber);
      formData.set("phone", values.phone);
      formData.set("email", values.email);
      formData.set("confirmEmail", values.confirmEmail);
      formData.set("password", values.password);
      formData.set("preferredPlanType", values.preferredPlanType);
      formData.set("consentAccepted", String(values.consentAccepted));
      formData.set("turnstileToken", values.turnstileToken);
      formData.set("photo", photoFile);

      const res = await fetch("/api/auth/register", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        email?: string;
        message?: string;
        error?: { message: string };
      };

      if (!res.ok) {
        setServerError(json.error?.message ?? "Registration failed.");
        return;
      }

      setRegisteredEmail(json.email ?? values.email);
      setOtpMessage(json.message ?? "Enter the 6-digit OTP sent to your email.");
    } catch {
      setServerError("Network error while submitting registration.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registeredEmail) return;
    setServerError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: registeredEmail, code: otpCode }),
      });
      const json = (await res.json()) as { verified?: boolean; error?: { message: string } };
      if (!res.ok) {
        setServerError(json.error?.message ?? "OTP verification failed.");
        return;
      }
      router.push("/dashboard");
    } catch {
      setServerError("Network error while verifying OTP.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!registeredEmail) return;
    setServerError(null);
    const res = await fetch("/api/auth/otp/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: registeredEmail, purpose: "REGISTRATION" }),
    });
    const json = (await res.json()) as { message?: string; error?: { message: string } };
    if (!res.ok) {
      setServerError(json.error?.message ?? "Could not resend OTP.");
      return;
    }
    setOtpMessage(json.message ?? "A new OTP has been sent.");
  };

  return (
    <AppShell
      navLinks={[
        { href: "/", label: "Home" },
        { href: "/login", label: "Login" },
      ]}
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <div className="text-center">
          <div className="mx-auto mb-2 inline-flex items-center gap-2 rounded-full bg-light-primary-soft px-3 py-1 text-xs font-semibold text-light-on-primary-soft">
            {registeredEmail ? "Step 2 of 2 · Email Verification" : "Step 1 of 2 · Student Details"}
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-light-on-surface sm:text-3xl">
            Student Registration
          </h1>
          <p className="mt-1 text-sm text-light-on-surface-variant">
            Verify your hostel details and student email to activate your MessMate QR pass.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              {registeredEmail ? "Verify Your Email OTP" : "Hostel & Account Information"}
            </CardTitle>
            <CardDescription>
              Register once with your college USN and your own personal email address.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {serverError && (
              <Alert variant="destructive" className="mb-4">
                {serverError}
              </Alert>
            )}

            {registeredEmail ? (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                {otpMessage && <Alert variant="success">{otpMessage}</Alert>}
                <div className="space-y-2">
                  <Label htmlFor="otpCode">6-Digit Email OTP ({registeredEmail})</Label>
                  <Input
                    id="otpCode"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    required
                  />
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Verifying..." : "Verify Email & Continue"}
                  </Button>
                  <Button type="button" variant="outline" onClick={handleResendOtp}>
                    Resend OTP (60s cooldown)
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="name">Full Name</Label>
                    <Input id="name" placeholder="Aarav Sharma" {...register("name")} />
                    {errors.name && (
                      <p className="text-xs text-destructive">{errors.name.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="usn">College USN (Unique)</Label>
                    <Input id="usn" placeholder="1MS23CS001" {...register("usn")} />
                    {errors.usn && <p className="text-xs text-destructive">{errors.usn.message}</p>}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="roomNumber">Hostel Room Number</Label>
                    <Input id="roomNumber" placeholder="B-204" {...register("roomNumber")} />
                    {errors.roomNumber && (
                      <p className="text-xs text-destructive">{errors.roomNumber.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="phone">Phone Number (Encrypted at rest)</Label>
                    <Input id="phone" placeholder="9876543210" {...register("phone")} />
                    {errors.phone && (
                      <p className="text-xs text-destructive">{errors.phone.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Your Email Address</Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="student@gmail.com"
                      {...register("email")}
                    />
                    {errors.email && (
                      <p className="text-xs text-destructive">{errors.email.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirmEmail">Re-enter Email Address</Label>
                    <Input
                      id="confirmEmail"
                      type="email"
                      placeholder="student@gmail.com"
                      {...register("confirmEmail")}
                    />
                    {errors.confirmEmail && (
                      <p className="text-xs text-destructive">{errors.confirmEmail.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="password">Password (min 8 chars)</Label>
                    <Input id="password" type="password" {...register("password")} />
                    {errors.password && (
                      <p className="text-xs text-destructive">{errors.password.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="preferredPlanType">Preferred Mess Plan</Label>
                    <select
                      id="preferredPlanType"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      {...register("preferredPlanType")}
                    >
                      {plans.length > 0 ? (
                        plans.map((p) => (
                          <option key={p.id} value={p.type}>
                            {p.name} ({p.durationDays} days - {formatInr(p.feePaise)})
                          </option>
                        ))
                      ) : (
                        <>
                          <option value={PlanType.MONTHLY}>Monthly (30 days)</option>
                          <option value={PlanType.SEMESTER}>Semester</option>
                          <option value={PlanType.YEAR}>Year</option>
                        </>
                      )}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="photo">Passport / Student ID Photo (Required, max 5 MB)</Label>
                  <Input
                    id="photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    Location metadata (EXIF/GPS) is automatically stripped. Stored privately for
                    counter verification only.
                  </p>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-input"
                      {...register("consentAccepted")}
                    />
                    <span>
                      <strong>Personal Data Consent Notice:</strong> I consent to the Hostel Mess
                      storing my name, USN, room number, encrypted phone number, email, and photo
                      solely for mess membership approval, meal pass verification, and official mess
                      notifications.
                    </span>
                  </label>
                  {errors.consentAccepted && (
                    <p className="mt-1 text-xs text-destructive">
                      {errors.consentAccepted.message}
                    </p>
                  )}
                </div>

                <TurnstileWidget onVerify={handleTurnstile} />
                {errors.turnstileToken && (
                  <p className="text-xs text-destructive">{errors.turnstileToken.message}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Submitting..." : "Register & Send Email OTP"}
                  </Button>
                  <Link href="/login" className="text-sm text-primary hover:underline">
                    Already registered? Sign in
                  </Link>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
