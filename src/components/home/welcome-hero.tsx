"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, LogIn, Quote, ShieldCheck } from "lucide-react";

const HEADLINES = [
  "Zero-queue QR mess check-ins.",
  "Smart hostel dining, simplified.",
  "Live menus & instant meal control.",
];

const QUOTES = [
  '"Cancel ahead when you\'re away — every saved plate reduces hostel food waste."',
  '"Good food tastes even better when there\'s zero wait at the counter."',
  '"Plan your week\'s veg meals in seconds with live breakfast, lunch & dinner cut-offs."',
];

export function WelcomeHero() {
  const [hIdx, setHIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const hTimer = setInterval(() => {
      setHIdx((prev) => (prev + 1) % HEADLINES.length);
    }, 6000);
    const qTimer = setInterval(() => {
      setQIdx((prev) => (prev + 1) % QUOTES.length);
    }, 7500);

    return () => {
      clearInterval(hTimer);
      clearInterval(qTimer);
    };
  }, []);

  const currentHeadline = HEADLINES[hIdx]!;
  const words = currentHeadline.split(" ");
  const lastWord = words.pop() ?? "";
  const leadingWords = words.join(" ");

  return (
    <section className="flex flex-col gap-6 lg:col-span-7">
      <div className="flex flex-col gap-4">
        <div className="inline-flex items-center gap-1.5 self-start rounded-full bg-light-primary-soft px-3 py-1 text-xs font-semibold text-light-on-primary-soft">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Live Hostel Dining Portal</span>
        </div>

        <div className="flex min-h-[76px] items-center lg:min-h-[104px]">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-light-on-surface sm:text-4xl lg:text-[44px] lg:leading-[52px]">
            {leadingWords} <span className="mm-word-accent">{lastWord}</span>
          </h1>
        </div>

        <p className="sr-only">College Hostel Mess Portal</p>

        <p className="max-w-prose text-sm leading-relaxed text-light-on-surface-variant sm:text-base">
          Check live breakfast, lunch, and dinner timings, present your rotating one-time mess QR
          pass at the counter, and cancel upcoming meals strictly before the 4-hour IST cut-off.
        </p>
      </div>

      <div className="flex max-w-sm flex-col gap-2.5 sm:flex-row sm:max-w-md">
        <Link
          href="/register"
          className="group inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-light-primary px-5 py-3 text-sm font-semibold text-light-on-primary shadow-sm transition duration-150 hover:bg-light-primary-container active:scale-[0.98]"
        >
          <span>New Student Registration</span>
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          href="/login"
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-light-outline-variant bg-light-surface px-5 py-3 text-sm font-semibold text-light-on-surface shadow-sm transition duration-150 hover:bg-light-surface-container-low active:scale-[0.98]"
        >
          <LogIn className="h-4 w-4 text-light-on-surface-variant" />
          <span>Student Login</span>
        </Link>
      </div>

      <div className="relative flex max-w-xl items-center gap-3 overflow-hidden rounded-xl border border-light-outline-variant bg-light-surface px-4 py-3.5 shadow-sm">
        <Quote className="h-4 w-4 shrink-0 text-light-primary" />
        <p className="text-xs leading-relaxed text-light-on-surface-variant sm:text-sm">
          {QUOTES[qIdx]}
        </p>
        <div
          key={qIdx}
          className="animate-quote-bar absolute bottom-0 left-0 right-0 h-0.5 bg-light-primary-container"
          aria-hidden="true"
        />
      </div>
    </section>
  );
}
