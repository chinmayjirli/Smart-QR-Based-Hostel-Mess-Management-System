import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPathnameRef } = vi.hoisted(() => ({
  mockPathnameRef: { current: "/dashboard" as string | null },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathnameRef.current,
}));

import { InstallAppCard } from "@/components/pwa/install-app-card";
import {
  PwaInstallProvider,
  resetPwaInstallStoreForTesting,
} from "@/components/pwa/pwa-install-provider";
import {
  detectStandaloneMode,
  INSTALL_DISMISS_COOLDOWN_MS,
  INSTALL_DISMISS_STORAGE_KEY,
  isDismissalActive,
  resolvePwaInstallState,
  shouldShowBannerOnPath,
  shouldShowInstallSuggestion,
  supportsIosHomeScreenInstall,
} from "@/lib/pwa/install-state";

describe("PWA Phase 2 — Install State, Path Suppression, and iOS 16.4+ Support", () => {
  it("resolves all four install states accurately", () => {
    expect(
      resolvePwaInstallState({
        isInstalled: true,
        hasDeferredPrompt: true,
        supportsIosInstall: true,
      })
    ).toBe("installed");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: true,
        supportsIosInstall: false,
      })
    ).toBe("prompt_ready");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: false,
        supportsIosInstall: true,
      })
    ).toBe("ios_instructions");

    expect(
      resolvePwaInstallState({
        isInstalled: false,
        hasDeferredPrompt: false,
        supportsIosInstall: false,
      })
    ).toBe("unsupported");
  });

  it("suppresses install banner on /qr and /admin/scanner while allowing other pages", () => {
    expect(shouldShowBannerOnPath("/qr")).toBe(false);
    expect(shouldShowBannerOnPath("/qr/live")).toBe(false);
    expect(shouldShowBannerOnPath("/admin/scanner")).toBe(false);
    expect(shouldShowBannerOnPath("/admin/scanner?gate=1")).toBe(false);

    expect(shouldShowBannerOnPath("/dashboard")).toBe(true);
    expect(shouldShowBannerOnPath("/settings")).toBe(true);
    expect(shouldShowBannerOnPath("/admin/settings")).toBe(true);

    expect(
      shouldShowInstallSuggestion({
        installState: "prompt_ready",
        dismissedAtRaw: null,
        pathname: "/qr",
      })
    ).toBe(false);
    expect(
      shouldShowInstallSuggestion({
        installState: "ios_instructions",
        dismissedAtRaw: null,
        pathname: "/admin/scanner",
      })
    ).toBe(false);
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

  it("supports iOS 16.4+ in Safari, Chrome (CriOS), Edge (EdgiOS), Firefox (FxiOS), and iPadOS", () => {
    const ios17Safari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
    const ios164Chrome =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1";
    const ios17Edge =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/126.2592.78 Mobile/15E148 Safari/604.1";
    const ios17Firefox =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/604.1";
    const ios15Chrome =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/110.0.0.0 Mobile/15E148 Safari/604.1";
    const desktopChrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

    expect(supportsIosHomeScreenInstall(ios17Safari)).toBe(true);
    expect(supportsIosHomeScreenInstall(ios164Chrome)).toBe(true);
    expect(supportsIosHomeScreenInstall(ios17Edge)).toBe(true);
    expect(supportsIosHomeScreenInstall(ios17Firefox)).toBe(true);
    expect(supportsIosHomeScreenInstall("Macintosh", 5)).toBe(true);
    expect(supportsIosHomeScreenInstall(ios15Chrome)).toBe(false);
    expect(supportsIosHomeScreenInstall(desktopChrome)).toBe(false);
  });

  it("enforces an exact 7-day dismissal cooldown for automatic suggestions", () => {
    const baseMs = 1_700_000_000_000;
    expect(isDismissalActive(null, baseMs)).toBe(false);
    expect(isDismissalActive("bad", baseMs)).toBe(false);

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
  });
});

describe("PWA Phase 2 — Module-Level Capture, Banner Suppression, iOS Neutral Wording & Cards", () => {
  const originalMatchMedia = window.matchMedia;
  const originalUserAgent = navigator.userAgent;

  beforeEach(() => {
    window.localStorage.clear();
    mockPathnameRef.current = "/dashboard";
    resetPwaInstallStoreForTesting();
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
    resetPwaInstallStoreForTesting();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value: originalUserAgent,
    });
  });

  it("captures beforeinstallprompt and appinstalled at module level even BEFORE mount", async () => {
    const promptMock = vi.fn().mockResolvedValue(undefined);
    const preventDefaultMock = vi.fn();

    // Fire beforeinstallprompt prior to mounting PwaInstallProvider
    const preMountEvent = new Event("beforeinstallprompt") as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    };
    preMountEvent.preventDefault = preventDefaultMock;
    preMountEvent.prompt = promptMock;
    preMountEvent.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
    window.dispatchEvent(preMountEvent);
    expect(preventDefaultMock).toHaveBeenCalledTimes(1);

    render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Student Portal" />
      </PwaInstallProvider>
    );

    expect(screen.getByTestId("pwa-install-suggestion")).toBeTruthy();
    expect(screen.getByText(/Install Ready/i)).toBeTruthy();

    // Firing appinstalled at module level updates mounted provider immediately to Installed
    await act(async () => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
    expect(screen.getByText(/^Installed$/i)).toBeTruthy();
  });

  it("never shows the floating install banner on /qr or /admin/scanner", () => {
    const preMountEvent = new Event("beforeinstallprompt") as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    };
    preMountEvent.preventDefault = vi.fn();
    preMountEvent.prompt = vi.fn();
    preMountEvent.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
    window.dispatchEvent(preMountEvent);

    mockPathnameRef.current = "/qr";
    const { rerender } = render(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Student Portal" />
      </PwaInstallProvider>
    );
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();

    mockPathnameRef.current = "/admin/scanner";
    rerender(
      <PwaInstallProvider>
        <InstallAppCard portalLabel="Admin Command" />
      </PwaInstallProvider>
    );
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
  });

  it("shows Add to Home Screen instructions on iOS 16.4+ Chrome/Edge/Firefox with browser-neutral wording", () => {
    const iosBrowsers = [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 EdgiOS/126.0 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 FxiOS/127.0 Mobile/15E148 Safari/604.1",
    ];

    for (const ua of iosBrowsers) {
      cleanup();
      Object.defineProperty(window.navigator, "userAgent", {
        configurable: true,
        value: ua,
      });

      const { container } = render(
        <PwaInstallProvider>
          <InstallAppCard portalLabel="Student Portal" />
        </PwaInstallProvider>
      );

      expect(screen.getByTestId("pwa-install-suggestion")).toBeTruthy();
      expect(screen.getByText(/Add MessMate to Home Screen/i)).toBeTruthy();
      expect(screen.getByText(/Add to Home Screen on iOS \/ iPadOS/i)).toBeTruthy();
      expect(container.textContent).not.toMatch(/Safari/i);
    }
  });

  it("respects 7-day dismissal cooldown and keeps fallback Settings card visible", async () => {
    const promptMock = vi.fn().mockResolvedValue(undefined);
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
      evt.preventDefault = vi.fn();
      evt.prompt = promptMock;
      evt.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(evt);
    });

    fireEvent.click(screen.getByRole("button", { name: /Not now/i }));
    expect(screen.queryByTestId("pwa-install-suggestion")).toBeNull();
    expect(window.localStorage.getItem(INSTALL_DISMISS_STORAGE_KEY)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Install MessMate/i }));
    });
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Installed$/i)).toBeTruthy();
  });
});
