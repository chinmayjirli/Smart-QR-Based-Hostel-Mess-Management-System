"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, UtensilsCrossed, X } from "lucide-react";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";
import { MessMateBackdrop } from "@/components/layout/messmate-backdrop";
import { Button } from "@/components/ui/button";

export interface NavLinkItem {
  href: string;
  label: string;
}

interface AppShellProps {
  title?: string;
  subtitle?: string;
  userLabel?: string;
  navLinks?: NavLinkItem[];
  onLogout?: () => void;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({
  title = "MessMate",
  subtitle = "Hostel Mess Management",
  userLabel,
  navLinks = [],
  onLogout,
  rightSlot,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const pathname = usePathname();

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

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-light-surface-subtle text-light-on-surface">
      <MessMateBackdrop />
      <div className="relative z-40">
        <DemoModeBanner active={demoMode} />
      </div>

      <header className="sticky top-0 z-40 w-full border-b border-light-outline-variant bg-light-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-light-primary-container text-light-on-primary-container shadow-sm">
              <UtensilsCrossed className="h-5 w-5" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-display text-lg font-bold leading-none tracking-tight text-light-on-surface">
                {title}
              </span>
              <span className="text-xs font-medium text-light-on-surface-variant">{subtitle}</span>
            </span>
          </Link>

          {navLinks.length > 0 && (
            <nav className="hidden items-center gap-1 rounded-xl border border-light-outline-variant bg-light-surface p-1 shadow-sm md:flex">
              {navLinks.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      active
                        ? "rounded-lg bg-light-primary-soft px-3 py-1.5 text-xs font-semibold text-light-on-primary-soft"
                        : "rounded-lg px-3 py-1.5 text-xs font-semibold text-light-on-surface-variant transition-colors hover:bg-light-surface-subtle hover:text-light-on-surface"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          )}

          <div className="hidden items-center gap-2 md:flex">
            {rightSlot}
            {userLabel && (
              <span className="rounded-full border border-light-outline-variant bg-light-secondary-container px-3 py-1 font-mono text-xs font-semibold text-light-on-surface tabular-nums">
                {userLabel}
              </span>
            )}
            {onLogout && (
              <Button variant="outline" size="sm" onClick={onLogout}>
                Sign out
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            {rightSlot}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-light-outline-variant bg-light-surface px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1.5">
              {userLabel && (
                <div className="rounded-lg bg-light-secondary-container px-3 py-1.5 font-mono text-xs font-semibold text-light-on-surface tabular-nums">
                  {userLabel}
                </div>
              )}
              {navLinks.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={
                      active
                        ? "rounded-lg bg-light-primary-soft px-3 py-2 text-sm font-semibold text-light-on-primary-soft"
                        : "rounded-lg px-3 py-2 text-sm font-medium text-light-on-surface hover:bg-light-surface-subtle"
                    }
                  >
                    {item.label}
                  </Link>
                );
              })}
              {onLogout && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-1 w-full justify-start"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onLogout();
                  }}
                >
                  Sign out
                </Button>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
    </div>
  );
}
