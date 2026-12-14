"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { InstallSuggestionBanner } from "@/components/pwa/install-suggestion-banner";
import {
  clearInstallDismissedAt,
  detectStandaloneMode,
  isDismissalActive,
  isIosSafariUserAgent,
  type PwaInstallState,
  readInstallDismissedAt,
  recordInstallDismissedAt,
  resolvePwaInstallState,
  shouldShowInstallSuggestion,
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
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [hasDeferredPrompt, setHasDeferredPrompt] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [dismissedAtRaw, setDismissedAtRaw] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<"accepted" | "dismissed" | "unavailable" | null>(
    null
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone = detectStandaloneMode(window);
    setIsInstalled(standalone);
    setIsIosSafari(
      isIosSafariUserAgent(window.navigator.userAgent, window.navigator.maxTouchPoints)
    );
    setDismissedAtRaw(readInstallDismissedAt(window.localStorage));

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        deferredPromptRef.current = null;
        setHasDeferredPrompt(false);
      }
    };
    mediaQuery?.addEventListener?.("change", onDisplayModeChange);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setHasDeferredPrompt(true);
    };

    const onAppInstalled = () => {
      deferredPromptRef.current = null;
      setHasDeferredPrompt(false);
      setIsInstalled(true);
      setLastOutcome("accepted");
      clearInstallDismissedAt(window.localStorage);
      setDismissedAtRaw(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      mediaQuery?.removeEventListener?.("change", onDisplayModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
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
    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) {
      setLastOutcome("unavailable");
      return "unavailable" as const;
    }

    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPromptRef.current = null;
      setHasDeferredPrompt(false);
      setLastOutcome(choice.outcome);

      if (choice.outcome === "accepted") {
        setIsInstalled(true);
        if (typeof window !== "undefined") {
          clearInstallDismissedAt(window.localStorage);
        }
        setDismissedAtRaw(null);
      } else {
        dismissSuggestion();
      }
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
    isIosSafari,
  });

  const isSuggestionDismissed = isDismissalActive(dismissedAtRaw);
  const showSuggestion = shouldShowInstallSuggestion({
    installState,
    dismissedAtRaw,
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
