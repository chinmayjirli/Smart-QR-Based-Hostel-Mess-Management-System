import React from "react";
import type { BackgroundTone, PageBackgroundConfig } from "@/lib/ui/page-backgrounds";

const VEIL_CLASS_BY_TONE: Record<BackgroundTone, string> = {
  welcome: "mm-veil-welcome",
  auth: "mm-veil-auth",
  balanced: "mm-veil-balanced",
  subtle: "mm-veil-subtle",
  data: "mm-veil-data",
};

/**
 * Shared Stitch MessMate culinary photo + ambient linework backdrop with top 4px crimson bar.
 * Preserves high contrast over solid card surfaces while rendering page-specific food photography.
 */
export function MessMateBackdrop({
  background,
}: {
  background?: PageBackgroundConfig;
}) {
  const veilClass = background ? VEIL_CLASS_BY_TONE[background.tone] : "mm-veil-auth";

  return (
    <>
      {background ? (
        <>
          <picture className="pointer-events-none select-none absolute inset-0 block w-full h-full overflow-hidden">
            <source media="(min-width: 1024px)" srcSet={background.desktopBg} />
            <img
              src={background.mobileBg}
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="async"
              className={`mm-backdrop-photo w-full h-full object-cover ${background.objectPosition} opacity-85`}
            />
          </picture>
          <div className={`pointer-events-none absolute inset-0 ${veilClass}`} aria-hidden="true" />
        </>
      ) : (
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(217,47,64,0.06),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(24,24,27,0.04),transparent_55%)]"
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 z-0 select-none overflow-hidden"
        aria-hidden="true"
      >
        <svg
          className="mm-float-a absolute right-4 top-14 h-28 w-28 text-light-primary opacity-[0.1] sm:right-8 sm:h-36 sm:w-36"
          viewBox="0 0 120 120"
          fill="none"
        >
          <path
            className="mm-steam-1"
            d="M44 42 C41 34, 47 28, 44 20"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            className="mm-steam-2"
            d="M60 38 C57 30, 63 24, 60 16"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            className="mm-steam-3"
            d="M76 42 C73 34, 79 28, 76 20"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M28 76 C28 56, 42 46, 60 46 C78 46, 92 56, 92 76 Z"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <line
            x1="22"
            y1="76"
            x2="98"
            y2="76"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>

        <svg
          className="mm-float-b absolute bottom-8 left-4 h-32 w-32 text-charcoal opacity-[0.07] sm:left-8 sm:h-40 sm:w-40"
          viewBox="0 0 120 120"
          fill="none"
        >
          <circle
            className="mm-orbit"
            cx="60"
            cy="60"
            r="46"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="6 6"
          />
          <circle cx="60" cy="60" r="30" stroke="currentColor" strokeWidth="2" />
          <path
            d="M50 44 V76 M50 44 C46 44, 46 54, 50 54 M70 44 V76 M66 44 V53 C66 56, 74 56, 74 53 V44"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div
        className="relative z-10 h-1 w-full shrink-0 bg-light-primary-container"
        aria-hidden="true"
      />
    </>
  );
}
