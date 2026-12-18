"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApprovalStatus } from "@prisma/client";
import { StudentShell } from "@/components/layout/student-shell";
import {
  useRealtimeEvent,
  useRealtimeResync,
  useRealtimeStatus,
} from "@/components/realtime/realtime-provider";
import { Alert } from "@/components/ui/alert";
import { formatIstDateTime } from "@/lib/time/ist";

interface StudentStatusPayload {
  id: string;
  name: string;
  email: string;
  usn: string | null;
  releasedUsn: string | null;
  messId: string | null;
  roomNumber: string;
  approvalStatus: ApprovalStatus;
  rejectionReason: string | null;
  suspensionReason: string | null;
  submittedAt: string;
  photoThumbUrl: string;
  demoMode?: boolean;
}

const DEFAULT_POLL_MS = 10_000;
const DEMO_POLL_MS = 5_000;

function resolvePollMs(demoMode: boolean): number {
  const raw = Number(process.env.NEXT_PUBLIC_PENDING_POLL_MS ?? "");
  if (Number.isFinite(raw) && raw >= 200) {
    return raw;
  }
  return demoMode ? DEMO_POLL_MS : DEFAULT_POLL_MS;
}

export default function PendingStatusPage() {
  return (
    <StudentShell
      approved={false}
      mobileBg="/images/backgrounds/campus-courtyard.webp"
      desktopBg="/images/backgrounds/campus-courtyard.webp"
      tone="subtle"
    >
      <PendingStatusContent />
    </StudentShell>
  );
}

