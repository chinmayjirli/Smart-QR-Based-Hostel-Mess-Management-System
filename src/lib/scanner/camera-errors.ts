export type ScannerCameraStatus =
  "idle" | "starting" | "scanning" | "paused" | "blocked" | "no-camera";

export type CameraErrorKind =
  | "permission-denied"
  | "no-camera"
  | "in-use"
  | "overconstrained"
  | "insecure-context"
  | "unsupported"
  | "unknown";

export interface FriendlyCameraError {
  kind: CameraErrorKind;
  title: string;
  message: string;
  instructions: string[];
  status: ScannerCameraStatus;
}

export const DUPLICATE_SCAN_WINDOW_MS = 3000;
export const VISIBILITY_RELEASE_MS = 60_000;
export const VALID_PAUSE_RESUME_MS = 2500;
export const INVALID_PAUSE_RESUME_MS = 4000;
export const SCANNER_RETRY_DELAY_MS = 100;
export const SCANNER_DEVICE_STORAGE_KEY = "messmate.scanner.deviceId";
export const SCANNER_SOUND_STORAGE_KEY = "messmate.scanner.soundEnabled";

export function normalizeScannedToken(raw: string): string {
  return raw.trim();
}

export function shouldIgnoreDuplicateScan(
  lastToken: string | null,
  lastScanAtMs: number,
  incomingToken: string,
  nowMs: number,
  windowMs: number = DUPLICATE_SCAN_WINDOW_MS
): boolean {
  if (!lastToken) return false;
  const normalized = normalizeScannedToken(incomingToken);
  if (!normalized || normalized !== lastToken) return false;
  return nowMs - lastScanAtMs < windowMs;
}

export function getCameraErrorDetails(error: unknown): FriendlyCameraError {
  const errObj =
    typeof error === "object" && error !== null
      ? (error as { kind?: unknown; name?: unknown; message?: unknown; cause?: unknown })
      : null;

  const rawKind = typeof errObj?.kind === "string" ? errObj.kind : "";
  const causeObj =
    typeof errObj?.cause === "object" && errObj.cause !== null
      ? (errObj.cause as { name?: unknown; message?: unknown })
      : null;
  const errName = String(causeObj?.name ?? errObj?.name ?? "");
  const errMessage = String(causeObj?.message ?? errObj?.message ?? "");
  const lower = `${rawKind} ${errName} ${errMessage}`.toLowerCase();

  if (
    rawKind === "insecure-context" ||
    lower.includes("secure context") ||
    lower.includes("https")
  ) {
    return {
      kind: "insecure-context",
      title: "HTTPS or localhost required",
      message: "Browsers block camera access on insecure HTTP origins.",
      instructions: [
        "Open MessMate on https:// or http://localhost (127.0.0.1).",
        "If testing from another device on Wi-Fi, use an HTTPS tunnel or the Paste QR token / Manual Lookup tools.",
      ],
      status: "blocked",
    };
  }

  if (
    rawKind === "unsupported" ||
    lower.includes("mediadevices") ||
    lower.includes("not supported")
  ) {
    return {
      kind: "unsupported",
      title: "Camera API unsupported in this browser",
      message: "This browser does not expose camera capture APIs.",
      instructions: [
        "Open /admin/scanner in an up-to-date Chrome, Edge, or Brave browser.",
        "You can still use Paste QR token or Manual Lookup below.",
      ],
      status: "no-camera",
    };
  }

  if (
    rawKind === "permission-denied" ||
    rawKind === "security" ||
    errName === "NotAllowedError" ||
    errName === "PermissionDeniedError" ||
    errName === "SecurityError" ||
    lower.includes("permission denied")
  ) {
    return {
      kind: "permission-denied",
      title: "Camera permission blocked",
      message: "Allow camera access for this site so the gate scanner can start.",
      instructions: [
        "Chrome / Edge: Click the site settings icon beside the address bar, set Camera to Allow, and click Start Camera Scanner again.",
        "Brave: Click the lock/tune icon beside localhost and allow Camera, and check brave://settings/content/camera.",
        "Windows: Open Settings > Privacy & security > Camera and turn on 'Camera access' and 'Let desktop apps access your camera'.",
      ],
      status: "blocked",
    };
  }

  if (
    rawKind === "no-camera" ||
    errName === "NotFoundError" ||
    errName === "DevicesNotFoundError"
  ) {
    return {
      kind: "no-camera",
      title: "No camera detected",
      message: "No webcam or video input device was found on this computer.",
      instructions: [
        "Connect or enable your laptop webcam or USB camera and try again.",
        "Meanwhile, use Paste QR token or Manual Lookup & Overrides below.",
      ],
      status: "no-camera",
    };
  }

  if (
    rawKind === "in-use" ||
    errName === "NotReadableError" ||
    errName === "TrackStartError" ||
    errName === "AbortError"
  ) {
    return {
      kind: "in-use",
      title: "Camera busy in another app",
      message:
        "Another application (such as Zoom, Google Meet, Microsoft Teams, or another tab) is using the camera.",
      instructions: [
        "Close or leave any active video call or camera app.",
        "Click Start Camera Scanner again to acquire the webcam.",
      ],
      status: "blocked",
    };
  }

  if (
    rawKind === "overconstrained" ||
    errName === "OverconstrainedError" ||
    errName === "ConstraintNotSatisfiedError"
  ) {
    return {
      kind: "overconstrained",
      title: "Selected camera unavailable",
      message: "The previously selected camera device is no longer available.",
      instructions: [
        "Switch the Camera selector to Default Camera and press Start Camera Scanner.",
      ],
      status: "no-camera",
    };
  }

  return {
    kind: "unknown",
    title: "Unable to start camera",
    message: errMessage || "Unexpected error while opening the camera stream.",
    instructions: ["Retry starting the camera, or use Paste QR token / Manual Lookup below."],
    status: "blocked",
  };
}

