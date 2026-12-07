"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  SCANNER_DEVICE_STORAGE_KEY,
  VISIBILITY_RELEASE_MS,
  getCameraErrorDetails,
  shouldIgnoreDuplicateScan,
  type FriendlyCameraError,
  type ScannerCameraStatus,
} from "@/lib/scanner/camera-errors";
import type { ScannerDeviceOption } from "./yudiel-scanner-view";

const DynamicYudielScannerView = dynamic(
  () => import("./yudiel-scanner-view").then((mod) => mod.YudielScannerView),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-60 items-center justify-center bg-charcoal text-xs text-white/80 font-mono">
        Loading QR optical decoder...
      </div>
    ),
  }
);

export interface GateQrScannerProps {
  active: boolean;
  paused: boolean;
  pauseOutcome?: { valid: boolean; verdict: string; message: string } | null;
  gateName: string;
  status: ScannerCameraStatus;
  error: FriendlyCameraError | null;
  onStartRequested: () => void;
  onStopRequested: (reason?: string) => void;
  onResumeRequested: () => void;
  onCameraReady: (deviceLabel: string) => void;
  onCameraError: (err: FriendlyCameraError) => void;
  onTokenDecoded: (token: string) => void;
}

export function GateQrScanner({
  active,
  paused,
  pauseOutcome,
  gateName,
  status,
  error,
  onStartRequested,
  onStopRequested,
  onResumeRequested,
  onCameraReady,
  onCameraError,
  onTokenDecoded,
}: GateQrScannerProps) {
  const pathname = usePathname();
  const [devices, setDevices] = useState<ScannerDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [activeCameraLabel, setActiveCameraLabel] = useState<string>("");
  const lastDecodedRef = useRef<{ token: string; ts: number }>({ token: "", ts: 0 });
  const hiddenTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SCANNER_DEVICE_STORAGE_KEY);
      if (saved) {
        setSelectedDeviceId(saved);
      }
    } catch {
      // Ignore storage access restrictions.
    }
  }, []);

  // Populate initial device list (labels appear once camera permission is granted)
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    let mounted = true;
    const syncDevices = async () => {
      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!mounted) return;
        const cameras = list
          .filter((d) => d.kind === "videoinput")
          .map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Camera ${idx + 1}`,
          }));
        setDevices(cameras);
      } catch {
        // Ignore enumerate errors before permission.
      }
    };
    void syncDevices();
    navigator.mediaDevices.addEventListener?.("devicechange", syncDevices);
    return () => {
      mounted = false;
      navigator.mediaDevices.removeEventListener?.("devicechange", syncDevices);
    };
  }, [active]);

  // Always release the camera on unmount or route change away from scanner
  useEffect(() => {
    if (pathname !== "/admin/scanner" && active) {
      onStopRequested();
    }
  }, [pathname, active, onStopRequested]);

  useEffect(() => {
    return () => {
      if (hiddenTimerRef.current !== null) {
        window.clearTimeout(hiddenTimerRef.current);
      }
    };
  }, []);

  // Release camera tracks if browser tab stays hidden for > 60 seconds
  useEffect(() => {
    if (!active) {
      if (hiddenTimerRef.current !== null) {
        window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = null;
      }
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (hiddenTimerRef.current !== null) {
          window.clearTimeout(hiddenTimerRef.current);
        }
        hiddenTimerRef.current = window.setTimeout(() => {
          hiddenTimerRef.current = null;
          onStopRequested("Camera released after tab stayed hidden for 60 seconds.");
        }, VISIBILITY_RELEASE_MS);
      } else {
        if (hiddenTimerRef.current !== null) {
          window.clearTimeout(hiddenTimerRef.current);
          hiddenTimerRef.current = null;
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (hiddenTimerRef.current !== null) {
        window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = null;
      }
    };
  }, [active, onStopRequested]);

  const handleStartClick = useCallback(() => {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      onCameraError(getCameraErrorDetails({ kind: "insecure-context" }));
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onCameraError(getCameraErrorDetails({ kind: "unsupported" }));
      return;
    }
    onStartRequested();
  }, [onCameraError, onStartRequested]);

  const handleDeviceChange = useCallback((nextDeviceId: string) => {
    setSelectedDeviceId(nextDeviceId);
    try {
      if (nextDeviceId) {
        window.localStorage.setItem(SCANNER_DEVICE_STORAGE_KEY, nextDeviceId);
      } else {
        window.localStorage.removeItem(SCANNER_DEVICE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const handleLibraryError = useCallback(
    (rawError: unknown) => {
      const friendly = getCameraErrorDetails(rawError);
      if (friendly.kind === "overconstrained" && selectedDeviceId) {
        handleDeviceChange("");
      }
      setActiveCameraLabel("");
      onCameraError(friendly);
    },
    [selectedDeviceId, handleDeviceChange, onCameraError]
  );

  const handleCameraReady = useCallback(
    (label: string) => {
      setActiveCameraLabel(label);
      onCameraReady(label);
    },
    [onCameraReady]
  );

  const handleDecoded = useCallback(
    (rawToken: string) => {
      const now = Date.now();
      if (
        shouldIgnoreDuplicateScan(
          lastDecodedRef.current.token,
          lastDecodedRef.current.ts,
          rawToken,
          now
        )
      ) {
        return;
      }
      lastDecodedRef.current = { token: rawToken, ts: now };
      onTokenDecoded(rawToken);
    },
    [onTokenDecoded]
  );

  const bracketColorClass =
    pauseOutcome && paused
      ? pauseOutcome.valid
        ? "border-light-success"
        : "border-light-error"
      : "border-light-primary-container";

  return (
    <div className="flex flex-col gap-3">
      {/* Camera Device Selector & Inline Start/Stop Control */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <label
            htmlFor="gate-camera-select"
            className="font-label text-xs font-medium text-light-on-surface-variant whitespace-nowrap"
          >
            Camera
          </label>
          <select
            id="gate-camera-select"
            aria-label="Select camera device"
            value={selectedDeviceId}
            onChange={(e) => handleDeviceChange(e.target.value)}
            className="h-9 max-w-[240px] truncate rounded-md border border-light-outline-variant bg-light-surface px-2.5 text-xs text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
          >
            <option value="">Default Webcam</option>
            {devices.map((device) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label}
              </option>
            ))}
          </select>
        </div>

        {active && paused && (
          <Button type="button" size="sm" variant="outline" onClick={onResumeRequested}>
            Scan next
          </Button>
        )}
      </div>

      {/* Friendly Camera Error Alert */}
      {error && (
        <Alert variant="warning" title={error.title}>
          <div className="space-y-1.5 text-xs">
            <p>{error.message}</p>
            <ul className="list-disc pl-4 space-y-0.5 text-light-on-surface-variant">
              {error.instructions.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
            <div className="pt-1">
              <Button type="button" size="sm" variant="outline" onClick={handleStartClick}>
                Retry Camera
              </Button>
            </div>
          </div>
        </Alert>
      )}

      {/* Gate Viewfinder */}
      {active ? (
        <div
          className="relative aspect-[4/3] max-h-80 w-full overflow-hidden rounded-md border border-light-outline-variant bg-charcoal"
          data-camera-status={status}
        >
          <DynamicYudielScannerView
            activeDeviceId={selectedDeviceId}
            paused={paused}
            onDecoded={handleDecoded}
            onError={handleLibraryError}
            onDevicesChange={setDevices}
            onCameraReady={handleCameraReady}
          />

          {/* Top viewfinder telemetry chips */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2 text-xs">
            <span className="truncate max-w-[60%] rounded bg-black/70 px-2.5 py-1 font-label text-white backdrop-blur-sm">
              {activeCameraLabel ||
                (status === "starting" ? "Starting camera..." : "Camera Active")}
            </span>
            <span className="rounded bg-black/70 px-2.5 py-1 font-mono text-white/90 backdrop-blur-sm">
              {gateName}
            </span>
          </div>

          {/* Corner Viewfinder Brackets + Scan Line / Outcome Overlay */}
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="relative flex h-44 w-44 items-center justify-center">
              <span
                className={`absolute left-0 top-0 h-6 w-6 rounded-tl-sm border-l-2 border-t-2 ${bracketColorClass}`}
              />
              <span
                className={`absolute right-0 top-0 h-6 w-6 rounded-tr-sm border-r-2 border-t-2 ${bracketColorClass}`}
              />
              <span
                className={`absolute bottom-0 left-0 h-6 w-6 rounded-bl-sm border-b-2 border-l-2 ${bracketColorClass}`}
              />
              <span
                className={`absolute bottom-0 right-0 h-6 w-6 rounded-br-sm border-b-2 border-r-2 ${bracketColorClass}`}
              />

              {!paused && (
                <div className="mm-scan-beam absolute inset-x-3 top-1 h-0.5 rounded-full bg-light-primary-container" />
              )}

              {paused && pauseOutcome && (
                <div
                  className={`flex flex-col items-center justify-center gap-1 rounded-md px-3 py-2 text-center shadow-sm motion-safe:animate-pulse motion-reduce:animate-none ${
                    pauseOutcome.valid ? "bg-light-success text-white" : "bg-light-error text-white"
                  }`}
                >
                  {pauseOutcome.valid ? (
                    <svg
                      className="h-7 w-7"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg
                      className="h-7 w-7"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  )}
                  <span className="font-mono text-[11px] font-bold tracking-wide">
                    {pauseOutcome.valid ? "APPROVED" : pauseOutcome.verdict}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          className="relative flex min-h-60 flex-col items-center justify-center gap-4 overflow-hidden rounded-md bg-charcoal p-gutter-lg text-white"
          data-camera-status={status}
        >
          <div className="flex w-full items-center justify-between text-xs">
            <span className="rounded bg-light-secondary px-2.5 py-1 font-label text-light-on-secondary">
              {devices.length > 0 ? `${devices.length} Camera(s) Detected` : "Camera Off"}
            </span>
            <span className="font-mono text-light-on-secondary/80">{gateName}</span>
          </div>
          <div className="relative flex h-40 w-40 items-center justify-center">
            <span className="absolute left-0 top-0 h-6 w-6 rounded-tl-sm border-l-2 border-t-2 border-light-primary-container" />
            <span className="absolute right-0 top-0 h-6 w-6 rounded-tr-sm border-r-2 border-t-2 border-light-primary-container" />
            <span className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-sm border-b-2 border-l-2 border-light-primary-container" />
            <span className="absolute bottom-0 right-0 h-6 w-6 rounded-br-sm border-b-2 border-r-2 border-light-primary-container" />
            <div className="mm-scan-beam absolute inset-x-3 top-1 h-0.5 rounded-full bg-light-primary-container" />
            <span className="font-mono text-xs text-white/80">Gate Viewfinder Ready</span>
          </div>
          <span className="font-label text-xs text-white/75">
            Press Start Camera Scanner or paste rotating token below
          </span>
        </div>
      )}
    </div>
  );
}
