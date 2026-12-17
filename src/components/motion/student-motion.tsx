"use client";

import React, { useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { resolveDishThumbnail } from "@/lib/menu/dish-images";

export const MM_EASE = [0.22, 1, 0.36, 1] as const;

export const MM_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export function StudentMotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/**
 * Subtle decorative vegetarian food artwork for the Student Dashboard Hero.
 * Strictly reuses MessMate primary crimson & charcoal ink at low opacity.
 */
export function HeroFoodArtwork() {
  return (
    <div
      className="pointer-events-none select-none absolute inset-0 overflow-hidden rounded-md"
      aria-hidden="true"
    >
      {/* Gentle ambient crimson radial glow */}
      <motion.div
        className="absolute -top-10 right-0 h-40 w-40 rounded-full bg-light-primary-soft/65 blur-2xl sm:-top-12 sm:h-48 sm:w-48"
        animate={{ scale: [1, 1.08, 1], opacity: [0.45, 0.7, 0.45] }}
        transition={{ duration: 7.5, repeat: Infinity, ease: "easeInOut" }}
      />

      {/* Top-right warm steaming serving dome illustration */}
      <motion.svg
        className="absolute -bottom-3 right-2 w-28 h-28 sm:w-32 sm:h-32 text-light-primary opacity-[0.09]"
        viewBox="0 0 120 120"
        fill="none"
        animate={{ y: [0, -5, 0], rotate: [0, 2.5, 0] }}
        transition={{ duration: 6.5, repeat: Infinity, ease: "easeInOut" }}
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
      </motion.svg>

      {/* Bottom-left orbiting minimalist thali ring */}
      <motion.svg
        className="absolute -bottom-8 left-16 w-24 h-24 text-charcoal opacity-[0.055] hidden sm:block"
        viewBox="0 0 120 120"
        fill="none"
        animate={{ rotate: 360 }}
        transition={{ duration: 36, repeat: Infinity, ease: "linear" }}
      >
        <circle
          cx="60"
          cy="60"
          r="44"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="6 6"
        />
        <circle cx="60" cy="60" r="26" stroke="currentColor" strokeWidth="2" />
      </motion.svg>
    </div>
  );
}

/**
 * Crisp inline culinary thumbnail matched deterministically to dish type.
 * Uses only MessMate primary crimson, white & charcoal tokens with zoom-on-hover.
 */
export function DishVisualThumb({
  dishName,
  size = "sm",
  decorative = true,
}: {
  dishName: string;
  size?: "sm" | "md";
  decorative?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const thumb = resolveDishThumbnail(dishName);
  const dimClass = size === "md" ? "w-11 h-11" : "w-9 h-9";
  const pxSize = size === "md" ? 44 : 36;

  return (
    <span
      className={`relative ${dimClass} shrink-0 overflow-hidden rounded-md bg-light-surface-subtle border border-light-outline-variant flex items-center justify-center transition-shadow duration-200 group-hover:shadow-sm`}
      aria-hidden={decorative || undefined}
    >
      {!imgFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb.src}
          alt={decorative ? "" : thumb.alt}
          width={pxSize}
          height={pxSize}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-105 group-active:scale-105 motion-reduce:transition-none"
        />
      ) : (
        <span className="material-symbols-outlined text-body-md text-light-success">
          lunch_dining
        </span>
      )}
    </span>
  );
}

/**
 * Animates numeric currency/counter text cleanly when the real backend value updates.
 */
export function AnimatedValueTransition({
  valueKey,
  children,
  className = "",
}: {
  valueKey: string | number;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={String(valueKey)}
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 6 }}
        transition={{ duration: 0.22, ease: MM_EASE }}
        className={`inline-block ${className}`}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/**
 * Layout-matched loading skeleton for the Student Dashboard to prevent layout shift.
 */
export function DashboardSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading your MessMate dashboard"
      className="flex flex-col gap-gutter-md lg:gap-gutter-lg"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
        <div className="lg:col-span-8 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col justify-between gap-gutter-md min-h-[176px]">
          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-2 w-56">
              <div className="h-8 w-48 rounded mm-skeleton" />
              <div className="h-4 w-56 rounded mm-skeleton" />
            </div>
            <div className="h-14 w-44 rounded-md mm-skeleton" />
          </div>
          <div className="flex items-center justify-between pt-gutter-sm border-t border-light-outline-variant">
            <div className="flex items-center gap-gutter-sm">
              <div className="w-10 h-10 rounded mm-skeleton shrink-0" />
              <div className="flex flex-col gap-1.5">
                <div className="h-3.5 w-36 rounded mm-skeleton" />
                <div className="h-3 w-44 rounded mm-skeleton" />
              </div>
            </div>
            <div className="flex gap-2">
              <div className="h-7 w-16 rounded mm-skeleton" />
              <div className="h-7 w-20 rounded mm-skeleton" />
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col items-center justify-between gap-gutter-sm min-h-[176px]">
          <div className="w-full flex items-center justify-between">
            <div className="h-4 w-24 rounded mm-skeleton" />
            <div className="h-5 w-20 rounded-full mm-skeleton" />
          </div>
          <div className="hidden lg:block w-24 h-24 rounded-md mm-skeleton" />
          <div className="h-10 w-full rounded mm-skeleton" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-stretch">
        <div className="lg:col-span-7 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-sm min-h-[250px]">
          <div className="h-6 w-44 rounded mm-skeleton" />
          <div className="h-14 w-full rounded mm-skeleton" />
          <div className="h-14 w-full rounded mm-skeleton" />
          <div className="h-14 w-full rounded mm-skeleton" />
        </div>
        <div className="lg:col-span-5 bg-light-surface border border-light-outline-variant rounded-md p-gutter-md lg:p-gutter-lg shadow-sm flex flex-col gap-gutter-sm min-h-[250px]">
          <div className="h-6 w-40 rounded mm-skeleton" />
          <div className="h-10 w-full rounded mm-skeleton" />
          <div className="h-10 w-full rounded mm-skeleton" />
          <div className="h-10 w-full rounded mm-skeleton" />
          <div className="h-9 w-full rounded mm-skeleton mt-auto" />
        </div>
      </div>
    </div>
  );
}
