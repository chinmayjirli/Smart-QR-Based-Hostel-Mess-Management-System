"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { Download, Share, X } from "lucide-react";
import { usePwaInstall } from "@/components/pwa/pwa-install-provider";
import { Button } from "@/components/ui/button";
import { shouldShowBannerOnPath } from "@/lib/pwa/install-state";

export function InstallSuggestionBanner() {
  const pathname = usePathname();
  const { installState, shouldShowSuggestion, installing, triggerInstall, dismissSuggestion } =
    usePwaInstall();

  if (!shouldShowBannerOnPath(pathname) || !shouldShowSuggestion) {
    return null;
  }

  return (
    <aside
      data-testid="pwa-install-suggestion"
      aria-label="Install MessMate App"
      className="fixed bottom-20 right-4 left-4 sm:left-auto sm:w-80 lg:bottom-5 z-40 rounded-md border border-light-outline-variant bg-light-surface p-3.5 shadow-lg animate-surface-enter"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded bg-light-primary-soft text-light-primary"
            aria-hidden="true"
          >
            {installState === "ios_instructions" ? (
              <Share className="h-4 w-4" />
            ) : (
              <Download className="h-4 w-4" />
            )}
          </span>
          <div className="min-w-0">
            <p className="font-label text-label-md text-light-on-surface">
              {installState === "ios_instructions"
                ? "Add MessMate to Home Screen"
                : "Install MessMate App"}
            </p>
            <p className="mt-0.5 font-body text-xs text-light-on-surface-variant">
              {installState === "ios_instructions"
                ? 'Tap the Share button in your browser and choose "Add to Home Screen".'
                : "Quick access on mobile and desktop without opening a browser tab."}
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-label="Dismiss install suggestion"
          onClick={dismissSuggestion}
          className="rounded p-1 text-light-on-surface-variant hover:bg-light-surface-subtle hover:text-light-on-surface"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={dismissSuggestion}>
          Not now
        </Button>
        {installState === "prompt_ready" && (
          <Button
            type="button"
            size="sm"
            disabled={installing}
            onClick={() => void triggerInstall()}
          >
            {installing ? "Installing..." : "Install App"}
          </Button>
        )}
      </div>
    </aside>
  );
}