export function isFatalCameraError(error: unknown): boolean {
  const errObj =
    typeof error === "object" && error !== null
      ? (error as { kind?: unknown; name?: unknown; message?: unknown; cause?: unknown })
      : null;
  const rawKind = typeof errObj?.kind === "string" ? errObj.kind : "";
  const causeObj =
    typeof errObj?.cause === "object" && errObj.cause !== null
      ? (errObj.cause as { name?: unknown; message?: unknown })
      : null;
  const errName = String(causeObj?.name ?? errObj?.name ?? "");
  const errMessage = String(causeObj?.message ?? errObj?.message ?? "").toLowerCase();

  if (
    [
      "permission-denied",
      "no-camera",
      "in-use",
      "overconstrained",
      "insecure-context",
      "unsupported",
      "security",
      "aborted",
    ].includes(rawKind)
  ) {
    return true;
  }

  if (
    [
      "NotAllowedError",
      "PermissionDeniedError",
      "SecurityError",
      "NotFoundError",
      "DevicesNotFoundError",
      "NotReadableError",
      "TrackStartError",
      "OverconstrainedError",
      "ConstraintNotSatisfiedError",
      "AbortError",
    ].includes(errName)
  ) {
    return true;
  }

  return (
    errMessage.includes("permission") ||
    errMessage.includes("secure context") ||
    errMessage.includes("stream api") ||
    errMessage.includes("timed out")
  );
}

export function getCameraStatusBadge(status: ScannerCameraStatus): {
  label: string;
  tone: "green" | "yellow" | "red" | "slate";
} {
  switch (status) {
    case "scanning":
      return { label: "Scanning", tone: "green" };
    case "starting":
      return { label: "Starting camera", tone: "yellow" };
    case "paused":
      return { label: "Paused", tone: "yellow" };
    case "blocked":
      return { label: "Camera blocked", tone: "red" };
    case "no-camera":
      return { label: "No camera", tone: "red" };
    case "idle":
    default:
      return { label: "Idle", tone: "slate" };
  }
}
