"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  History,
  LogOut,
  Menu,
  MessageSquareWarning,
  QrCode,
  ReceiptIndianRupee,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { StitchBackdropLayer } from "@/components/layout/stitch-frame";
import { Button } from "@/components/ui/button";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "Live Operations", icon: UserCheck },
  { href: "/admin/scanner", label: "QR Scanner", icon: QrCode },
  { href: "/admin/counts", label: "Meal Management", icon: ClipboardList },
  { href: "/admin/reports", label: "Reports & Analytics", icon: BarChart3 },
  { href: "/admin/ai-helper", label: "AI Helper", icon: Sparkles },
  { href: "/admin/menu", label: "Menu Management", icon: BookOpen },
  { href: "/admin/students", label: "Students", icon: Users },
  { href: "/admin/refunds", label: "Refunds", icon: ReceiptIndianRupee },
  { href: "/admin/complaints", label: "Complaints", icon: MessageSquareWarning },
  { href: "/admin/settings", label: "Settings", icon: Settings },
  { href: "/admin/admins", label: "Admins", icon: ShieldCheck },
  { href: "/admin/audit-log", label: "Activity Logs", icon: History },
] as const;

export function AdminShell({
  adminName,
  children,
}: {
  adminName?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-light-surface text-light-on-surface">
      <StitchBackdropLayer mobileBg="/images/admin-bg.png" desktopBg="/images/admin-bg.png" />

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-charcoal/40 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col justify-between overflow-y-auto border-r border-light-outline-variant bg-light-surface p-4 shadow-xl">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-light-primary-container text-light-on-primary-container">
                    <ShieldCheck className="h-5 w-5" />
                  </span>
                  <div className="flex flex-col">
                    <span className="font-display text-base font-bold leading-none">MessMate</span>
                    <span className="text-[11px] font-semibold text-light-on-surface-variant">
                      Admin Command
                    </span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Close admin menu"
                  onClick={() => setDrawerOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <nav aria-label="Mobile Admin Navigation" className="flex flex-col gap-1">
                {ADMIN_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setDrawerOpen(false)}
                      className={
                        active
                          ? "flex items-center gap-2.5 rounded-lg bg-light-primary-soft px-3 py-2.5 text-xs font-semibold text-light-on-primary-soft"
                          : "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant hover:bg-light-surface-subtle hover:text-light-on-surface"
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 w-full justify-start"
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </aside>
        </div>
      )}

      {/* Main Split Shell */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1">
        {/* Persistent Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between gap-4 border-r border-light-outline-variant bg-light-surface p-4 lg:flex">
          <div className="flex flex-col gap-4">
            <Link href="/admin" className="flex items-center gap-2.5 px-2 py-1">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-light-primary-container text-light-on-primary-container shadow-sm">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-display text-lg font-bold leading-none text-light-on-surface">
                  MessMate
                </span>
                <span className="text-[11px] font-semibold text-light-on-surface-variant">
                  Admin Command
                </span>
              </span>
            </Link>

            <nav aria-label="Admin Sidebar Navigation" className="flex flex-col gap-1">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={
                      active
                        ? "flex items-center gap-2.5 rounded-lg bg-light-primary-soft px-3 py-2 text-xs font-semibold text-light-on-primary-soft transition"
                        : "flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-light-on-surface-variant transition hover:bg-light-surface-subtle hover:text-light-on-surface"
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1 rounded-xl border border-light-outline-variant bg-light-surface-subtle p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-light-on-surface">
                  API &amp; DB Health
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-light-success">
                  <span className="h-2 w-2 rounded-full bg-light-success" aria-hidden="true" />
                  Synced
                </span>
              </div>
              <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                IST Read-Time Active
              </span>
            </div>

            {adminName && (
              <div className="truncate rounded-lg border border-light-outline-variant bg-light-surface px-3 py-1.5 text-xs font-medium text-light-on-surface-variant">
                {adminName}
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={handleLogout}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </aside>

        {/* Right Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Admin Header */}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-light-outline-variant bg-light-surface/95 px-4 py-3 backdrop-blur lg:hidden">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Open admin menu"
                onClick={() => setDrawerOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <div className="flex flex-col">
                <span className="font-display text-base font-bold leading-none">MessMate</span>
                <span className="text-[11px] font-semibold text-light-on-surface-variant">
                  Admin Command
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-light-success-container px-2.5 py-1 text-[11px] font-semibold text-light-on-success-container">
                <span className="relative flex h-2 w-2 items-center justify-center">
                  <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-light-success" />
                </span>
                Live
              </span>
              <Button type="button" variant="outline" size="sm" onClick={handleLogout}>
                Sign out
              </Button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
