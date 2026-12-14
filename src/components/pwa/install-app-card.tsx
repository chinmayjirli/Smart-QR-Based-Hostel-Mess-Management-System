"use client";

import React from "react";
import { CheckCircle2, Download, Monitor, Share } from "lucide-react";
import { usePwaInstall } from "@/components/pwa/pwa-install-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function InstallAppCard({ portalLabel = "MessMate Portal" }: { portalLabel?: string }) {
  const { installState, installing, lastOutcome, triggerInstall } = usePwaInstall();

  const statusBadge =
    installState === "installed" ? (
      <Badge variant="success">Installed</Badge>
    ) : installState === "prompt_ready" ? (
      <Badge variant="default">Install Ready</Badge>
    ) : installState === "ios_instructions" ? (
      <Badge variant="warning">iOS Home Screen</Badge>
    ) : (
      <Badge variant="outline">Browser Mode</Badge>
    );

  return (
    <Card data-testid="install-app-card">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Install MessMate App</CardTitle>
          <CardDescription>
            {portalLabel} works directly in normal browsers (including college lab PCs) or as an
            installed desktop/mobile app.
          </CardDescription>
        </div>
        {statusBadge}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {installState === "installed" && (
          <div className="flex items-start gap-2.5 rounded-md border border-light-success bg-light-success-container p-3 text-light-on-success-container">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>MessMate is already installed and running as a standalone app on this device.</span>
          </div>
        )}

        {installState === "prompt_ready" && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-light-outline-variant bg-light-surface-subtle p-3">
            <div className="flex items-center gap-2.5 text-light-on-surface">
              <Download className="h-4 w-4 shrink-0 text-light-primary" />
              <span>Your browser supports one-click app installation on this device.</span>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => void triggerInstall()}
            >
              <Download className="h-4 w-4" />
              {installing ? "Opening Prompt..." : "Install MessMate"}
            </Button>
          </div>
        )}

        {installState === "ios_instructions" && (
          <div className="space-y-1.5 rounded-md border border-light-outline-variant bg-light-surface-subtle p-3 text-light-on-surface">
            <p className="flex items-center gap-2 font-semibold">
              <Share className="h-4 w-4 text-light-primary" />
              <span>Add to Home Screen on iOS / iPadOS</span>
            </p>
            <ol className="list-inside list-decimal space-y-1 text-xs text-light-on-surface-variant">
              <li>Tap the Share button in your browser&apos;s toolbar or menu.</li>
              <li>Scroll down and tap &quot;Add to Home Screen&quot;.</li>
              <li>Tap &quot;Add&quot; to launch MessMate directly from your Home Screen.</li>
            </ol>
          </div>
        )}

        {installState === "unsupported" && (
          <div className="flex items-start gap-2.5 rounded-md border border-light-outline-variant bg-light-surface-subtle p-3 text-light-on-surface-variant">
            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-light-on-surface" />
            <span>
              App installation is not prompted in this browser or lab session. Continue using
              MessMate normally in the browser, or open it in Chrome, Edge, or a supported mobile
              browser to install.
            </span>
          </div>
        )}

        {lastOutcome === "dismissed" && installState !== "installed" && (
          <p className="text-xs text-light-on-surface-variant">
            Install prompt dismissed. You can install later from Settings or your browser&apos;s
            address bar anytime.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
