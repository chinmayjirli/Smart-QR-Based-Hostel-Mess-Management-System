"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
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
  normalizeScannedToken,
} from "@/lib/scanner/camera-errors";

const locateSelfHostedWasm = (path: string, prefix: string): string => {
  if (path.endsWith(".wasm")) {
    return "/wasm/zxing_reader.wasm";
  }
  return `${prefix}${path}`;
};

let zxingPrepared = false;
function ensureSelfHostedZXing(fireImmediately: boolean): void {
  if (typeof window === "undefined") return;
  if (!zxingPrepared || fireImmediately) {
    zxingPrepared = true;
    try {
      const maybePromise = prepareZXingModule({
        overrides: { locateFile: locateSelfHostedWasm },
        fireImmediately,
      });
      if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === "function") {
        void (maybePromise as Promise<unknown>).catch(() => {
          // Non-fatal: scanner will retry module instantiation on first detection cycle.
        });
      }
    } catch {
      // Non-fatal during unit test / stubbed environment.
    }
  }
}

ensureSelfHostedZXing(false);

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

function stopMediaElementTracks(handle: IScannerHandle | null): void {
  if (!handle) return;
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

export function YudielScannerView({
  activeDeviceId,
  paused,
  onDecoded,
  onError,
  onDevicesChange,
  onCameraReady,
}: YudielScannerViewProps) {
  const scannerRef = useRef<IScannerHandle | null>(null);
  const devices = useDevices();

  useEffect(() => {
    ensureSelfHostedZXing(true);
    const scannerHandle = scannerRef.current;
    return () => {
      stopMediaElementTracks(scannerHandle);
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
    const base: MediaTrackConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: undefined,
    };
    if (activeDeviceId) {
      return {
        ...base,
        deviceId: { exact: activeDeviceId },
      };
    }
    return base;
  }, [activeDeviceId]);

  useEffect(() => {
    if (paused) return;

    let cancelled = false;
    const reportReadyLabel = () => {
      if (cancelled) return;
      const stream = scannerRef.current?.getStream();
      const videoTrack = stream?.getVideoTracks()[0];
      if (videoTrack) {
        onCameraReady(videoTrack.label || "Webcam");
      }
    };

    const videoEl = scannerRef.current?.getVideoElement();
    if (videoEl) {
      videoEl.addEventListener("playing", reportReadyLabel);
    }

    const pollId = window.setInterval(() => {
      const stream = scannerRef.current?.getStream();
      const videoTrack = stream?.getVideoTracks()[0];
      if (videoTrack && videoTrack.readyState === "live") {
        reportReadyLabel();
        window.clearInterval(pollId);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      if (videoEl) {
        videoEl.removeEventListener("playing", reportReadyLabel);
      }
    };
  }, [paused, activeDeviceId, onCameraReady]);

  const handleScan = useCallback(
    (detectedCodes: IDetectedBarcode[]) => {
      if (paused || !detectedCodes || detectedCodes.length === 0) return;
      const raw = normalizeScannedToken(detectedCodes[0]?.rawValue ?? "");
      if (!raw) return;
      onDecoded(raw);
    },
    [paused, onDecoded],
  );

  const handleError = useCallback(
    (error: IScannerError) => {
      onError(error);
    },
    [onError],
  );

  return (
    <Scanner
      ref={scannerRef}
      formats={["qr_code"]}
      constraints={constraints}
      paused={paused}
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
        video: { width: "100%", height: "100%", objectFit: "cover" },
      }}
      onScan={handleScan}
      onError={handleError}
    />
  );
}
