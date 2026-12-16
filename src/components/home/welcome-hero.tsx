"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";

const HEADLINES = [
  "Smart hostel dining, simplified.",
  "Zero-queue QR mess check-ins.",
  "Live menus & instant meal control.",
];

const QUOTES = [
  '"Cancel ahead when you\'re away\u2014every saved plate reduces hostel food waste."',
  '"Good food tastes even better when there\'s zero wait at the counter."',
  '"Plan your week\'s meals in seconds with live breakfast, lunch & dinner updates."',
];

export function WelcomeHero({
  signedInHomeRoute = null,
  demoMode = false,
}: {
  signedInHomeRoute?: string | null;
  demoMode?: boolean;
}) {
  const router = useRouter();
  const [hIdx, setHIdx] = useState(1);
  const [qIdx, setQIdx] = useState(0);
  const [textPhase, setTextPhase] = useState<"idle" | "exiting" | "entering">("idle");
  const [quotePhase, setQuotePhase] = useState<"idle" | "exiting" | "entering">("idle");
  const [motionPaused, setMotionPaused] = useState(false);
  const [transitionToast, setTransitionToast] = useState<string | null>(null);
  const [signedOutOverride, setSignedOutOverride] = useState(false);
  const activeHomeRoute = signedOutOverride ? null : signedInHomeRoute;

  const handleSignOut = async () => {
    setTransitionToast("Signing out...");
    clearAllAccountOfflineData();
    await fetch("/api/auth/logout", { method: "POST" });
    setSignedOutOverride(true);
    setTransitionToast(null);
    router.refresh();
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    let hTimer: ReturnType<typeof setInterval> | null = null;
    let qTimer: ReturnType<typeof setInterval> | null = null;

    const startTimers = () => {
      if (hTimer) return;
      hTimer = setInterval(() => {
        setTextPhase("exiting");
        setTimeout(() => {
          setHIdx((prev) => (prev + 1) % HEADLINES.length);
          setTextPhase("entering");
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setTextPhase("idle");
            });
          });
        }, 160);
      }, 6000);

      qTimer = setInterval(() => {
        setQuotePhase("exiting");
        setTimeout(() => {
          setQIdx((prev) => (prev + 1) % QUOTES.length);
          setQuotePhase("entering");
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setQuotePhase("idle");
            });
          });
        }, 160);
      }, 7500);
    };

    const stopTimers = () => {
      if (hTimer) clearInterval(hTimer);
      if (qTimer) clearInterval(qTimer);
      hTimer = null;
      qTimer = null;
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopTimers();
        setMotionPaused(true);
      } else {
        setMotionPaused(false);
        startTimers();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    if (!document.hidden) startTimers();

    return () => {
      stopTimers();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const navigateWithToast = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    label: string
  ) => {
    e.preventDefault();
    setTransitionToast(label);
    setTimeout(() => {
      router.push(href);
    }, 180);
  };

  const currentHeadline = HEADLINES[hIdx]!;
  const words = currentHeadline.trim().split(/\s+/);

  return (
    <div
      id="messmate-root"
      className={`relative overflow-hidden min-h-screen flex flex-col justify-between max-w-md mx-auto bg-light-surface border-x border-light-outline-variant lg:max-w-none lg:mx-0 lg:border-x-0 ${
        motionPaused ? "motion-paused" : ""
      } ${transitionToast ? "page-transitioning" : ""}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/welcome-mobile-bg.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-80 lg:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/welcome-desktop-bg.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none hidden lg:block absolute inset-0 w-full h-full object-cover opacity-80"
      />

      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-light-surface/85 via-light-surface/65 to-light-surface/75 lg:bg-gradient-to-r lg:from-light-surface/80 lg:via-light-surface/55 lg:to-light-surface/60"
        aria-hidden="true"
      />

      {/* Animated culinary background SVGs */}
      <div
        className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[5]"
        aria-hidden="true"
      >
        <svg
          width="112"
          height="112"
          className="mm-float-a absolute -top-4 right-2 w-28 h-28 lg:top-16 lg:right-8 lg:w-36 lg:h-36 text-light-primary opacity-[0.14]"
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
          width="128"
          height="128"
          className="mm-float-b absolute bottom-20 -left-6 w-32 h-32 lg:bottom-10 lg:left-8 lg:w-40 lg:h-40 text-charcoal opacity-[0.09]"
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

      {/* Top Accent Bar */}
      <div className="relative z-10 h-1 w-full bg-light-primary-container" aria-hidden="true" />
      <div className="relative z-20">
        <DemoModeBanner active={demoMode} />
      </div>

      {/* Top Navigation Bar */}
      <header className="relative z-10 w-full bg-light-surface/90 border-b border-light-outline-variant">
        <div className="px-gutter-md py-gutter-sm lg:max-w-6xl lg:mx-auto lg:px-gutter-xl lg:py-gutter-md flex flex-wrap items-center justify-between gap-gutter-xs lg:gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <div className="w-9 h-9 lg:w-10 lg:h-10 rounded bg-light-primary-container flex items-center justify-center text-light-on-primary-container shadow-sm shrink-0">
              <span
                className="material-symbols-outlined text-headline-sm lg:text-headline-md"
                aria-hidden="true"
              >
                restaurant
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <span
                data-design-text-token="headline-sm"
                className="font-headline text-headline-sm text-light-on-surface leading-none mm-brand-settle"
              >
                MessMate
              </span>
              <span
                data-design-text-token="label-sm"
                className="lg:hidden font-label text-label-sm text-light-on-surface-variant"
              >
                Hostel Mess
              </span>
              <span
                data-design-text-token="label-md"
                className="hidden lg:inline font-label text-label-md text-light-on-surface-variant"
              >
                Hostel Mess Management
              </span>
            </div>
          </div>

          <div className="flex items-center gap-gutter-xs lg:gap-gutter-md shrink-0">
            <span
              data-component-id="badge-status"
              data-component-type="badge"
              data-component-variant="success"
              role="status"
              className="inline-flex items-center gap-1.5 lg:gap-gutter-xs px-2.5 py-1 lg:px-3 lg:py-1.5 rounded-full bg-light-success-container text-light-on-success-container font-label text-label-sm lg:text-label-md shrink-0"
            >
              <span
                className="relative flex h-2 w-2 items-center justify-center"
                aria-hidden="true"
              >
                <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-light-success" />
              </span>
              <span data-design-text-token="label-md">Lunch Live</span>
            </span>

            {activeHomeRoute ? (
              <Link
                href={activeHomeRoute}
                onClick={(e) => navigateWithToast(e, activeHomeRoute, "Opening Dashboard...")}
                data-component-id="button-secondary"
                data-component-type="button"
                data-component-variant="secondary"
                className="inline-flex items-center justify-center gap-gutter-sm px-2.5 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md lg:text-label-lg shrink-0 transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary"
              >
                <span data-design-text-token="label-md">Open dashboard</span>
              </Link>
            ) : (
              <Link
                href="/login"
                onClick={(e) => navigateWithToast(e, "/login", "Opening Login...")}
                data-component-id="button-secondary"
                data-component-type="button"
                data-component-variant="secondary"
                className="inline-flex items-center justify-center gap-gutter-sm px-2.5 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md lg:text-label-lg shrink-0 transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary"
              >
                <span data-design-text-token="label-md">Sign in</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 px-gutter-md py-gutter-lg flex flex-col gap-gutter-md lg:flex-none lg:my-auto lg:max-w-6xl lg:w-full lg:mx-auto lg:px-gutter-xl lg:py-section lg:grid lg:grid-cols-12 lg:gap-gutter-xl lg:items-center animate-surface-enter">
        {/* Left Column: Hero Copy, CTAs, and Auto-Changing Quote */}
        <section className="lg:col-span-7 flex flex-col gap-gutter-md lg:gap-gutter-lg">
          <div className="flex flex-col gap-gutter-md">
            <div className="inline-flex items-center gap-gutter-xs self-start px-3 py-1 rounded-full bg-light-primary-soft text-light-on-primary-soft font-label text-label-md">
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                verified
              </span>
              <span data-design-text-token="label-md">Live Hostel Dining Portal</span>
            </div>

            <div className="min-h-[76px] lg:min-h-[108px] flex items-center">
              <h1
                key={hIdx}
                id="rotating-headline"
                data-component-id="typography-display"
                data-component-type="typography"
                data-component-variant="display"
                data-design-text-token="display-lg"
                className={`rotating-text font-display text-display-lg-mobile lg:text-display-lg text-light-on-surface text-balance ${
                  textPhase === "exiting"
                    ? "is-exiting"
                    : textPhase === "entering"
                      ? "is-entering"
                      : ""
                }`}
              >
                {words.map((word, idx) => (
                  <React.Fragment key={`${hIdx}-${idx}`}>
                    <span
                      className={idx === words.length - 1 ? "mm-word-accent-stagger" : "mm-word"}
                      style={{ ["--mm-i" as string]: idx }}
                    >
                      {word}
                    </span>
                    {idx < words.length - 1 ? " " : ""}
                  </React.Fragment>
                ))}
              </h1>
            </div>

            <p
              data-design-text-token="body-lg"
              className="font-body text-body-md lg:text-body-lg text-light-on-surface-variant lg:text-light-on-surface max-w-prose mm-subtitle-glide"
            >
              Check live breakfast, lunch, and dinner timings, present your instant mess QR pass at
              the counter, and cancel upcoming meals in one tap.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-gutter-xs lg:gap-gutter-sm max-w-sm">
            {activeHomeRoute ? (
              <>
                <Link
                  href={activeHomeRoute}
                  onClick={(e) => navigateWithToast(e, activeHomeRoute, "Opening Dashboard...")}
                  data-component-id="button-with-icon"
                  data-component-type="button"
                  data-component-variant="with-icon"
                  className="group w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 lg:py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
                >
                  <span data-design-text-token="label-lg">Open dashboard</span>
                  <span
                    className="material-symbols-outlined text-body-lg transition-transform duration-press-feedback group-hover:translate-x-0.5"
                    aria-hidden="true"
                  >
                    arrow_forward
                  </span>
                </Link>

                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  data-component-id="button-secondary-hero"
                  data-component-type="button"
                  data-component-variant="secondary"
                  className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 lg:py-3.5 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary focus-visible:ring-offset-2"
                >
                  <span
                    className="material-symbols-outlined text-body-lg text-light-on-surface-variant"
                    aria-hidden="true"
                  >
                    logout
                  </span>
                  <span data-design-text-token="label-lg">Sign out</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/register"
                  onClick={(e) => navigateWithToast(e, "/register", "Opening Registration...")}
                  data-component-id="button-with-icon"
                  data-component-type="button"
                  data-component-variant="with-icon"
                  className="group w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 lg:py-3.5 rounded bg-light-primary text-light-on-primary font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-primary-container active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary focus-visible:ring-offset-2"
                >
                  <span data-design-text-token="label-lg">Registration</span>
                  <span
                    className="material-symbols-outlined text-body-lg transition-transform duration-press-feedback group-hover:translate-x-0.5"
                    aria-hidden="true"
                  >
                    arrow_forward
                  </span>
                </Link>

                <Link
                  href="/login"
                  onClick={(e) => navigateWithToast(e, "/login", "Opening Login...")}
                  data-component-id="button-secondary-hero"
                  data-component-type="button"
                  data-component-variant="secondary"
                  className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-3 lg:py-3.5 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-lg transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary focus-visible:ring-offset-2"
                >
                  <span
                    className="material-symbols-outlined text-body-lg text-light-on-surface-variant"
                    aria-hidden="true"
                  >
                    login
                  </span>
                  <span data-design-text-token="label-lg">Login</span>
                </Link>
              </>
            )}
          </div>

          {/* Auto-Changing Food Quote */}
          <div className="relative overflow-hidden rounded-md bg-light-surface border border-light-outline-variant px-gutter-md py-3 lg:py-3.5 flex items-center gap-gutter-sm max-w-xl shadow-sm">
            <span
              className="material-symbols-outlined text-headline-sm text-light-primary shrink-0"
              aria-hidden="true"
            >
              format_quote
            </span>
            <p
              id="rotating-quote"
              data-design-text-token="body-md"
              className={`rotating-text font-body text-body-md text-light-on-surface-variant ${
                quotePhase === "exiting"
                  ? "is-exiting"
                  : quotePhase === "entering"
                    ? "is-entering"
                    : ""
              }`}
            >
              {QUOTES[qIdx]}
            </p>
            <div
              key={qIdx}
              className="animate-quote-bar absolute bottom-0 left-0 right-0 h-0.5 bg-light-primary-container"
              aria-hidden="true"
            />
          </div>
        </section>

        {/* Right Column: Mess Management Rules & Regulations */}
        <section className="lg:col-span-5 flex flex-col gap-gutter-md">
          <div className="rounded-md bg-light-surface border border-light-outline-variant p-gutter-md lg:p-gutter-lg flex flex-col gap-gutter-sm lg:gap-gutter-md shadow-sm">
            <div className="flex items-center justify-between gap-gutter-sm lg:border-b lg:border-light-outline-variant lg:pb-gutter-sm">
              <div className="flex items-center gap-gutter-xs">
                <span
                  className="material-symbols-outlined text-body-lg text-light-primary"
                  aria-hidden="true"
                >
                  gavel
                </span>
                <h2
                  data-design-text-token="headline-sm"
                  className="font-label text-label-lg lg:font-headline lg:text-headline-sm text-light-on-surface mm-headline-slide"
                >
                  Mess Rules &amp; Regulations
                </h2>
              </div>
              <span
                data-design-text-token="label-md"
                className="font-label text-label-sm lg:text-label-md text-light-on-surface-variant"
              >
                Hostel Guidelines
              </span>
            </div>
            <ul className="grid grid-cols-1 gap-gutter-xs lg:gap-gutter-sm text-light-on-surface-variant">
              <li className="flex items-start gap-gutter-xs lg:gap-gutter-sm lg:px-3 lg:py-2.5 lg:rounded lg:bg-light-surface-subtle lg:border lg:border-light-outline-variant">
                <span
                  className="material-symbols-outlined text-body-md text-light-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  qr_code_2
                </span>
                <span data-design-text-token="body-md" className="font-body text-body-md">
                  Carry your live MessMate QR pass for every breakfast, lunch, and dinner check-in.
                </span>
              </li>
              <li className="flex items-start gap-gutter-xs lg:gap-gutter-sm lg:px-3 lg:py-2.5 lg:rounded lg:bg-light-surface-subtle lg:border lg:border-light-outline-variant">
                <span
                  className="material-symbols-outlined text-body-md text-light-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  event_busy
                </span>
                <span data-design-text-token="body-md" className="font-body text-body-md">
                  Cancel meals before the permitted cutoff window to help prevent food waste.
                </span>
              </li>
              <li className="flex items-start gap-gutter-xs lg:gap-gutter-sm lg:px-3 lg:py-2.5 lg:rounded lg:bg-light-surface-subtle lg:border lg:border-light-outline-variant">
                <span
                  className="material-symbols-outlined text-body-md text-light-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  schedule
                </span>
                <span data-design-text-token="body-md" className="font-body text-body-md">
                  Dining hall entry is valid strictly during active meal service hours.
                </span>
              </li>
            </ul>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 w-full bg-light-surface/90 border-t border-light-outline-variant">
        <div className="px-gutter-md py-gutter-sm lg:max-w-6xl lg:mx-auto lg:px-gutter-xl lg:py-gutter-md flex flex-wrap items-center justify-between gap-gutter-sm">
          <span
            data-design-text-token="label-sm"
            className="lg:hidden font-label text-label-sm text-light-on-surface-variant"
          >
            MessMate Portal
          </span>
          <span
            data-design-text-token="label-md"
            className="hidden lg:inline font-label text-label-md text-light-on-surface-variant"
          >
            MessMate Hostel Mess Management
          </span>
          <Link
            href="/admin/login"
            onClick={(e) => navigateWithToast(e, "/admin/login", "Opening Admin Login...")}
            data-component-id="button-admin-login"
            data-component-type="button"
            data-component-variant="secondary"
            className="group inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low hover:border-light-outline active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <span
              className="material-symbols-outlined text-body-md text-light-primary"
              aria-hidden="true"
            >
              admin_panel_settings
            </span>
            <span data-design-text-token="label-md">Admin Login</span>
            <span
              className="material-symbols-outlined text-body-md text-light-on-surface-variant transition-transform duration-press-feedback group-hover:translate-x-0.5"
              aria-hidden="true"
            >
              chevron_right
            </span>
          </Link>
        </div>
      </footer>

      {transitionToast && (
        <div
          id="nav-transition-toast"
          role="status"
          className="fixed bottom-4 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-gutter-xs px-4 py-2 rounded-full bg-charcoal text-light-on-primary font-label text-label-md shadow-md animate-surface-enter"
        >
          <span
            className="material-symbols-outlined text-body-md animate-spin-icon"
            aria-hidden="true"
          >
            progress_activity
          </span>
          <span>{transitionToast}</span>
        </div>
      )}
    </div>
  );
}
