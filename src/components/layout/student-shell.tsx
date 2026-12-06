"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";
import { StitchBackdropLayer } from "@/components/layout/stitch-frame";
import { formatInr } from "@/lib/money/paise";

const PRIMARY_STUDENT_NAV = [
  { href: "/dashboard", mobileLabel: "Home", desktopLabel: "Dashboard" },
  { href: "/menu", mobileLabel: "Menu", desktopLabel: "Menu" },
  { href: "/meals", mobileLabel: "Cancel", desktopLabel: "Cancel Meal" },
  { href: "/qr", mobileLabel: "QR Pass", desktopLabel: "QR Pass" },
] as const;

const SECONDARY_STUDENT_LINKS = [
  { href: "/guests", label: "Guests" },
  { href: "/notifications", label: "Alerts" },
  { href: "/complaints", label: "Complaints" },
] as const;

export function StudentShell({
  approved = false,
  refundBalancePaise,
  mobileBg = "/images/dashboard-mobile-bg.png",
  desktopBg = "/images/dashboard-desktop-bg.png",
  children,
}: {
  userLabel?: string;
  approved?: boolean;
  refundBalancePaise?: number;
  mobileBg?: string;
  desktopBg?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [liveRefundPaise, setLiveRefundPaise] = useState<number | undefined>(refundBalancePaise);
  const [navToast, setNavToast] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  useEffect(() => {
    setLiveRefundPaise(refundBalancePaise);
  }, [refundBalancePaise]);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { demoMode?: boolean } | null) => {
        if (json && typeof json.demoMode === "boolean") {
          setDemoMode(json.demoMode);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!approved || refundBalancePaise !== undefined) return;
    fetch("/api/student/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { refundBalancePaise?: number } | null) => {
        if (json && typeof json.refundBalancePaise === "number") {
          setLiveRefundPaise(json.refundBalancePaise);
        }
      })
      .catch(() => undefined);
  }, [approved, refundBalancePaise]);

  const handleLogout = async () => {
    setNavToast("Signing out...");
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  };

  return (
    <div
      id="messmate-root"
      className="relative overflow-hidden min-h-screen flex flex-col justify-between max-w-md mx-auto bg-light-surface border-x border-light-outline-variant lg:max-w-none lg:mx-0 lg:border-x-0"
    >
      <StitchBackdropLayer mobileBg={mobileBg} desktopBg={desktopBg} />
      <div className="relative z-20">
        <DemoModeBanner active={demoMode} />
      </div>

      <div className="relative z-10 flex-1 flex flex-col justify-between max-w-6xl w-full mx-auto px-gutter-md lg:px-gutter-xl py-gutter-lg gap-gutter-md lg:gap-gutter-lg">
        {/* Top Brand & Navigation Header */}
        <header className="flex flex-wrap items-center justify-between gap-gutter-xs lg:gap-gutter-sm">
          <Link
            href={approved ? "/dashboard" : "/"}
            className="flex items-center gap-gutter-sm min-w-0"
          >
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
                data-design-text-token="label-md"
                className="font-label text-label-md text-light-on-surface"
              >
                {approved ? "Student Portal" : "Hostel Mess Management"}
              </span>
            </div>
          </Link>

          {approved && (
            <nav
              aria-label="Student Portal Navigation"
              className="hidden lg:inline-flex bg-light-surface border border-light-outline-variant rounded-md p-1 shadow-sm items-center gap-gutter-xs"
            >
              {PRIMARY_STUDENT_NAV.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      active
                        ? "px-3 py-1.5 rounded bg-light-primary-soft text-light-on-primary-soft font-label text-label-md"
                        : "px-3 py-1.5 rounded text-light-on-surface-variant font-label text-label-md hover:bg-light-surface-subtle transition"
                    }
                  >
                    <span>{item.desktopLabel}</span>
                  </Link>
                );
              })}
              {SECONDARY_STUDENT_LINKS.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      active
                        ? "px-2.5 py-1.5 rounded bg-light-surface-container text-light-on-surface font-label text-label-sm"
                        : "px-2.5 py-1.5 rounded text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-subtle transition"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}

          {approved ? (
            <div className="flex items-center gap-gutter-xs lg:gap-gutter-sm shrink-0">
              <span
                id="header-refund-badge"
                role="status"
                className="inline-flex items-center gap-gutter-xs px-2.5 py-1 lg:px-3 lg:py-1.5 rounded-full bg-light-success-container text-light-on-success-container font-label text-label-md shrink-0 shadow-sm tabular-nums"
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  account_balance_wallet
                </span>
                <span>
                  Refund: {liveRefundPaise !== undefined ? formatInr(liveRefundPaise) : "₹0"}
                </span>
              </span>

              <button
                id="btn-signout"
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center justify-center px-2.5 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98]"
              >
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-gutter-xs lg:gap-gutter-sm shrink-0">
              <Link
                href="/"
                className="inline-flex items-center gap-gutter-xs px-3 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md lg:text-label-lg shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98]"
              >
                <span
                  className="material-symbols-outlined text-body-md text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  arrow_back
                </span>
                <span className="lg:hidden">Welcome</span>
                <span className="hidden lg:inline">Back to Welcome</span>
              </Link>
              <button
                id="btn-signout"
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center justify-center px-3 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md lg:text-label-lg shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low active:scale-[0.98]"
              >
                <span>Sign out</span>
              </button>
            </div>
          )}
        </header>

        {/* Main Content */}
        <main className="flex-1 flex flex-col gap-gutter-md lg:gap-gutter-lg">{children}</main>

        {/* Mobile Bottom Navigation + Footer */}
        <div className="flex flex-col gap-gutter-sm">
          {approved && (
            <>
              <nav
                aria-label="Mobile Student Navigation"
                className="lg:hidden bg-light-surface border border-light-outline-variant rounded-md p-1 shadow-sm grid grid-cols-4 gap-gutter-xs"
              >
                {PRIMARY_STUDENT_NAV.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={
                        active
                          ? "flex items-center justify-center gap-1 py-1.5 rounded bg-light-primary-soft text-light-on-primary-soft font-label text-label-sm"
                          : "flex items-center justify-center gap-1 py-1.5 rounded text-light-on-surface-variant font-label text-label-sm hover:bg-light-surface-subtle"
                      }
                    >
                      <span>{item.mobileLabel}</span>
                    </Link>
                  );
                })}
              </nav>
              <div className="flex lg:hidden items-center justify-center gap-4 text-xs font-label text-light-on-surface-variant">
                {SECONDARY_STUDENT_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      pathname === item.href
                        ? "text-light-primary font-semibold"
                        : "hover:underline"
                    }
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </>
          )}

          <footer className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
            <span
              data-design-text-token="label-md"
              className="font-label text-label-md text-light-on-surface"
            >
              MessMate Hostel Portal
            </span>
          </footer>
        </div>
      </div>

      {navToast && (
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
          <span>{navToast}</span>
        </div>
      )}
    </div>
  );
}
