"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  Scanner,
  prepareZXingModule,
  useDevices,
  type IDetectedBarcode,
  type IScannerError,
  type IScannerHandle,
} from "@yudiel/react-qr-scanner";
import {
  SCANNER_RETRY_DELAY_MS,
  isFatalCameraError,
  normalizeScannedToken,
} from "@/lib/scanner/camera-errors";

const locateSelfHostedWasm = (path: string, prefix: string): string => {
  if (path.endsWith(".wasm")) {
    return "/wasm/zxing_reader.wasm";
  }
  return `${prefix}${path}`;
};

let zxingWarmPromise: Promise<unknown> | null = null;
function ensureSelfHostedZXing(fireImmediately: boolean): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (!zxingWarmPromise || fireImmediately) {
    try {
      const maybePromise = prepareZXingModule({
        overrides: { locateFile: locateSelfHostedWasm },
        fireImmediately,
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === "function") {
        zxingWarmPromise = (maybePromise as Promise<unknown>).catch(() => undefined);
      } else {
        zxingWarmPromise = Promise.resolve();
      }
    } catch {
      zxingWarmPromise = Promise.resolve();
    }
  }
  return (zxingWarmPromise ?? Promise.resolve()).then(() => undefined);
}

void ensureSelfHostedZXing(false);

export interface ScannerDeviceOption {
  deviceId: string;
  label: string;
}

export interface YudielScannerViewProps {
  activeDeviceId: string;
  paused: boolean;
  onDecoded: (rawToken: string) => void;
  onError: (err: IScannerError) => void;
  onDevicesChange: (devices: ScannerDeviceOption[]) => void;
  onCameraReady: (activeLabel: string) => void;
}

function stopMediaElementTracks(
  handle: IScannerHandle | null,
  containerEl: HTMLDivElement | null
): void {
  if (handle) {
    try {
      const stream = handle.getStream();
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
      }
    } catch {
      // Ignore cleanup errors during teardown.
    }

    try {
      const videoEl = handle.getVideoElement();
      if (videoEl && videoEl.srcObject instanceof MediaStream) {
        for (const track of videoEl.srcObject.getTracks()) {
          track.stop();
        }
        videoEl.srcObject = null;
      }
    } catch {
      // Ignore cleanup errors during teardown.
    }
  }

  if (containerEl) {
    const videos = containerEl.querySelectorAll("video");
    videos.forEach((video) => {
      if (video.srcObject instanceof MediaStream) {
        for (const track of video.srcObject.getTracks()) {
          track.stop();
        }
        video.srcObject = null;
      }
    });
  }
}

