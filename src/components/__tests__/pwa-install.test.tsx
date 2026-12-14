import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InstallAppCard } from "@/components/pwa/install-app-card";
import { PwaInstallProvider } from "@/components/pwa/pwa-install-provider";
import {
  detectStandaloneMode,
  INSTALL_DISMISS_COOLDOWN_MS,
  INSTALL_DISMISS_STORAGE_KEY,
  isDismissalActive,
  isIosSafariUserAgent,
  resolvePwaInstallState,
  shouldShowInstallSuggestion,
} from "@/lib/pwa/install-state";

describe("PWA Phase 2 — Install State Helpers & 7-Day Dismissal Cooldown", () => {
  it("resolves all four install states accurately", () => {
    expect(
      resolvePwaInstallState({
        isInstalled: true,
        hasDeferredPrompt: true,
        isIosSafari: true,
      })
    ).toBe("installed");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: true,
        isIosSafari: false,
      })
    ).toBe("prompt_ready");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: false,
        isIosSafari: true,
      })
    ).toBe("ios_instructions");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: false,
        isIosSafari: false,
      })
    ).toBe("unsupported");
  });

  it("detects standalone mode from matchMedia or navigator.standalone", () => {
    expect(
      detectStandaloneMode({
        matchMedia: () => ({ matches: true }),
        navigator: {},
      })
    ).toBe(true);

    expect(
      detectStandaloneMode({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: true },
      })
    ).toBe(true);

    expect(
      detectStandaloneMode({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: false },
      })
    ).toBe(false);
  });

  it("identifies iOS Safari accurately without misclassifying Chrome/Firefox on iOS or desktop", () => {
    const iosSafari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
    const iosChrome =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1";
    const desktopChrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    expect(isIosSafariUserAgent(iosSafari)).toBe(true);
    expect(isIosSafariUserAgent(iosChrome)).toBe(false);
    expect(isIosSafariUserAgent(desktopChrome)).toBe(false);
  });

  it("enforces an exact 7-day dismissal cooldown for automatic suggestions", () => {
    const baseMs = 1_700_000_000_000;
    expect(isDismissalActive(null, baseMs)).toBe(false);
    expect(isDismissalActive("bad", baseMs)).toBe(false);

    // 1 ms before 7 days: still suppressed
    expect(
      isDismissalActive(String(baseMs), baseMs + INSTALL_DISMISS_COOLDOWN_MS - 1)
    ).toBe(true);
    expect(
      shouldShowInstallSuggestion({
        installState: "prompt_ready",
        dismissedAtRaw: String(baseMs),
        nowMs: baseMs + INSTALL_DISMISS_COOLDOWN_MS - 1,
      })
    ).toBe(false);

    // Exactly at 7 days: eligible again
    expect(
      isDismissalActive(String(baseMs), baseMs + INSTALL_DISMISS_COOLDOWN_MS)
    ).toBe(false);
    expect(
      shouldShowInstallSuggestion({
        installState: "prompt_ready",
        dismissedAtRaw: String(baseMs),
        nowMs: baseMs + INSTALL_DISMISS_COOLDOWN_MS,
      })
    ).toBe(true);

    // Never show banner when installed or unsupported
    expect(
      shouldShowInstallSuggestion({
        installState: "installed",
        dismissedAtRaw: null,
        nowMs: baseMs,
      })
    ).toBe(false);
    expect(
      shouldShowInstallSuggestion({
        installState: "unsupported",
        dismissedAtRaw: null,
        nowMs: baseMs,
      })
    ).toBe(false);
  });
});

describe("PWA Phase 2 — Install Provider, Auto Suggestion & Settings Card", () => {
  const originalMatchMedia = window.matchMedia;
  const originalUserAgent = navigator.userAgent;

  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        media: "(display-mode: standalone)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: originalUserAgent,
    });
  });

  it("shows fallback message on unsupported browsers and keeps auto suggestion hidden", () => {
    render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Student Portal" />
      </PwaInstallProvider>
    );

    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
    expect(screen.getByTestId("install-app-card")).toBeTruthy();
    expect(screen.getByText(/Browser Mode/i)).toBeTruthy();
    expect(
      screen.getByText(/Continue using MessMate normally in the browser/i)
    ).toBeTruthy();
  });

  it("handles beforeinstallprompt, invokes prompt() on click, and respects 7-day dismissal", async () => {
    const promptMock = vi.fn().mockResolvedValue(undefined);
    const preventDefaultMock = vi.fn();

    render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Admin Command" />
      </PwaInstallProvider>
    );

    await act(async () => {
      const evt = new Event("beforeinstallprompt") as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
      };
      evt.preventDefault = preventDefaultMock;
      evt.prompt = promptMock;
      evt.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
      window.dispatchEvent(evt);
    });

    expect(preventDefaultMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("pwa-install-suggestion")).toBeTruthy();
    expect(screen.getByText(/Install Ready/i)).toBeTruthy();

    // Dismissing suggestion hides banner and saves cooldown timestamp
    fireEvent.click(screen.getByRole("button", { name: /Not now/i }));
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
    expect(window.localStorage.getItem(INSTALL_DISMISS_STORAGE_KEY)).toBeTruthy();
    // Permanent Settings card remains visible
    expect(screen.getByTestId("install-app-card")).toBeTruthy();

    // Re-fire beforeinstallprompt while within 7-day cooldown -> suggestion stays hidden
    await act(async () => {
      const evt = new Event("beforeinstallprompt") as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
      };
      evt.prompt = promptMock;
      evt.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(evt);
    });
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();

    // Clicking permanent Install MessMate button in Settings triggers browser prompt cleanly
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Install MessMate/i }));
    });
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Installed$/i)).toBeTruthy();
  });

  it("shows iOS Safari Add to Home Screen instructions in both suggestion and Settings card", () => {
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    });

    render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Student Portal" />
      </PwaInstallProvider>
    );

    expect(screen.getByTestId("pwa-install-suggestion")).toBeTruthy();
    expect(screen.getByText(/Add MessMate to Home Screen/i)).toBeTruthy();
    expect(screen.getByText(/Add to Home Screen on iOS Safari/i)).toBeTruthy();
  });

  it("shows Installed state and hides auto suggestion when running in standalone mode", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: true,
        media: "(display-mode: standalone)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Student Portal" />
      </PwaInstallProvider>
    );

    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
    expect(screen.getByText(/^Installed$/i)).toBeTruthy();
    expect(screen.getByText(/already installed and running as a standalone app/i)).toBeTruthy();
  });
});
