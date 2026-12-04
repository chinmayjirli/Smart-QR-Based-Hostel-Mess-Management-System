"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Menu, UtensilsCrossed, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface NavLinkItem {
  href: string;
  label: string;
}

interface AppShellProps {
  title?: string;
  userLabel?: string;
  navLinks?: NavLinkItem[];
  onLogout?: () => void;
  children: React.ReactNode;
}

export function AppShell({
  title = "Hostel Mess Portal",
  userLabel,
  navLinks = [],
  onLogout,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <UtensilsCrossed className="h-4 w-4" />
            </span>
            <span className="text-sm sm:text-base">{title}</span>
          </Link>

          <nav className="hidden items-center gap-4 md:flex">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
            {userLabel && (
              <span className="rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                {userLabel}
              </span>
            )}
            {onLogout && (
              <Button variant="outline" size="sm" onClick={onLogout}>
                Sign out
              </Button>
            )}
          </nav>

          <div className="flex items-center gap-2 md:hidden">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t bg-card px-4 py-3 md:hidden">
            <div className="flex flex-col gap-2">
              {userLabel && (
                <div className="rounded-md bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground">
                  {userLabel}
                </div>
              )}
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-accent"
                >
                  {item.label}
                </Link>
              ))}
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

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>

      <footer className="border-t bg-card py-4 text-center text-xs text-muted-foreground">
        Hostel &amp; College Mess Management Portal &middot; All times in IST (UTC+05:30)
      </footer>
    </div>
  );
}
