"use client";

import React from "react";

export function DemoModeBanner({ active }: { active: boolean }) {
  if (!active || process.env.NODE_ENV === "production") {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="demo-mode-banner"
      className="border-b border-light-warning/30 bg-light-warning-container px-4 py-1.5 text-center font-label text-xs font-semibold text-light-on-warning-container"
    >
      DEMO MODE — 5s live polling active · Cut-off &amp; next-day timing locks relaxed for live
      walkthrough
    </div>
  );
}
