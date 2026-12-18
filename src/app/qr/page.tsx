"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MealType } from "@prisma/client";
import { AnimatePresence, motion } from "motion/react";
import QRCode from "qrcode";
import { StudentShell } from "@/components/layout/student-shell";
import { MM_EASE, MM_SPRING } from "@/components/motion/student-motion";
import { RealtimeBridge } from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import {
  QR_STATUS_META,
  type IssuedQrPassPayload,
  type StudentDailyQrAvailabilityPayload,
  formatCutoffCountdown,
} from "@/lib/qr/availability";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";
import { formatIstDateTime, getDefaultQrMealTarget } from "@/lib/time/ist";

interface StudentBrief {
  name: string;
  messId: string | null;
  roomNumber: string;
  refundBalancePaise: number;
}

export default function StudentQrPage() {
  const [initialTarget] = useState(() => getDefaultQrMealTarget());
  const [mealDate, setMealDate] = useState(initialTarget.mealDate);
  const [mealType, setMealType] = useState<MealType>(initialTarget.mealType as MealType);
  const [queryReady, setQueryReady] = useState(false);
  const [availability, setAvailability] = useState<StudentDailyQrAvailabilityPayload | null>(null);
  const [passData, setPassData] = useState<IssuedQrPassPayload | null>(null);
  const [profile, setProfile] = useState<StudentBrief | null>(null);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [liveToken, setLiveToken] = useState<string>("");
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [serverNowMs, setServerNowMs] = useState<number>(0);
  const [liveClock, setLiveClock] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const anchorRef = useRef<{ serverMs: number; perfMs: number } | null>(null);
  const userSelectedMealRef = useRef(false);
  const autoUnlockedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qDate = params.get("date");
    const qMeal = params.get("meal");
    if (qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate)) {
      setMealDate(qDate);
    }
    if (qMeal === MealType.BREAKFAST || qMeal === MealType.LUNCH || qMeal === MealType.DINNER) {
      userSelectedMealRef.current = true;
      setMealType(qMeal);
    }
    setQueryReady(true);
  }, []);

  const getMonotonicServerNowMs = useCallback(() => {
    if (!anchorRef.current) return Date.now();
    return anchorRef.current.serverMs + Math.max(0, performance.now() - anchorRef.current.perfMs);
  }, []);

  useEffect(() => {
    fetch("/api/student/profile")
      .then((r) => {
        if (r.status === 401 || r.status === 403) {
          clearAllAccountOfflineData();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((json: StudentBrief | null) => {
        if (json) setProfile(json);
      })
      .catch(() => undefined);
  }, []);

  const fetchAvailabilityAndPass = useCallback(async () => {
    setLoading(true);
    setError(null);
    setPassData(null);
    setLiveToken("");
    setQrImageUrl(null);

    try {
      const availRes = await fetch(`/api/student/qr?date=${encodeURIComponent(mealDate)}`, {
        cache: "no-store",
      });
      if (availRes.status === 401 || availRes.status === 403) {
        clearAllAccountOfflineData();
      }
      const availJson = (await availRes.json()) as StudentDailyQrAvailabilityPayload & {
        error?: { message: string };
      };
      if (!availRes.ok) {
        setError(availJson.error?.message ?? "QR pass unavailable.");
        return;
      }

      anchorRef.current = { serverMs: availJson.serverTimeMs, perfMs: performance.now() };
      setServerNowMs(availJson.serverTimeMs);
      setAvailability(availJson);

      const resolvedMealType =
        !userSelectedMealRef.current && availJson.recommendedMealType
          ? availJson.recommendedMealType
          : mealType;

      if (resolvedMealType !== mealType) {
        setMealType(resolvedMealType);
      }

      const item = availJson.meals.find((m) => m.mealType === resolvedMealType);
      if (!item || (item.availabilityStatus !== "READY" && item.availabilityStatus !== "SERVED")) {
        return;
      }

      const res = await fetch("/api/student/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealDate, mealType: resolvedMealType }),
      });
      if (res.status === 401 || res.status === 403) {
        clearAllAccountOfflineData();
      }
      const json = (await res.json()) as IssuedQrPassPayload & { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "QR pass unavailable.");
        return;
      }
      setPassData(json);
      anchorRef.current = { serverMs: json.serverTimeMs, perfMs: performance.now() };
      setServerNowMs(json.serverTimeMs);
    } catch {
      setError(
        "Offline: rotating QR passes cannot be issued or validated without an internet connection."
      );
    } finally {
      setLoading(false);
    }
  }, [mealDate, mealType]);

  useEffect(() => {
    if (!queryReady) return;
    void fetchAvailabilityAndPass();
  }, [fetchAvailabilityAndPass, queryReady]);

  const activeItem = availability?.meals.find((m) => m.mealType === mealType) ?? null;

  useEffect(() => {
    if (!availability && !passData) return;
    let active = true;

    const tick = async () => {
      const correctedNowMs = getMonotonicServerNowMs();
      if (!active) return;
      setServerNowMs(correctedNowMs);
      setLiveClock(formatIstDateTime(new Date(correctedNowMs)));

      if (activeItem?.availabilityStatus === "BEFORE_CUTOFF") {
        const cutoffMs = new Date(activeItem.cutoffUtc).getTime();
        const key = `${activeItem.mealDate}:${activeItem.mealType}`;
        if (correctedNowMs >= cutoffMs && !autoUnlockedRef.current.has(key)) {
          autoUnlockedRef.current.add(key);
          void fetchAvailabilityAndPass();
        }
      }

      if (passData) {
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
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    activeItem,
    availability,
    fetchAvailabilityAndPass,
    getMonotonicServerNowMs,
    liveToken,
    passData,
  ]);

  const initials = profile?.name
    ? profile.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()
    : "MM";

  return (
    <StudentShell
      approved
      refundBalancePaise={profile?.refundBalancePaise}
      mobileBg="/images/backgrounds/qr-token-table.webp"
      desktopBg="/images/backgrounds/qr-token-table.webp"
      tone="data"
    >
      <RealtimeBridge
        events={[
          "qr.served",
          "meal.cancelled",
          "meal.uncancelled",
          "meal.closed",
          "meal.reopened",
          "subscription.updated",
          "student.suspended",
          "student.unsuspended",
          "settings.updated",
        ]}
        onEvent={(evt) => {
          if (evt.eventType === "student.suspended") {
            window.location.assign("/pending");
            return;
          }
          void fetchAvailabilityAndPass();
        }}
        onResync={() => void fetchAvailabilityAndPass()}
      />
      <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg">
        {/* Hero Header & Meal Switcher */}
        <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-wrap items-center justify-between gap-gutter-md animate-surface-enter">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface">
              Mess QR Pass
            </h1>
            <p className="font-body text-body-md lg:text-body-lg text-light-on-surface-variant tabular-nums">
              {mealDate} · Rotates every 30s synced to server IST clock
            </p>
          </div>

          <div className="flex w-full flex-col gap-gutter-xs sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <input
              type="date"
              aria-label="Meal date"
              className="h-10 w-full sm:w-auto rounded border border-light-outline-variant bg-light-surface px-3 font-mono text-mono-md text-light-on-surface tabular-nums"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
            />
            <div
              role="tablist"
              aria-label="Select meal for QR code"
              className="grid w-full grid-cols-3 sm:inline-flex sm:w-auto items-center gap-1 p-1 rounded-md bg-light-surface-subtle border border-light-outline-variant"
            >
              {[MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER].map((m) => {
                const selected = mealType === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      userSelectedMealRef.current = true;
                      setMealType(m);
                    }}
                    className={`relative min-h-[40px] py-1.5 px-1.5 sm:px-3 rounded font-label text-xs sm:text-label-md transition-colors duration-200 flex items-center justify-center ${
                      selected
                        ? "text-light-on-primary"
                        : "text-light-on-surface-variant hover:text-light-on-surface"
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="qr-meal-tab-pill"
                        transition={MM_SPRING}
                        className="absolute inset-0 rounded bg-light-primary shadow-sm"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 inline-flex flex-col sm:flex-row items-center gap-0.5 sm:gap-1.5 leading-tight">
                      <span>{m.charAt(0) + m.slice(1).toLowerCase()}</span>
                      {(() => {
                        const tabAvail = availability?.meals.find((item) => item.mealType === m);
                        if (!tabAvail) return null;
                        const meta = QR_STATUS_META[tabAvail.availabilityStatus];
                        return (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] sm:text-[10px] leading-none whitespace-nowrap ${
                              selected ? "bg-light-on-primary/20 text-light-on-primary" : meta.badgeClass
                            }`}
                          >
                            {meta.shortLabel}
                          </span>
                        );
                      })()}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 12-Column Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-start">
          {/* Left 7 cols: Active QR Pass */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: MM_EASE }}
            className="lg:col-span-7 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md"
          >
            <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
              <div className="flex items-center gap-gutter-sm min-w-0">
                <div className="w-10 h-10 rounded-full bg-light-primary-soft text-light-on-primary-soft flex items-center justify-center font-label text-label-lg shrink-0">
                  {initials}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-headline text-headline-sm text-light-on-surface">
                    {profile?.name ?? "Verified Student"}
                  </span>
                  <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
                    {profile?.messId ?? "MESS ID"} · Room {profile?.roomNumber ?? "—"}
                  </span>
                </div>
              </div>
              {passData && (
                <span
                  className={`inline-flex items-center gap-1.5 font-label text-label-md px-3 py-1 rounded-full shrink-0 ${
                    passData.pass.status === "SERVED"
                      ? "bg-light-surface-container text-light-on-surface"
                      : "bg-light-success-container text-light-on-success-container"
                  }`}
                >
                  {passData.pass.status !== "SERVED" && (
                    <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden="true">
                      <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-light-success" />
                    </span>
                  )}
                  <span>{passData.pass.status}</span>
                </span>
              )}
            </div>

            {error && <Alert variant="warning">{error}</Alert>}

            {loading && !error && !activeItem && !passData && (
              <div className="min-h-[360px] animate-pulse rounded-md border border-light-outline-variant bg-light-surface-subtle p-6 flex flex-col items-center justify-center gap-3">
                <div className="h-36 w-36 rounded-md bg-light-surface-container" />
                <div className="h-4 w-48 rounded bg-light-surface-container" />
              </div>
            )}

            {!error && activeItem && activeItem.availabilityStatus === "BEFORE_CUTOFF" && (
              <div className="rounded-md border border-light-warning/40 bg-light-warning-container/40 p-gutter-md lg:p-gutter-lg flex flex-col items-center text-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-4xl text-light-warning"
                  aria-hidden="true"
                >
                  lock_clock
                </span>
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  QR Not Available Yet
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                  Your QR pass will be available after the booking cutoff.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm w-full pt-2">
                  <div className="rounded bg-light-surface border border-light-outline-variant p-gutter-sm">
                    <span className="block font-label text-label-sm text-light-on-surface-variant">
                      Meal &amp; Date
                    </span>
                    <span className="font-mono text-mono-md text-light-on-surface tabular-nums">
                      {activeItem.label} · {activeItem.mealDate}
                    </span>
                  </div>
                  <div className="rounded bg-light-surface border border-light-outline-variant p-gutter-sm">
                    <span className="block font-label text-label-sm text-light-on-surface-variant">
                      Configured Cut-off
                    </span>
                    <span className="font-mono text-mono-md text-light-on-surface tabular-nums">
                      {activeItem.cutoffIstLabel}
                    </span>
                  </div>
                  <div className="rounded bg-light-surface border border-light-outline-variant p-gutter-sm">
                    <span className="block font-label text-label-sm text-light-on-surface-variant">
                      Available In
                    </span>
                    <span className="font-mono text-mono-md font-semibold text-light-warning tabular-nums">
                      {formatCutoffCountdown(activeItem.cutoffUtc, serverNowMs)}
                    </span>
                  </div>
                </div>
                <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                  IST Server Clock: {liveClock}
                </p>
              </div>
            )}

            {!error &&
              activeItem &&
              activeItem.availabilityStatus !== "BEFORE_CUTOFF" &&
              activeItem.availabilityStatus !== "READY" &&
              activeItem.availabilityStatus !== "SERVED" && (
                <Alert variant="warning">
                  <strong>
                    {activeItem.label} ({activeItem.mealDate}):
                  </strong>{" "}
                  {activeItem.statusMessage}
                </Alert>
              )}

            {passData?.pass.status === "SERVED" && (
              <Alert variant="success">
                Meal served{" "}
                {passData.pass.servedAt
                  ? `at ${formatIstDateTime(new Date(passData.pass.servedAt))}`
                  : "successfully"}
                .
              </Alert>
            )}

            {passData && (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.28, ease: MM_EASE }}
                className="flex flex-col sm:flex-row items-center justify-between gap-gutter-lg p-gutter-md lg:p-gutter-lg rounded-md bg-light-surface-subtle border border-light-outline-variant"
              >
                <div className="relative p-3 lg:p-4 rounded-md bg-light-surface border border-light-outline-variant shadow-sm shrink-0 overflow-hidden">
                  <span
                    className="pointer-events-none absolute top-2 left-2 w-3.5 h-3.5 border-t-2 border-l-2 border-light-primary/70 rounded-tl-sm"
                    aria-hidden="true"
                  />
                  <span
                    className="pointer-events-none absolute top-2 right-2 w-3.5 h-3.5 border-t-2 border-r-2 border-light-primary/70 rounded-tr-sm"
                    aria-hidden="true"
                  />
                  <span
                    className="pointer-events-none absolute bottom-2 left-2 w-3.5 h-3.5 border-b-2 border-l-2 border-light-primary/70 rounded-bl-sm"
                    aria-hidden="true"
                  />
                  <span
                    className="pointer-events-none absolute bottom-2 right-2 w-3.5 h-3.5 border-b-2 border-r-2 border-light-primary/70 rounded-br-sm"
                    aria-hidden="true"
                  />
                  {qrImageUrl && passData.pass.status !== "SERVED" && (
                    <span
                      className="mm-scan-beam pointer-events-none absolute inset-x-4 top-5 h-0.5 bg-gradient-to-r from-transparent via-light-primary/80 to-transparent z-10"
                      aria-hidden="true"
                    />
                  )}
                  <AnimatePresence mode="wait">
                    {qrImageUrl ? (
                      <motion.img
                        key={liveToken}
                        initial={{ opacity: 0.35, scale: 0.97 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0.35, scale: 0.97 }}
                        transition={{ duration: 0.22, ease: MM_EASE }}
                        src={qrImageUrl}
                        alt="Rotating one-time meal QR code"
                        className="h-52 w-52 rounded"
                      />
                    ) : (
                      <div
                        key="qr-skeleton"
                        className="h-52 w-52 rounded mm-skeleton flex items-center justify-center font-body text-body-md text-light-on-surface-variant"
                      >
                        Generating QR...
                      </div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex-1 flex flex-col gap-gutter-md min-w-0 w-full">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-headline text-headline-md text-light-on-surface">
                      {mealType.charAt(0) + mealType.slice(1).toLowerCase()} Pass · {passData.pass.mealDate}
                    </span>
                    <span className="font-body text-body-md text-light-on-surface-variant tabular-nums">
                      {activeItem?.timingIst ?? "IST Mess Window"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <div className="p-gutter-sm rounded bg-light-surface border border-light-outline-variant flex flex-col">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Pass Token
                      </span>
                      <span className="font-mono text-mono-md text-light-on-surface tabular-nums">
                        {passData.pass.code.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                    <div className="p-gutter-sm rounded bg-light-surface border border-light-outline-variant flex flex-col">
                      <span className="font-label text-label-sm text-light-on-surface-variant">
                        Auto-Rotates In
                      </span>
                      <span className="font-mono text-mono-md text-light-primary tabular-nums">
                        {secondsLeft}s
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-light-surface-container">
                    <div
                      className="h-full bg-light-primary-container transition-all duration-1000"
                      style={{ width: `${(secondsLeft / 30) * 100}%` }}
                    />
                  </div>

                  <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                    IST Server Clock: {liveClock}
                  </p>
                </div>
              </motion.div>
            )}

            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              onClick={fetchAvailabilityAndPass}
              disabled={loading}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container disabled:opacity-60"
            >
              <span
                className={`material-symbols-outlined text-body-lg ${
                  loading ? "animate-spin-icon" : ""
                }`}
                aria-hidden="true"
              >
                refresh
              </span>
              <span>{loading ? "Checking pass..." : "Refresh Pass Code"}</span>
            </motion.button>
          </motion.div>

          {/* Right 5 cols: Today's Meal Access & Rules */}
          <aside className="lg:col-span-5 flex flex-col gap-gutter-md">
            <section className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  Dining Counter Rules
                </h2>
                <span
                  className="material-symbols-outlined text-body-lg text-light-primary"
                  aria-hidden="true"
                >
                  gavel
                </span>
              </div>

              <div className="p-gutter-sm rounded bg-light-surface-subtle border border-light-outline-variant">
                <p className="font-label text-label-md text-light-on-surface">
                  One-Time Atomic Serve
                </p>
                <p className="font-body text-body-md text-light-on-surface-variant mt-1">
                  Once scanned at the counter, the pass locks immediately (SERVED) and cannot be
                  reused at another counter.
                </p>
              </div>

              <div className="p-gutter-sm rounded bg-light-surface-subtle border border-light-outline-variant">
                <p className="font-label text-label-md text-light-on-surface">
                  Anti-Screenshot Protection
                </p>
                <p className="font-body text-body-md text-light-on-surface-variant mt-1">
                  Tokens rotate every 30 seconds synced to server IST time. Screenshots older than
                  35 seconds are automatically rejected.
                </p>
              </div>

              <div className="flex items-start gap-gutter-xs text-light-on-surface-variant pt-1">
                <span
                  className="material-symbols-outlined text-body-md text-light-primary"
                  aria-hidden="true"
                >
                  info
                </span>
                <span className="font-body text-body-md">
                  No personal PII (email, phone, USN) is embedded in the QR payload — only a
                  rotating HMAC signature.
                </span>
              </div>
            </section>
          </aside>
        </section>
      </div>
    </StudentShell>
  );
}