export function YudielScannerView({
  activeDeviceId,
  paused,
  onDecoded,
  onError,
  onDevicesChange,
  onCameraReady,
}: YudielScannerViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scannerRef = useRef<IScannerHandle | null>(null);
  const pausedRef = useRef(paused);
  const onDecodedRef = useRef(onDecoded);
  const onCameraReadyRef = useRef(onCameraReady);
  const mountedRef = useRef(true);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const devices = useDevices();
  const [wasmReady, setWasmReady] = useState(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onDecodedRef.current = onDecoded;
  }, [onDecoded]);

  useEffect(() => {
    onCameraReadyRef.current = onCameraReady;
  }, [onCameraReady]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const containerEl = containerRef.current;

    void ensureSelfHostedZXing(true).finally(() => {
      if (active) setWasmReady(true);
    });

    const fallbackReadyTimer = window.setTimeout(() => {
      if (active) setWasmReady(true);
    }, 1500);

    return () => {
      active = false;
      mountedRef.current = false;
      window.clearTimeout(fallbackReadyTimer);
      if (activeStreamRef.current) {
        for (const track of activeStreamRef.current.getTracks()) {
          track.stop();
        }
        activeStreamRef.current = null;
      }
      stopMediaElementTracks(null, containerEl);
    };
  }, []);

  useEffect(() => {
    const mapped = devices.map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
    }));
    onDevicesChange(mapped);
  }, [devices, onDevicesChange]);

  const constraints = useMemo<MediaTrackConstraints>(() => {
    if (activeDeviceId) {
      return {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        deviceId: { exact: activeDeviceId },
      };
    }
    // Prefer rear camera on mobile while falling back seamlessly to laptop front webcam
    return {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: { ideal: "environment" },
    };
  }, [activeDeviceId]);

  useEffect(() => {
    if (!wasmReady) return;

    let cancelled = false;
    let focusApplied = false;

    const reportReadyAndFocus = () => {
      if (cancelled || !mountedRef.current) return;
      const stream = scannerRef.current?.getStream();
      if (stream) {
        activeStreamRef.current = stream;
      }
      const videoTrack = stream?.getVideoTracks()[0];
      if (!videoTrack || videoTrack.readyState !== "live") return;

      if (!focusApplied) {
        focusApplied = true;
        try {
          const caps = videoTrack.getCapabilities?.() as
            | (MediaTrackCapabilities & { focusMode?: string[] })
            | undefined;
          if (caps?.focusMode?.includes("continuous")) {
            void videoTrack
              .applyConstraints({
                advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
              })
              .catch(() => undefined);
          }
        } catch {
          // Focus mode constraint not supported on all cameras.
        }
      }

      onCameraReadyRef.current(videoTrack.label || "Camera");
    };

    const videoEl = scannerRef.current?.getVideoElement();
    if (videoEl) {
      videoEl.addEventListener("playing", reportReadyAndFocus);
    }

    const pollId = window.setInterval(() => {
      const stream = scannerRef.current?.getStream();
      const videoTrack = stream?.getVideoTracks()[0];
      if (videoTrack && videoTrack.readyState === "live") {
        reportReadyAndFocus();
        window.clearInterval(pollId);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      if (videoEl) {
        videoEl.removeEventListener("playing", reportReadyAndFocus);
      }
      if (activeStreamRef.current) {
        for (const track of activeStreamRef.current.getTracks()) {
          track.stop();
        }
        activeStreamRef.current = null;
      }
    };
  }, [wasmReady, activeDeviceId]);

  // Secondary jsQR pass keeps QR detection reliable under glare/skew or slow BarcodeDetector warmup
  useEffect(() => {
    if (!wasmReady || typeof document === "undefined") return;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const scanFrameWithJsQr = () => {
      if (!mountedRef.current || pausedRef.current) return;
      const videoEl = scannerRef.current?.getVideoElement();
      if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
        return;
      }

      const maxDim = 720;
      const scale = Math.min(1, maxDim / Math.max(videoEl.videoWidth, videoEl.videoHeight));
      const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
      const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      try {
        ctx.drawImage(videoEl, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const decoded = jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
        const raw = normalizeScannedToken(decoded?.data ?? "");
        if (raw && !pausedRef.current) {
          onDecodedRef.current(raw);
        }
      } catch {
        // Ignore transient frame read failures while video metadata settles.
      }
    };

    const timerId = window.setInterval(scanFrameWithJsQr, 160);
    return () => {
      window.clearInterval(timerId);
    };
  }, [wasmReady, activeDeviceId]);

  const handleScan = useCallback((detectedCodes: IDetectedBarcode[]) => {
    if (pausedRef.current || !detectedCodes || detectedCodes.length === 0) return;
    for (const item of detectedCodes) {
      const raw = normalizeScannedToken(item?.rawValue ?? "");
      if (raw) {
        onDecodedRef.current(raw);
        return;
      }
    }
  }, []);

  const handleError = useCallback(
    (error: IScannerError) => {
      if (!mountedRef.current) return;
      // Only propagate real hardware/permission/context failures; keep live stream running on transient decode glitches
      if (!isFatalCameraError(error)) {
        return;
      }
      onError(error);
    },
    [onError]
  );

  return (
    <div ref={containerRef} className="h-full w-full">
      {wasmReady ? (
        <Scanner
          key={activeDeviceId || "auto-camera"}
          ref={scannerRef}
          formats={["qr_code"]}
          constraints={constraints}
          paused={false}
          retryDelay={SCANNER_RETRY_DELAY_MS}
          allowMultiple
          scanDelay={0}
          sound={false}
          components={{
            finder: false,
            torch: false,
            zoom: false,
            onOff: false,
          }}
          styles={{
            container: { width: "100%", height: "100%" },
            video: { width: "100%", height: "100%", objectFit: "contain" },
          }}
          onScan={handleScan}
          onError={handleError}
        />
      ) : (
        <div className="flex h-full min-h-60 items-center justify-center bg-[#243447] text-xs text-white font-mono">
          Preparing QR decoder...
        </div>
      )}
    </div>
  );
}
