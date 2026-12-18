"use client";

import React from "react";
import type { BackgroundTone } from "@/lib/ui/page-backgrounds";

const VEIL_CLASS_BY_TONE: Record<BackgroundTone, string> = {
  welcome: "mm-veil-welcome",
  auth: "mm-veil-auth",
  balanced: "mm-veil-balanced",
  subtle: "mm-veil-subtle",
  data: "mm-veil-data",
};

const PHOTO_OPACITY_BY_TONE: Record<BackgroundTone, string> = {
  welcome: "opacity-90",
  auth: "opacity-85",
  balanced: "opacity-75",
  subtle: "opacity-65",
  data: "opacity-50",
};

export function StitchBackdropLayer({
  mobileBg,
  desktopBg,
  objectPosition = "object-center",
  tone = "subtle",
}: {
  mobileBg: string;
  desktopBg: string;
  objectPosition?: string;
  tone?: BackgroundTone;
}) {
  const veilClass = VEIL_CLASS_BY_TONE[tone];
  const opacityClass = PHOTO_OPACITY_BY_TONE[tone];

  return (
    <>
      <picture className="pointer-events-none select-none absolute inset-0 block w-full h-full overflow-hidden">
        <source media="(min-width: 1024px)" srcSet={desktopBg} />
        <img
          src={mobileBg}
          alt=""
          aria-hidden="true"
          loading="eager"
          decoding="async"
          className={`mm-backdrop-photo w-full h-full object-cover ${objectPosition} ${opacityClass}`}
        />
      </picture>
      <div className={`pointer-events-none absolute inset-0 ${veilClass}`} aria-hidden="true" />
      <div
        className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[5]"
        aria-hidden="true"
      >
        <svg
          className="mm-float-a absolute -top-4 right-2 w-28 h-28 lg:top-12 lg:right-8 lg:w-36 lg:h-36 text-light-primary opacity-[0.1]"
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
          className="mm-float-b absolute bottom-20 -left-6 w-32 h-32 lg:bottom-10 lg:left-8 lg:w-40 lg:h-40 text-charcoal opacity-[0.07]"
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
      <div className="relative z-10 h-1 w-full bg-light-primary-container" aria-hidden="true" />
    </>
  );
}
