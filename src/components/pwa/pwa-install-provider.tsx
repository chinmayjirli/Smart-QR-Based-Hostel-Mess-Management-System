"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { InstallSuggestionBanner } from "@/components/pwa/install-suggestion-banner";
import {
  clearInstallDismissedAt,
  detectStandaloneMode,
  isDismissalActive,
  type PwaInstallState,
  readInstallDismissedAt,
  recordInstallDismissedAt,
  resolvePwaInstallState,
  shouldShowInstallSuggestion,
  supportsIosHomeScreenInstall,
} from "@/lib/pwa/install-state";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PwaInstallContextValue {
  installState: PwaInstallState;
  isInstalled: boolean;
  canPromptInstall: boolean;
  isSuggestionDismissed: boolean;
  shouldShowSuggestion: boolean;
  installing: boolean;
  lastOutcome: "accepted" | "dismissed" | "unavailable" | null;
  triggerInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismissSuggestion: () => void;
}

// Module-level capture: browsers fire beforeinstallprompt once, often before React hydrates.
let deferredPromptEvent: BeforeInstallPromptEvent | null = null;
let capturedAppInstalled = false;
const storeListeners = new Set<() => void>();

function notifyStoreListeners() {
  storeListeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPromptEvent = event as BeforeInstallPromptEvent;
    notifyStoreListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredPromptEvent = null;
    capturedAppInstalled = true;
    clearInstallDismissedAt(window.localStorage);
    notifyStoreListeners();
  });
}

export function resetPwaInstallStoreForTesting() {
  deferredPromptEvent = null;
  capturedAppInstalled = false;
  notifyStoreListeners();
}

const PwaInstallContext = createContext<PwaInstallContextValue | null>(null);

const FALLBACK_CONTEXT: PwaInstallContextValue = {
  installState: "unsupported",
  isInstalled: false,
  canPromptInstall: false,
  isSuggestionDismissed: false,
  shouldShowSuggestion: false,
  installing: false,
  lastOutcome: null,
  triggerInstall: async () => "unavailable",
  dismissSuggestion: () => undefined,
};

export function usePwaInstall(): PwaInstallContextValue {
  return useContext(PwaInstallContext) ?? FALLBACK_CONTEXT;
}

export function PwaInstallProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [hasDeferredPrompt, setHasDeferredPrompt] = useState(
    () => deferredPromptEvent !== null
  );
  const [isInstalled, setIsInstalled] = useState(() => capturedAppInstalled);
  const [supportsIosInstall, setSupportsIosInstall] = useState(false);
  const [dismissedAtRaw, setDismissedAtRaw] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<"accepted" | "dismissed" | "unavailable" | null>(
    null
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncFromStore = () => {
      const standalone = capturedAppInstalled || detectStandaloneMode(window);
      setIsInstalled(standalone);
      setHasDeferredPrompt(deferredPromptEvent !== null && !standalone);
      if (capturedAppInstalled) {
        setLastOutcome("accepted");
        setDismissedAtRaw(null);
      }
    };

    syncFromStore();
    setSupportsIosInstall(
      supportsIosHomeScreenInstall(window.navigator.userAgent, window.navigator.maxTouchPoints)
    );
    setDismissedAtRaw(readInstallDismissedAt(window.localStorage));

    storeListeners.add(syncFromStore);

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        capturedAppInstalled = true;
        deferredPromptEvent = null;
        syncFromStore();
      }
    };
    mediaQuery?.addEventListener?.("change", onDisplayModeChange);

    return () => {
      storeListeners.delete(syncFromStore);
      mediaQuery?.removeEventListener?.("change", onDisplayModeChange);
    };
  }, []);

  const dismissSuggestion = useCallback(() => {
    const nowMs = Date.now();
    if (typeof window !== "undefined") {
      recordInstallDismissedAt(window.localStorage, nowMs);
    }
    setDismissedAtRaw(String(nowMs));
  }, []);

  const triggerInstall = useCallback(async () => {
    const promptEvent = deferredPromptEvent;
    if (!promptEvent) {
      setLastOutcome("unavailable");
      return "unavailable" as const;
    }

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPromptEvent = null;
      setHasDeferredPrompt(false);
      setLastOutcome(choice.outcome);

      if (choice.outcome === "accepted") {
        capturedAppInstalled = true;
        setIsInstalled(true);
        if (typeof window !== "undefined") {
          clearInstallDismissedAt(window.localStorage);
        }
        setDismissedAtRaw(null);
      } else {
        dismissSuggestion();
      }
      notifyStoreListeners();
      return choice.outcome;
    } catch {
      setLastOutcome("unavailable");
      return "unavailable" as const;
    } finally {
      setInstalling(false);
    }
  }, [dismissSuggestion]);

  const installState = resolvePwaInstallState({
    isInstalled,
    hasDeferredPrompt,
    supportsIosInstall,
  });

  const isSuggestionDismissed = isDismissalActive(dismissedAtRaw);
  const showSuggestion = shouldShowInstallSuggestion({
    installState,
    dismissedAtRaw,
    pathname,
  });

  const value = useMemo<PwaInstallContextValue>(
    () => ({
      installState,
      isInstalled,
      canPromptInstall: hasDeferredPrompt && !isInstalled,
      isSuggestionDismissed,
      shouldShowSuggestion: showSuggestion,
      installing,
      lastOutcome,
      triggerInstall,
      dismissSuggestion,
    }),
    [
      dismissSuggestion,
      hasDeferredPrompt,
      installState,
      installing,
      isInstalled,
      isSuggestionDismissed,
      lastOutcome,
      showSuggestion,
      triggerInstall,
    ]
  );

  return (
    <PwaInstallContext.Provider value={value}>
      {children}
      <InstallSuggestionBanner />
    </PwaInstallContext.Provider>
  );
}
