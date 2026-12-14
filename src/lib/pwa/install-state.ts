export const INSTALL_DISMISS_STORAGE_KEY = "messmate_pwa_install_dismissed_at";
export const INSTALL_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const BANNER_SUPPRESSED_ROUTES = ["/qr", "/admin/scanner"] as const;

export type PwaInstallState =
  | "installed"
  | "prompt_ready"
  | "ios_instructions"
  | "unsupported";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StandaloneDetectableWindow {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: {
    standalone?: boolean;
    userAgent?: string;
    maxTouchPoints?: number;
  };
}

export function detectStandaloneMode(win?: StandaloneDetectableWindow | null): boolean {
  if (!win) return false;
  const displayStandalone = Boolean(win.matchMedia?.("(display-mode: standalone)")?.matches);
  const iosStandalone = Boolean(win.navigator?.standalone);
  return displayStandalone || iosStandalone;
}

function parseIosVersion(userAgent: string): { major: number; minor: number } | null {
  const match = /\b(?:CPU (?:iPhone )?OS|iPhone OS|iPad; CPU OS) (\d+)[_.](\d+)/i.exec(userAgent);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return null;
  return { major, minor };
}

/**
 * Detects iOS/iPadOS browsers that support "Add to Home Screen":
 * - All iOS browsers (Safari, Chrome CriOS, Edge EdgiOS, Firefox FxiOS) on iOS 16.4+ and iPadOS
 * - Safari on earlier iOS versions
 */
export function supportsIosHomeScreenInstall(userAgent: string, maxTouchPoints = 0): boolean {
  if (!userAgent) return false;
  const isAppleTouchDevice =
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (!isAppleTouchDevice) return false;

  const isThirdPartyIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(userAgent);
  if (!isThirdPartyIosBrowser) {
    return true;
  }

  // On iOS 16.4+, third-party browsers (Chrome, Edge, Firefox) support Add to Home Screen.
  const ver = parseIosVersion(userAgent);
  if (!ver) {
    // iPadOS Chrome/Edge/Firefox or bare iOS UA without OS token -> allow modern Add to Home Screen guidance
    return true;
  }
  return ver.major > 16 || (ver.major === 16 && ver.minor >= 4);
}

export function resolvePwaInstallState(params: {
  isInstalled: boolean;
  hasDeferredPrompt: boolean;
  supportsIosInstall: boolean;
}): PwaInstallState {
  if (params.isInstalled) return "installed";
  if (params.hasDeferredPrompt) return "prompt_ready";
  if (params.supportsIosInstall) return "ios_instructions";
  return "unsupported";
}

export function shouldShowBannerOnPath(pathname: string | null | undefined): boolean {
  const normalized = (pathname ?? "/").split("?")[0] || "/";
  return !BANNER_SUPPRESSED_ROUTES.some(
    (route) => normalized === route || normalized.startsWith(`${route}/`)
  );
}

export function isDismissalActive(
  dismissedAtRaw: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!dismissedAtRaw) return false;
  const ts = Number(dismissedAtRaw);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  if (ts > nowMs) return true;
  return nowMs - ts < INSTALL_DISMISS_COOLDOWN_MS;
}

export function shouldShowInstallSuggestion(params: {
  installState: PwaInstallState;
  dismissedAtRaw: string | null | undefined;
  pathname?: string | null;
  nowMs?: number;
}): boolean {
  if (!shouldShowBannerOnPath(params.pathname)) {
    return false;
  }
  if (params.installState === "installed" || params.installState === "unsupported") {
    return false;
  }
  return !isDismissalActive(params.dismissedAtRaw, params.nowMs);
}

export function readInstallDismissedAt(storage?: StorageLike | null): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(INSTALL_DISMISS_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function recordInstallDismissedAt(
  storage?: StorageLike | null,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(INSTALL_DISMISS_STORAGE_KEY, String(nowMs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearInstallDismissedAt(storage?: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(INSTALL_DISMISS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