function PendingStatusContent() {
  const router = useRouter();
  const { status: realtimeStatus } = useRealtimeStatus();
  const [data, setData] = useState<StudentStatusPayload | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [approvedBanner, setApprovedBanner] = useState<string | null>(null);

  const [reapplyName, setReapplyName] = useState("");
  const [reapplyUsn, setReapplyUsn] = useState("");
  const [reapplyRoom, setReapplyRoom] = useState("");
  const [reapplyBusy, setReapplyBusy] = useState(false);

  const approvedHandledRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchStatus = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/student/status", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login?expired=1");
        return;
      }
      if (res.status === 403) {
        router.push("/login");
        return;
      }
      const json = (await res.json()) as StudentStatusPayload & { error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not fetch application status.");
        return;
      }

      setData(json);
      if (typeof json.demoMode === "boolean") {
        setDemoMode(json.demoMode);
      }
      setLastChecked(formatIstDateTime(new Date()));
      setReapplyName((prev) => prev || json.name);
      setReapplyUsn((prev) => prev || (json.usn ?? json.releasedUsn ?? ""));
      setReapplyRoom((prev) => prev || json.roomNumber);

      if (json.approvalStatus === ApprovalStatus.APPROVED && !approvedHandledRef.current) {
        approvedHandledRef.current = true;
        const messLabel = json.messId ?? "Assigned";
        setApprovedBanner(`You are approved! Your MESS ID is ${messLabel}`);
        const reduceMotion =
          typeof window !== "undefined" &&
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const delayMs = reduceMotion ? 50 : 1200;
        setTimeout(() => {
          router.push("/dashboard");
        }, delayMs);
      }
    } catch {
      setError("Network error while checking approval status.");
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, [router]);

  useRealtimeEvent(
    [
      "student.approved",
      "student.rejected",
      "student.rejection_reversed",
      "student.suspended",
      "student.unsuspended",
      "student.registered",
      "student.email_verified",
      "notification.created",
    ],
    () => {
      void fetchStatus();
    }
  );

  useRealtimeResync(() => {
    void fetchStatus();
  });

  useEffect(() => {
    const baseMs = realtimeStatus === "live" ? 30_000 : resolvePollMs(demoMode);
    let cancelled = false;

    const stopPolling = () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const startPolling = () => {
      if (pollTimerRef.current || cancelled || approvedHandledRef.current) return;
      const jitter = Math.floor(Math.random() * Math.min(1200, baseMs * 0.15));
      pollTimerRef.current = setInterval(() => {
        if (cancelled || approvedHandledRef.current) {
          stopPolling();
          return;
        }
        if (typeof document !== "undefined" && document.hidden) return;
        void fetchStatus();
      }, baseMs + jitter);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void fetchStatus();
        startPolling();
      }
    };

    const onFocus = () => {
      if (!document.hidden) {
        void fetchStatus();
        startPolling();
      }
    };

    void fetchStatus();
    startPolling();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [demoMode, fetchStatus, realtimeStatus]);

  const handleReapply = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    setReapplyBusy(true);
    try {
      const res = await fetch("/api/student/reapply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: reapplyName,
          usn: reapplyUsn || undefined,
          roomNumber: reapplyRoom,
        }),
      });
      const json = (await res.json()) as { message?: string; error?: { message: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Re-application failed.");
        return;
      }
      setStatusMessage(json.message ?? "Application re-submitted for admin review.");
      await fetchStatus();
    } finally {
      setReapplyBusy(false);
    }
  };

  return (
    <>
      {loading ? (
        <div className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-lg text-center font-body text-body-md text-light-on-surface-variant shadow-sm">
          Loading your MessMate status...
        </div>
      ) : error && !data ? (
        <Alert variant="destructive">{error}</Alert>
      ) : approvedBanner ? (
        <section
          role="status"
          aria-live="polite"
          className="max-w-xl w-full mx-auto bg-light-surface border-2 border-light-success rounded-md p-gutter-lg shadow-sm flex flex-col items-center text-center gap-gutter-md my-auto motion-reduce:transition-none animate-surface-enter"
        >
          <span className="w-16 h-16 rounded-full bg-light-success-container text-light-on-success-container flex items-center justify-center motion-reduce:animate-none animate-tick">
            <span className="material-symbols-outlined text-display-md" aria-hidden="true">
              check_circle
            </span>
          </span>
          <h1 className="font-display text-headline-lg text-light-on-surface">{approvedBanner}</h1>
          <p className="font-body text-body-md text-light-on-surface-variant">
            Opening your Student Dashboard automatically...
          </p>
        </section>
      ) : data ? (
        <div className="flex flex-col gap-gutter-md lg:gap-gutter-lg my-auto">
          {error && <Alert variant="destructive">{error}</Alert>}
          {statusMessage && <Alert variant="success">{statusMessage}</Alert>}

          {data.approvalStatus === ApprovalStatus.PENDING && (
            <div className="flex flex-col lg:items-center gap-gutter-md lg:gap-gutter-xl">
              <section className="max-w-2xl w-full lg:mx-auto flex flex-col items-start lg:items-center lg:text-center gap-gutter-xs lg:gap-gutter-sm">
                <span
                  role="status"
                  className="inline-flex items-center gap-gutter-xs px-3 py-1 lg:py-1.5 rounded-full bg-light-warning-container text-light-on-warning-container font-label text-label-md shadow-sm"
                >
                  <span
                    className="relative flex h-2 w-2 items-center justify-center"
                    aria-hidden="true"
                  >
                    <span className="animate-live-ring motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-light-warning" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-light-warning" />
                  </span>
                  <span>Waiting for admin approval</span>
                </span>

                <span className="sr-only">Application Status: Pending Approval</span>

                <h1 className="font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance">
                  Account Under Review
                </h1>
                <p className="font-body text-body-md lg:text-body-lg text-light-on-surface max-w-prose">
                  Hello {data.name}, your email OTP is verified. Complete offline Cash/UPI
                  verification so the hostel warden can activate your MessMate QR pass.
                </p>
              </section>

              <section className="w-full max-w-2xl mx-auto">
                <article className="bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
                  <header className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                    <div className="flex items-center gap-gutter-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={data.photoThumbUrl}
                        alt={`${data.name} registration photo`}
                        className="w-11 h-11 rounded object-cover border border-light-outline-variant shrink-0"
                      />
                      <div className="flex flex-col">
                        <span className="font-headline text-headline-sm text-light-on-surface">
                          {data.name}
                        </span>
                        <span className="font-mono text-mono-md text-light-primary tabular-nums">
                          {data.usn ?? "Pending USN"}
                        </span>
                      </div>
                    </div>
                    <span className="font-label text-label-md px-2.5 lg:px-3 py-1 rounded-full bg-light-surface-container text-light-on-surface-variant">
                      Room {data.roomNumber}
                    </span>
                  </header>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs lg:gap-gutter-sm rounded bg-light-surface-subtle border border-light-outline-variant p-gutter-sm lg:p-gutter-md">
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Verified Student Email
                      </span>
                      <span className="font-body text-body-md text-light-on-surface truncate">
                        {data.email}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        Status
                      </span>
                      <span className="font-label text-label-md lg:text-label-lg text-light-on-surface">
                        Waiting for admin approval
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-between gap-gutter-sm pt-gutter-xs">
                    <button
                      id="btn-refresh-status"
                      type="button"
                      onClick={() => void fetchStatus()}
                      disabled={checking}
                      className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98]"
                    >
                      <span
                        className={`material-symbols-outlined text-body-lg ${
                          checking ? "animate-spin-icon motion-reduce:animate-none" : ""
                        }`}
                        aria-hidden="true"
                      >
                        refresh
                      </span>
                      <span>Check Approval Status</span>
                    </button>
                    <span
                      id="last-checked-label"
                      className="font-label text-label-md text-light-on-surface-variant tabular-nums shrink-0"
                    >
                      Last checked: {lastChecked || "Just now"}
                    </span>
                  </div>
                </article>
              </section>
            </div>
          )}

          {data.approvalStatus === ApprovalStatus.REJECTED && (
            <section className="max-w-2xl w-full mx-auto bg-light-surface border border-light-error rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
                <h1 className="font-headline text-headline-md text-light-on-surface">
                  Application Rejected
                </h1>
                <span className="px-2.5 py-1 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                  Rejected
                </span>
              </div>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Reason: {data.rejectionReason ?? "No reason provided."}
              </p>
              <form onSubmit={handleReapply} className="grid gap-gutter-sm">
                <div className="grid gap-gutter-sm sm:grid-cols-2">
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rName"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      Full Name
                    </label>
                    <input
                      id="rName"
                      value={reapplyName}
                      onChange={(e) => setReapplyName(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md"
                    />
                  </div>
                  <div className="flex flex-col gap-gutter-xs">
                    <label
                      htmlFor="rUsn"
                      className="font-label text-label-md text-light-on-surface"
                    >
                      USN
                    </label>
                    <input
                      id="rUsn"
                      value={reapplyUsn}
                      onChange={(e) => setReapplyUsn(e.target.value)}
                      disabled={Boolean(data.usn)}
                      required
                      className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-mono text-mono-md disabled:bg-light-surface-container"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-gutter-xs">
                  <label htmlFor="rRoom" className="font-label text-label-md text-light-on-surface">
                    Room Number
                  </label>
                  <input
                    id="rRoom"
                    value={reapplyRoom}
                    onChange={(e) => setReapplyRoom(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md"
                  />
                </div>
                <button
                  type="submit"
                  disabled={reapplyBusy}
                  className="inline-flex items-center justify-center px-gutter-lg py-3 rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition disabled:opacity-60"
                >
                  {reapplyBusy ? "Submitting..." : "Re-apply for Approval"}
                </button>
              </form>
            </section>
          )}

          {data.approvalStatus === ApprovalStatus.SUSPENDED && (
            <section className="max-w-2xl w-full mx-auto bg-light-surface border border-light-error rounded-md p-gutter-lg shadow-sm flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <h1 className="font-headline text-headline-md text-light-on-surface">
                  Account Suspended
                </h1>
                <span className="px-2.5 py-1 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                  Suspended
                </span>
              </div>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Reason: {data.suspensionReason ?? "Contact hostel mess office."}
              </p>
              <p className="font-body text-body-md text-light-on-surface-variant">
                QR scans and new meal cancellations are blocked while suspended. Any earned refund
                credit remains recorded for end-of-term settlement.
              </p>
            </section>
          )}
        </div>
      ) : null}
    </>
  );
}
