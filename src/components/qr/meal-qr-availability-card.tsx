"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MealType } from "@prisma/client";
import { AnimatePresence, motion } from "motion/react";
import { Maximize2, QrCode, WifiOff } from "lucide-react";
import QRCode from "qrcode";
import { MM_EASE } from "@/components/motion/student-motion";
import { FullscreenQrModal } from "@/components/qr/fullscreen-qr-modal";
import { QrCountdownRing } from "@/components/qr/qr-countdown-ring";
import {
  QR_STATUS_META,
  type IssuedQrPassPayload,
  type MealQrAvailabilityItem,
  type StudentDailyQrAvailabilityPayload,
  formatCutoffCountdown,
} from "@/lib/qr/availability";
import { generateRotatingQrToken } from "@/lib/qr/totp";
import { formatIstDateTime } from "@/lib/time/ist";

interface MealQrAvailabilityCardProps {
  messId: string | null;
  studentName?: string;
  isOfflineSnapshot: boolean;
  refreshKey?: number;
  targetMealDate?: string;
  targetMealType?: MealType;
  periodKey?: string;
}

export function MealQrAvailabilityCard({
  messId,
  studentName,
  isOfflineSnapshot,
  refreshKey = 0,
  targetMealDate,
  targetMealType,
  periodKey,
}: MealQrAvailabilityCardProps) {
  const [availability, setAvailability] = useState<StudentDailyQrAvailabilityPayload | null>(null);
  const [selectedMeal, setSelectedMeal] = useState<MealType | null>(null);
  const [loadingAvailability, setLoadingAvailability] = useState(!isOfflineSnapshot);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);

  const [passData, setPassData] = useState<IssuedQrPassPayload | null>(null);
  const [loadingPass, setLoadingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [liveToken, setLiveToken] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [serverNowMs, setServerNowMs] = useState<number>(Date.now());
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const anchorRef = useRef<{ serverMs: number; perfMs: number } | null>(null);
  const autoUnlockedRef = useRef<Set<string>>(new Set());
  const manualOverrideRef = useRef(false);
  const prevPeriodKeyRef = useRef<string | undefined>(periodKey);
  const prevTokenRef = useRef<string>("");

  const getMonotonicServerNowMs = useCallback(() => {
    if (!anchorRef.current) return Date.now();
    const elapsed = Math.max(0, performance.now() - anchorRef.current.perfMs);
    return anchorRef.current.serverMs + elapsed;
  }, []);

  // Reset manual meal tab override automatically when IST meal period changes
  useEffect(() => {
    if (periodKey && prevPeriodKeyRef.current !== periodKey) {
      prevPeriodKeyRef.current = periodKey;
      manualOverrideRef.current = false;
      setFullscreenOpen(false);
      if (targetMealType) {
        setSelectedMeal(targetMealType);
      }
    }
  }, [periodKey, targetMealType]);

  const loadAvailability = useCallback(async () => {
    if (isOfflineSnapshot) {
      setLoadingAvailability(false);
      return;
    }
    setLoadingAvailability(true);
    setAvailabilityError(null);
    try {
      const endpoint = targetMealDate
        ? `/api/student/qr?date=${encodeURIComponent(targetMealDate)}`
        : "/api/student/qr";
      const res = await fetch(endpoint, { cache: "no-store" });
      const json = (await res.json()) as StudentDailyQrAvailabilityPayload & {
        error?: { message: string };
      };
      if (!res.ok) {
        setAvailabilityError(json.error?.message ?? "Unable to check QR availability.");
        return;
      }
      anchorRef.current = { serverMs: json.serverTimeMs, perfMs: performance.now() };
      setServerNowMs(json.serverTimeMs);
      setAvailability(json);

      if (!manualOverrideRef.current) {
        const preferred =
          targetMealType ?? json.recommendedMealType ?? MealType.LUNCH;
        setSelectedMeal(preferred);
      }
    } catch {
      setAvailabilityError("Unable to check QR pass availability right now.");
    } finally {
      setLoadingAvailability(false);
    }
  }, [isOfflineSnapshot, targetMealDate, targetMealType]);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability, refreshKey]);

  const activeItem: MealQrAvailabilityItem | null =
    availability?.meals.find((m) => m.mealType === selectedMeal) ??
    availability?.meals.find((m) => m.mealType === (targetMealType ?? availability.recommendedMealType)) ??
    availability?.meals[0] ??
    null;

  // Fetch unique QR pass ONLY when server availability confirms READY
  const activeMealDate = activeItem?.mealDate ?? null;
  const activeMealType = activeItem?.mealType ?? null;
  const activeAvailabilityStatus = activeItem?.availabilityStatus ?? null;

  useEffect(() => {
    if (isOfflineSnapshot || !activeMealDate || !activeMealType || activeAvailabilityStatus !== "READY") {
      setPassData(null);
      setQrImageUrl(null);
      setLiveToken("");
      prevTokenRef.current = "";
      setFullscreenOpen(false);
      setPassError(null);
      return;
    }

    let cancelled = false;
    setLoadingPass(true);
    setPassError(null);

    fetch("/api/student/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mealDate: activeMealDate,
        mealType: activeMealType,
      }),
    })
      .then(async (res) => {
        const json = (await res.json()) as IssuedQrPassPayload & { error?: { message: string } };
        if (cancelled) return;
        if (!res.ok || !json?.pass) {
          setPassData(null);
          setQrImageUrl(null);
          setPassError(json.error?.message ?? "QR Not Available Yet.");
          return;
        }
        anchorRef.current = { serverMs: json.serverTimeMs, perfMs: performance.now() };
        setPassData(json);
      })
      .catch(() => {
        if (!cancelled) setPassError("Network error loading QR pass.");
      })
      .finally(() => {
        if (!cancelled) setLoadingPass(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeAvailabilityStatus, activeMealDate, activeMealType, isOfflineSnapshot, refreshKey]);

  // 1-second server-synced ticker for cutoff countdowns and 30s QR rotation
  useEffect(() => {
    if (isOfflineSnapshot || !availability) return;
    let active = true;

    const tick = async () => {
      const nowMs = getMonotonicServerNowMs();
      if (!active) return;
      setServerNowMs(nowMs);

      if (activeItem?.availabilityStatus === "BEFORE_CUTOFF") {
        const cutoffMs = new Date(activeItem.cutoffUtc).getTime();
        const key = `${activeItem.mealDate}:${activeItem.mealType}:${refreshKey}`;
        if (nowMs >= cutoffMs && !autoUnlockedRef.current.has(key)) {
          autoUnlockedRef.current.add(key);
          void loadAvailability();
        }
      }

      if (passData?.pass && activeItem?.availabilityStatus === "READY") {
        const rot = await generateRotatingQrToken(
          passData.pass.code,
          passData.pass.secret,
          nowMs
        );
        if (!active) return;
        setSecondsLeft(rot.secondsRemaining);
        if (rot.token !== prevTokenRef.current) {
          const rotatedBoundary = Boolean(prevTokenRef.current && prevTokenRef.current !== rot.token);
          prevTokenRef.current = rot.token;
          setLiveToken(rot.token);

          if (rotatedBoundary) {
            try {
              const reduced =
                typeof window !== "undefined" &&
                typeof window.matchMedia === "function" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              if (!reduced && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
                navigator.vibrate(25);
              }
            } catch {
              // ignore unsupported vibration errors
            }
          }

          const dataUrl = await QRCode.toDataURL(rot.token, {
            width: 220,
            margin: 1,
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
    getMonotonicServerNowMs,
    isOfflineSnapshot,
    loadAvailability,
    passData,
    refreshKey,
  ]);

  if (isOfflineSnapshot) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: MM_EASE }}
        className="lg:col-span-4 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col items-center justify-between gap-gutter-sm text-center"
      >
        <div className="w-full flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-on-surface">
            <span className="h-2 w-2 rounded-full bg-light-warning" aria-hidden="true" />
            <span>QR Offline</span>
          </span>
          {messId && (
            <span className="font-label text-label-md px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container">
              {messId}
            </span>
          )}
        </div>

        <p className="font-body text-body-md text-light-on-surface-variant">
          Live QR passes require an active internet connection.
        </p>

        <button
          id="btn-open-qr"
          type="button"
          disabled
          className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-2.5 rounded bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant font-label text-label-md opacity-70 cursor-not-allowed"
        >
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          <span>QR Pass Requires Internet</span>
        </button>
      </motion.div>
    );
  }

  const isReady = activeItem?.availabilityStatus === "READY";
  const isBeforeCutoff = activeItem?.availabilityStatus === "BEFORE_CUTOFF";
  const isServed = activeItem?.availabilityStatus === "SERVED";
  const activeMeta = activeItem ? QR_STATUS_META[activeItem.availabilityStatus] : null;

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: MM_EASE }}
        className="lg:col-span-4 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-sm"
      >
        {/* Header */}
        <div className="w-full flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-label text-label-lg text-light-on-surface">
            <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden="true">
              {isReady && (
                <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
              )}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  isReady ? "bg-light-success" : isBeforeCutoff ? "bg-light-warning" : "bg-light-outline"
                }`}
              />
            </span>
            <span>Meal QR Pass</span>
          </span>
          {messId && (
            <span className="font-mono text-xs font-semibold px-2.5 py-0.5 rounded-full bg-light-success-container text-light-on-success-container shrink-0 tabular-nums">
              {messId}
            </span>
          )}
        </div>

        {/* Per-meal independent availability selector */}
        {availability && (
          <div
            role="tablist"
            aria-label="Meal QR availability"
            className="grid grid-cols-3 gap-1.5"
          >
            {availability.meals.map((m) => {
              const selected = activeItem?.mealType === m.mealType;
              const meta = QR_STATUS_META[m.availabilityStatus] ?? QR_STATUS_META.INELIGIBLE;
              return (
                <button
                  key={m.mealType}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    manualOverrideRef.current = true;
                    setSelectedMeal(m.mealType);
                  }}
                  className={`flex flex-col items-center gap-0.5 rounded border px-1.5 py-1.5 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? "border-light-success bg-light-success-container/35 shadow-xs"
                      : "border-light-outline-variant bg-light-surface-subtle hover:bg-light-surface-container-low"
                  }`}
                >
                  <span className="font-label text-[11px] font-semibold text-light-on-surface">
                    {m.label}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-label text-[10px] leading-none ${meta.badgeClass}`}
                  >
                    {meta.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Selected meal QR state */}
        {loadingAvailability && !availability ? (
          <div className="flex flex-1 items-center justify-center py-8 font-body text-body-md text-light-on-surface-variant">
            Checking meal QR availability...
          </div>
        ) : availabilityError && !availability ? (
          <div className="rounded border border-light-error bg-light-error-container px-3 py-3 text-center font-body text-body-md text-light-on-error-container">
            {availabilityError}
          </div>
        ) : activeItem ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-gutter-xs text-center py-1">
            {isReady ? (
              <>
                <div className="flex items-center justify-center gap-2">
                  <span className="rounded-full px-2 py-0.5 font-label text-[10px] font-semibold bg-light-success-container text-light-on-success-container">
                    {activeMeta?.stateLabel ?? "READY"}
                  </span>
                  <p className="font-label text-label-md text-light-success">
                    Your {activeItem.label} QR Pass is Ready.
                  </p>
                </div>

                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => qrImageUrl && setFullscreenOpen(true)}
                    disabled={!qrImageUrl}
                    aria-label="Tap to open full-screen QR pass"
                    className="group relative p-2.5 rounded-md bg-white border border-light-outline overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                  >
                    <span
                      className="pointer-events-none absolute top-1 left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-light-success/65 rounded-tl-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-1 right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-light-success/65 rounded-tr-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-1 left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-light-success/65 rounded-bl-sm"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute bottom-1 right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-light-success/65 rounded-br-sm"
                      aria-hidden="true"
                    />
                    {qrImageUrl ? (
                      <>
                        <span
                          className="mm-scan-beam pointer-events-none absolute inset-x-2 top-2 h-0.5 bg-gradient-to-r from-transparent via-light-success to-transparent"
                          aria-hidden="true"
                        />
                        <AnimatePresence mode="wait">
                          <motion.img
                            key={liveToken}
                            initial={{ opacity: 0.45, scale: 0.97 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0.45, scale: 0.97 }}
                            transition={{ duration: 0.18, ease: MM_EASE }}
                            src={qrImageUrl}
                            alt={`${activeItem.label} rotating QR pass`}
                            className="h-28 w-28 rounded transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        </AnimatePresence>
                      </>
                    ) : (
                      <div className="h-28 w-28 rounded bg-light-surface-subtle flex items-center justify-center font-body text-xs text-light-on-surface-variant">
                        {loadingPass ? "Issuing QR..." : passError ?? "Unavailable"}
                      </div>
                    )}
                  </button>

                  {qrImageUrl && (
                    <div className="flex flex-col items-center gap-1.5">
                      <QrCountdownRing secondsRemaining={secondsLeft} size={46} />
                      <button
                        type="button"
                        onClick={() => setFullscreenOpen(true)}
                        className="inline-flex items-center gap-1 rounded border border-light-outline-variant bg-light-surface-subtle px-2 py-1 font-label text-[11px] text-light-on-surface hover:bg-light-surface-container-low transition"
                      >
                        <Maximize2 className="h-3 w-3" aria-hidden="true" />
                        <span>Expand</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                  <span>{activeItem.label}</span>
                  <span>·</span>
                  <span>{activeItem.mealDate}</span>
                  <span>·</span>
                  <span className="font-semibold text-light-on-surface">
                    {passData?.pass?.status ?? activeItem.passStatus ?? "ISSUED"}
                  </span>
                </div>
              </>
            ) : isBeforeCutoff ? (
              <div className="w-full rounded-md border border-light-warning/40 bg-light-warning-container/40 px-3 py-3.5 flex flex-col items-center gap-1.5">
                <span className="rounded-full px-2 py-0.5 font-label text-[10px] font-semibold bg-light-warning-container text-light-on-warning-container">
                  {activeMeta?.stateLabel ?? "NOT AVAILABLE YET"}
                </span>
                <p className="font-label text-label-lg text-light-on-surface">
                  QR Not Available Yet
                </p>
                <p className="font-body text-xs text-light-on-surface-variant">
                  Your QR pass will be available after the booking cutoff.
                </p>
                <div className="mt-1 flex flex-col gap-0.5 font-mono text-[11px] text-light-on-surface tabular-nums">
                  <span>
                    {activeItem.label} · {activeItem.mealDate}
                  </span>
                  <span>Cut-off: {activeItem.cutoffIstLabel}</span>
                  <span className="font-semibold text-light-warning">
                    Unlocks in {formatCutoffCountdown(activeItem.cutoffUtc, serverNowMs)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="w-full rounded-md border border-light-outline-variant bg-light-surface-subtle px-3 py-3.5 flex flex-col items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 font-label text-[10px] font-semibold ${
                    activeMeta?.badgeClass ?? "bg-light-surface-container text-light-on-surface"
                  }`}
                >
                  {activeMeta?.stateLabel ?? "EXPIRED"}
                </span>
                <p className="font-label text-label-md text-light-on-surface">
                  {activeItem.label} · {activeMeta?.shortLabel}
                </p>
                <p className="font-body text-xs text-light-on-surface-variant">
                  {activeItem.statusMessage}
                </p>
                <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                  {activeItem.mealDate}
                  {isServed && activeItem.servedAt
                    ? ` · ${formatIstDateTime(new Date(activeItem.servedAt))}`
                    : ` · Cut-off ${activeItem.cutoffIstLabel}`}
                </span>
              </div>
            )}
          </div>
        ) : null}

        {/* Primary Action */}
        <motion.div
          className="w-full"
          whileTap={activeItem?.canOpenQr ? { scale: 0.96 } : undefined}
          transition={{ duration: 0.16, ease: MM_EASE }}
        >
          {activeItem?.canOpenQr ? (
            <Link
              id="btn-open-qr"
              href={`/qr?date=${encodeURIComponent(activeItem.mealDate)}&meal=${encodeURIComponent(activeItem.mealType)}`}
              className="group w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-2.5 rounded bg-light-primary text-light-on-primary font-label text-label-md shadow-sm transition hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <QrCode className="h-4 w-4 transition-transform duration-200 group-hover:scale-105" aria-hidden="true" />
              <span>
                {isServed ? `View ${activeItem.label} Receipt` : `Open ${activeItem.label} QR Pass`}
              </span>
            </Link>
          ) : (
            <Link
              id="btn-open-qr"
              href={
                activeItem
                  ? `/qr?date=${encodeURIComponent(activeItem.mealDate)}&meal=${encodeURIComponent(activeItem.mealType)}`
                  : "/qr"
              }
              className="w-full inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-2.5 rounded bg-light-surface-subtle text-light-on-surface-variant border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-low transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Check QR Schedule</span>
            </Link>
          )}
        </motion.div>
      </motion.div>

      <FullscreenQrModal
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        qrImageUrl={qrImageUrl}
        mealLabel={activeItem?.label ?? "Meal"}
        mealDate={activeItem?.mealDate ?? ""}
        timingIst={activeItem?.timingIst ?? ""}
        passStatus={passData?.pass.status ?? "ISSUED"}
        passCodeShort={passData?.pass.code.slice(0, 8).toUpperCase() ?? ""}
        secondsRemaining={secondsLeft}
        studentName={studentName}
        messId={messId}
      />
    </>
  );
}
