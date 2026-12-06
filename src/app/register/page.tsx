"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { PlanType } from "@prisma/client";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { Alert } from "@/components/ui/alert";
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

function maskEmailAddress(email: string): string {
  const raw = email.trim();
  const atIdx = raw.indexOf("@");
  return atIdx > 2 ? `${raw.slice(0, 2)}***${raw.slice(atIdx)}` : raw;
}

export default function RegisterPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [otpCode, setOtpCode] = useState("");
  const [otpFocused, setOtpFocused] = useState(false);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);
  const [otpVerified, setOtpVerified] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [submitting, setSubmitting] = useState(false);
  const [transitionToast, setTransitionToast] = useState<string | null>(null);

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

  useEffect(() => {
    if (step !== 2 || secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, secondsLeft]);

  const handleTurnstile = useCallback(
    (token: string) => {
      setValue("turnstileToken", token, { shouldValidate: true });
    },
    [setValue]
  );

  const navigateWithToast = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    label: string
  ) => {
    e.preventDefault();
    setTransitionToast(label);
    setTimeout(() => {
      router.push(href);
    }, 180);
  };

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
      setSecondsLeft(60);
      setStep(2);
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
      setOtpVerified(true);
      setTransitionToast("Submitting Registration...");
      router.push("/dashboard");
    } catch {
      setServerError("Network error while verifying OTP.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!registeredEmail || secondsLeft > 0) return;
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
    setSecondsLeft(60);
    setOtpMessage(json.message ?? "A new OTP has been sent.");
  };

  const formattedCountdown = `00:${secondsLeft < 10 ? `0${secondsLeft}` : String(secondsLeft)}`;

  return (
    <div
      id="messmate-root"
      className={`relative overflow-hidden min-h-screen flex flex-col justify-between max-w-md mx-auto bg-light-surface border-x border-light-outline-variant lg:max-w-none lg:mx-0 lg:border-x-0 ${
        transitionToast ? "page-transitioning" : ""
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/register-mobile-bg.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-80 lg:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/register-desktop-bg.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none hidden lg:block absolute inset-0 w-full h-full object-cover opacity-80"
      />

      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-light-surface/80 via-light-surface/55 to-light-surface/70"
        aria-hidden="true"
      />

      <div
        className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[5]"
        aria-hidden="true"
      >
        <svg
          className="mm-float-a absolute -top-4 right-2 w-28 h-28 lg:top-12 lg:right-8 lg:w-36 lg:h-36 text-light-primary opacity-[0.14]"
          viewBox="0 0 120 120"
          fill="none"
        >
          <path
            className="mm-steam-1"
            d="M44 42 C41 34, 47 28, 44 20"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            className="mm-steam-2"
            d="M60 38 C57 30, 63 24, 60 16"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            className="mm-steam-3"
            d="M76 42 C73 34, 79 28, 76 20"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M28 76 C28 56, 42 46, 60 46 C78 46, 92 56, 92 76 Z"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <line
            x1="22"
            y1="76"
            x2="98"
            y2="76"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
        <svg
          className="mm-float-b absolute bottom-20 -left-6 w-32 h-32 lg:bottom-10 lg:left-8 lg:w-40 lg:h-40 text-charcoal opacity-[0.09]"
          viewBox="0 0 120 120"
          fill="none"
        >
          <circle
            className="mm-orbit"
            cx="60"
            cy="60"
            r="46"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="6 6"
          />
          <circle cx="60" cy="60" r="30" stroke="currentColor" strokeWidth="2" />
          <path
            d="M50 44 V76 M50 44 C46 44, 46 54, 50 54 M70 44 V76 M66 44 V53 C66 56, 74 56, 74 53 V44"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Top Accent Bar */}
      <div className="relative z-10 h-1 w-full bg-light-primary-container" aria-hidden="true" />

      <div className="relative z-10 flex-1 flex flex-col justify-between max-w-6xl w-full mx-auto px-gutter-md lg:px-gutter-xl py-gutter-lg gap-gutter-lg lg:gap-gutter-xl">
        {/* Top Brand Header */}
        <header className="flex flex-wrap items-center justify-between gap-gutter-xs lg:gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <div className="w-9 h-9 lg:w-10 lg:h-10 rounded bg-light-primary-container flex items-center justify-center text-light-on-primary-container shadow-sm shrink-0">
              <span
                className="material-symbols-outlined text-headline-sm lg:text-headline-md"
                aria-hidden="true"
              >
                restaurant
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <span
                data-design-text-token="headline-sm"
                className="font-headline text-headline-sm text-light-on-surface leading-none mm-brand-settle"
              >
                MessMate
              </span>
              <span
                data-design-text-token="label-md"
                className="font-label text-label-md text-light-on-surface"
              >
                Hostel Mess Management
              </span>
            </div>
          </div>

          <div className="flex items-center gap-gutter-xs lg:gap-gutter-sm shrink-0">
            <Link
              href="/"
              id="btn-back-welcome"
              onClick={(e) => navigateWithToast(e, "/", "Returning to Welcome...")}
              data-component-id="button-secondary"
              data-component-type="button"
              data-component-variant="secondary"
              className="inline-flex items-center gap-gutter-xs px-3 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md lg:text-label-lg shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary"
            >
              <span
                className="material-symbols-outlined text-body-md text-light-on-surface-variant"
                aria-hidden="true"
              >
                arrow_back
              </span>
              <span data-design-text-token="label-md" className="lg:hidden">
                Welcome
              </span>
              <span data-design-text-token="label-lg" className="hidden lg:inline">
                Back to Welcome
              </span>
            </Link>

            <Link
              href="/login"
              id="btn-header-signin"
              onClick={(e) => navigateWithToast(e, "/login", "Opening Login...")}
              data-component-id="button-header-signin"
              data-component-type="button"
              data-component-variant="secondary"
              className="hidden lg:inline-flex items-center justify-center px-gutter-md py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-lg shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary"
            >
              <span data-design-text-token="label-lg">Sign in</span>
            </Link>
          </div>
        </header>

        {/* Main Registration & OTP Flow */}
        <main className="flex flex-col lg:items-center gap-gutter-md lg:gap-gutter-xl">
          {/* Title & Step Progress */}
          <section className="max-w-2xl w-full lg:mx-auto flex flex-col lg:items-center lg:text-center gap-gutter-xs lg:gap-gutter-sm">
            <h1
              key={step}
              data-component-id="typography-display"
              data-component-type="typography"
              data-component-variant="display"
              data-design-text-token="display-lg"
              className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance"
            >
              {step === 2 ? (
                <>
                  <span className="mm-word" style={{ ["--mm-i" as string]: 0 }}>
                    Verify
                  </span>{" "}
                  <span className="mm-word" style={{ ["--mm-i" as string]: 1 }}>
                    Student
                  </span>{" "}
                  <span className="mm-word-accent-stagger" style={{ ["--mm-i" as string]: 2 }}>
                    Email
                  </span>
                </>
              ) : (
                <>
                  <span className="mm-word" style={{ ["--mm-i" as string]: 0 }}>
                    Student
                  </span>{" "}
                  <span className="mm-word-accent-stagger" style={{ ["--mm-i" as string]: 1 }}>
                    Registration
                  </span>
                </>
              )}
            </h1>
            <p
              data-design-text-token="body-lg"
              className="font-body text-body-md lg:text-body-lg text-light-on-surface max-w-prose text-pretty mm-subtitle-glide"
            >
              {step === 2
                ? "Enter the 6-digit verification code sent to your hostel student email address."
                : "Verify your hostel details and student email to activate your MessMate QR pass."}
            </p>
          </section>

          {/* Centered Registration & OTP Container */}
          <section className="w-full max-w-2xl mx-auto flex flex-col gap-gutter-md">
            {/* Step Switcher & Progress Bar */}
            <div className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-sm shadow-sm flex flex-col gap-gutter-xs">
              <div className="grid grid-cols-2 gap-gutter-xs">
                <button
                  id="tab-step-1"
                  type="button"
                  onClick={() => setStep(1)}
                  className={`flex items-center justify-center gap-gutter-xs px-gutter-sm py-1.5 lg:py-2 rounded font-label text-label-md transition duration-state-change ease-state-change ${
                    step === 1
                      ? "bg-light-primary-soft text-light-on-primary-soft"
                      : "bg-light-surface-subtle text-light-on-surface-variant"
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-body-md ${
                      step === 2 ? "text-light-success" : ""
                    }`}
                    aria-hidden="true"
                  >
                    {step === 2 ? "check_circle" : "badge"}
                  </span>
                  <span className="lg:hidden">1. Details</span>
                  <span className="hidden lg:inline">1. Student Details</span>
                </button>
                <button
                  id="tab-step-2"
                  type="button"
                  onClick={() => {
                    if (registeredEmail) setStep(2);
                  }}
                  className={`flex items-center justify-center gap-gutter-xs px-gutter-sm py-1.5 lg:py-2 rounded font-label text-label-md transition duration-state-change ease-state-change ${
                    step === 2
                      ? "bg-light-primary-soft text-light-on-primary-soft"
                      : "bg-light-surface-subtle text-light-on-surface-variant"
                  }`}
                >
                  <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                    mail
                  </span>
                  <span>2. Verify OTP</span>
                </button>
              </div>
              <div
                className="w-full h-1 rounded-full bg-light-surface-container overflow-hidden"
                aria-hidden="true"
              >
                <div
                  id="step-progress-bar"
                  className="h-full w-1/2 rounded-full bg-light-primary-container transition-transform duration-state-change ease-state-change"
                  style={{ transform: step === 1 ? "translateX(0%)" : "translateX(100%)" }}
                />
              </div>
            </div>

            {serverError && <Alert variant="destructive">{serverError}</Alert>}

            {/* Step 1: Student Details Card */}
            {step === 1 && (
              <article
                id="panel-step-1"
                data-component-id="card-elevated"
                data-component-type="card"
                data-component-variant="elevated"
                className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md animate-surface-enter"
              >
                <form
                  id="registration-form"
                  onSubmit={handleSubmit(onSubmit)}
                  className="flex flex-col gap-gutter-sm lg:gap-gutter-md"
                  noValidate
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm lg:gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="name"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Full Name
                      </label>
                      <input
                        id="name"
                        type="text"
                        placeholder="Aarav Sharma"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("name")}
                      />
                      {errors.name && (
                        <p className="text-xs text-light-error">{errors.name.message}</p>
                      )}
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="usn"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        College USN (Unique)
                      </label>
                      <input
                        id="usn"
                        type="text"
                        placeholder="1MS23CS001"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-mono text-mono-md tabular-nums focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("usn")}
                      />
                      {errors.usn && (
                        <p className="text-xs text-light-error">{errors.usn.message}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm lg:gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="roomNumber"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Hostel Room Number
                      </label>
                      <input
                        id="roomNumber"
                        type="text"
                        placeholder="Block B – 214"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("roomNumber")}
                      />
                      {errors.roomNumber && (
                        <p className="text-xs text-light-error">{errors.roomNumber.message}</p>
                      )}
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="phone"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Phone Number
                      </label>
                      <input
                        id="phone"
                        type="tel"
                        placeholder="9876543210"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-mono text-mono-md tabular-nums focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("phone")}
                      />
                      {errors.phone && (
                        <p className="text-xs text-light-error">{errors.phone.message}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm lg:gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="email"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Your Email Address
                      </label>
                      <input
                        id="email"
                        type="email"
                        placeholder="name@hostel.edu.in"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("email")}
                      />
                      {errors.email && (
                        <p className="text-xs text-light-error">{errors.email.message}</p>
                      )}
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="confirmEmail"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Re-enter Email Address
                      </label>
                      <input
                        id="confirmEmail"
                        type="email"
                        placeholder="name@hostel.edu.in"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("confirmEmail")}
                      />
                      {errors.confirmEmail && (
                        <p className="text-xs text-light-error">{errors.confirmEmail.message}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm lg:gap-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="password"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Password (min 8 chars)
                      </label>
                      <input
                        id="password"
                        type="password"
                        placeholder="Minimum 8 characters"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                        {...register("password")}
                      />
                      {errors.password && (
                        <p className="text-xs text-light-error">{errors.password.message}</p>
                      )}
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <label
                        htmlFor="preferredPlanType"
                        data-design-text-token="label-md"
                        className="font-label text-label-md text-light-on-surface"
                      >
                        Meal Plan
                      </label>
                      <select
                        id="preferredPlanType"
                        className="w-full px-3 py-2.5 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus:ring-1 focus:ring-light-primary"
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

                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="photo"
                      data-design-text-token="label-md"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      Passport / Student ID Photo (Required, max 5 MB)
                    </label>
                    <input
                      id="photo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface-subtle border border-light-outline text-light-on-surface font-body text-body-md file:mr-3 file:rounded file:border-0 file:bg-light-primary-soft file:px-3 file:py-1 file:font-label file:text-label-md file:text-light-on-primary-soft"
                    />
                  </div>

                  <div className="rounded bg-light-surface-subtle border border-light-outline-variant p-3 text-xs text-light-on-surface-variant">
                    <label className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-light-outline text-light-primary focus:ring-light-primary"
                        {...register("consentAccepted")}
                      />
                      <span>
                        <strong className="text-light-on-surface">
                          Personal Data Consent Notice:
                        </strong>{" "}
                        I consent to the Hostel Mess storing my name, USN, room number, encrypted
                        phone number, email, and photo solely for mess membership approval and QR
                        pass verification.
                      </span>
                    </label>
                    {errors.consentAccepted && (
                      <p className="mt-1 text-xs text-light-error">
                        {errors.consentAccepted.message}
                      </p>
                    )}
                  </div>

                  <TurnstileWidget onVerify={handleTurnstile} />
                  {errors.turnstileToken && (
                    <p className="text-xs text-light-error">{errors.turnstileToken.message}</p>
                  )}

                  <button
                    id="btn-send-otp"
                    data-component-id="button-with-icon"
                    data-component-type="button"
                    data-component-variant="with-icon"
                    type="submit"
                    disabled={submitting}
                    className="group w-full mt-1 inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
                  >
                    <span data-design-text-token="label-lg">
                      {submitting ? "Submitting..." : "Register & Send Email OTP"}
                    </span>
                    <span
                      className="material-symbols-outlined text-body-lg transition-transform duration-press-feedback group-hover:translate-x-0.5"
                      aria-hidden="true"
                    >
                      arrow_forward
                    </span>
                  </button>

                  <div className="text-center pt-1">
                    <Link
                      href="/login"
                      className="font-label text-label-md text-light-primary hover:underline"
                    >
                      Already registered? Sign in
                    </Link>
                  </div>
                </form>
              </article>
            )}

            {/* Step 2: OTP Verification Card */}
            {step === 2 && registeredEmail && (
              <article
                id="panel-step-2"
                data-component-id="card-elevated"
                data-component-type="card"
                data-component-variant="elevated"
                className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md animate-surface-enter"
              >
                <div className="flex items-start justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                  <div className="flex flex-col gap-gutter-xs">
                    <h2
                      data-design-text-token="headline-sm"
                      className="font-headline text-headline-sm text-light-on-surface mm-headline-slide"
                    >
                      Enter 6-Digit Email OTP
                    </h2>
                    <p
                      data-design-text-token="body-md"
                      className="font-body text-body-md text-light-on-surface-variant"
                    >
                      Sent to{" "}
                      <span
                        id="masked-email"
                        className="font-mono text-mono-md text-light-on-surface"
                      >
                        {maskEmailAddress(registeredEmail)}
                      </span>
                    </p>
                  </div>
                  <button
                    id="btn-edit-email"
                    type="button"
                    onClick={() => setStep(1)}
                    data-design-text-token="label-md"
                    className="font-label text-label-md text-light-primary hover:underline shrink-0"
                  >
                    <span className="lg:hidden">Edit</span>
                    <span className="hidden lg:inline">Edit Email</span>
                  </button>
                </div>

                {otpMessage && <Alert variant="success">{otpMessage}</Alert>}

                <form onSubmit={handleVerifyOtp} className="flex flex-col gap-gutter-md">
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="otpCode"
                      className="font-label text-label-md text-light-on-surface-variant"
                    >
                      6-Digit Email OTP ({registeredEmail})
                    </label>
                    <div className="relative max-w-sm">
                      <div
                        className="grid grid-cols-6 gap-gutter-xs lg:gap-gutter-sm pointer-events-none"
                        aria-hidden="true"
                      >
                        {[0, 1, 2, 3, 4, 5].map((idx) => {
                          const ch = otpCode[idx] ?? "";
                          const isActive = otpFocused && Math.min(otpCode.length, 5) === idx;
                          return (
                            <div
                              key={idx}
                              className={`w-full py-2.5 lg:py-3 text-center rounded font-mono text-mono-md text-light-on-surface tabular-nums border transition ${
                                isActive
                                  ? "bg-light-surface border-light-primary ring-1 ring-light-primary"
                                  : "bg-light-surface-subtle border-light-outline"
                              }`}
                            >
                              {ch || "\u00A0"}
                            </div>
                          );
                        })}
                      </div>
                      <input
                        id="otpCode"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onFocus={() => setOtpFocused(true)}
                        onBlur={() => setOtpFocused(false)}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        required
                        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent border-0 outline-none focus:ring-0"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span
                      id="otp-timer-text"
                      data-design-text-token="label-md"
                      className="font-label text-label-md text-light-on-surface-variant tabular-nums"
                    >
                      {secondsLeft > 0 ? (
                        <>
                          Resend code in{" "}
                          <span
                            id="otp-countdown"
                            className="font-mono text-mono-md text-light-on-surface"
                          >
                            {formattedCountdown}
                          </span>
                        </>
                      ) : (
                        "Didn't receive the code?"
                      )}
                    </span>
                    <button
                      id="btn-resend-otp"
                      type="button"
                      disabled={secondsLeft > 0}
                      onClick={handleResendOtp}
                      data-design-text-token="label-md"
                      className={
                        secondsLeft > 0
                          ? "font-label text-label-md text-light-on-surface-variant opacity-50 cursor-not-allowed transition duration-press-feedback"
                          : "font-label text-label-md text-light-primary hover:underline cursor-pointer transition duration-press-feedback"
                      }
                    >
                      Resend OTP
                    </button>
                  </div>

                  {otpVerified && (
                    <div
                      id="otp-verified-banner"
                      className="flex items-center gap-gutter-xs px-3 py-2 lg:py-2.5 rounded bg-light-success-container text-light-on-success-container font-label text-label-md"
                    >
                      <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                        check_circle
                      </span>
                      <span data-design-text-token="label-md">
                        OTP verified — submitting registration to Hostel Warden
                      </span>
                    </div>
                  )}

                  <button
                    id="btn-verify-otp"
                    data-component-id="button-with-icon"
                    data-component-type="button"
                    data-component-variant="with-icon"
                    type="submit"
                    disabled={submitting}
                    className="group w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
                  >
                    <span data-design-text-token="label-lg">
                      {submitting ? "Verifying..." : "Verify Email & Continue"}
                    </span>
                    <span className="material-symbols-outlined text-body-lg" aria-hidden="true">
                      verified_user
                    </span>
                  </button>
                </form>
              </article>
            )}
          </section>
        </main>

        {/* Footer */}
        <footer className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <span
            data-design-text-token="label-md"
            className="font-label text-label-md text-light-on-surface"
          >
            MessMate Hostel Portal
          </span>
        </footer>
      </div>

      {transitionToast && (
        <div
          id="nav-transition-toast"
          role="status"
          className="fixed bottom-4 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-gutter-xs px-4 py-2 rounded-full bg-charcoal text-light-on-primary font-label text-label-md shadow-md animate-surface-enter"
        >
          <span
            className="material-symbols-outlined text-body-md animate-spin-icon"
            aria-hidden="true"
          >
            progress_activity
          </span>
          <span>{transitionToast}</span>
        </div>
      )}
    </div>
  );
}
