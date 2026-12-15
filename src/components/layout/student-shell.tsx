"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { DemoModeBanner } from "@/components/layout/demo-mode-banner";
import { StitchBackdropLayer } from "@/components/layout/stitch-frame";
import {
  AnimatedValueTransition,
  MM_EASE,
  MM_SPRING,
  StudentMotionProvider,
} from "@/components/motion/student-motion";
import { ConnectionStatusPill } from "@/components/realtime/connection-status-pill";
import {
  RealtimeProvider,
  useRealtimeEvent,
  useRealtimeResync,
  useRealtimeStatus,
} from "@/components/realtime/realtime-provider";
import { formatInr } from "@/lib/money/paise";
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";
import { formatIstDateTime } from "@/lib/time/ist";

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
  { href: "/settings", label: "Settings" },
] as const;

interface StudentNotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  payloadJson?: { href?: string } | null;
  readAt: string | null;
  createdAt: string;
}

export function StudentShell({
  userLabel,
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
  return (
    <StudentMotionProvider>
      <RealtimeProvider userId={userLabel} enabled>
        <StudentShellInner
          approved={approved}
          refundBalancePaise={refundBalancePaise}
          mobileBg={mobileBg}
          desktopBg={desktopBg}
        >
          {children}
        </StudentShellInner>
      </RealtimeProvider>
    </StudentMotionProvider>
  );
}

function StudentShellInner({
  approved = false,
  refundBalancePaise,
  mobileBg = "/images/dashboard-mobile-bg.png",
  desktopBg = "/images/dashboard-desktop-bg.png",
  children,
}: {
  approved?: boolean;
  refundBalancePaise?: number;
  mobileBg?: string;
  desktopBg?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { status: realtimeStatus, disconnect, syncNow } = useRealtimeStatus();
  const [liveRefundPaise, setLiveRefundPaise] = useState<number | undefined>(refundBalancePaise);
  const [refundPulse, setRefundPulse] = useState(false);
  const [navToast, setNavToast] = useState<string | null>(null);
  const [liveToast, setLiveToast] = useState<{ title: string; body: string } | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [bellSwing, setBellSwing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<StudentNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const prevUnreadRef = useRef(0);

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

  const refreshRefundBalance = useCallback(async () => {
    if (!approved) return;
    try {
      const res = await fetch("/api/student/profile", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        clearAllAccountOfflineData();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as { refundBalancePaise?: number };
      if (typeof json.refundBalancePaise === "number") {
        setLiveRefundPaise((prev) => {
          if (prev !== undefined && prev !== json.refundBalancePaise) {
            setRefundPulse(true);
            setTimeout(() => setRefundPulse(false), 1200);
          }
          return json.refundBalancePaise;
        });
      }
    } catch {
      // Ignore transient network errors
    }
  }, [approved]);

  const refreshNotifications = useCallback(async () => {
    if (!approved) return;
    try {
      const res = await fetch("/api/student/notifications", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        clearAllAccountOfflineData();
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        notifications?: StudentNotificationItem[];
        unreadCount?: number;
      };
      if (Array.isArray(json.notifications)) {
        setNotifications(json.notifications);
        setUnreadCount(
          typeof json.unreadCount === "number"
            ? json.unreadCount
            : json.notifications.filter((n) => !n.readAt).length
        );
      }
    } catch {
      // Ignore transient network errors
    }
  }, [approved]);

  useEffect(() => {
    if (!approved) return;
    if (refundBalancePaise === undefined) {
      void refreshRefundBalance();
    }
    void refreshNotifications();
  }, [approved, refundBalancePaise, refreshNotifications, refreshRefundBalance]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBellOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (unreadCount > prevUnreadRef.current) {
      setBellSwing(true);
      const timer = setTimeout(() => setBellSwing(false), 900);
      prevUnreadRef.current = unreadCount;
      return () => clearTimeout(timer);
    }
    prevUnreadRef.current = unreadCount;
    return undefined;
  }, [unreadCount]);

  useRealtimeEvent(
    ["meal.cancelled", "meal.uncancelled", "refund.paid", "student.approved", "subscription.updated"],
    () => {
      void refreshRefundBalance();
    }
  );

  useRealtimeEvent(["notification.created", "notification.read"], (evt) => {
    if (!approved) return;
    void refreshNotifications();
    if (evt.eventType === "notification.created") {
      setBellSwing(true);
      setTimeout(() => setBellSwing(false), 900);
      const title = typeof evt.payload.title === "string" ? evt.payload.title : "MessMate Update";
      const body = typeof evt.payload.body === "string" ? evt.payload.body : "";
      setLiveToast({ title, body });
      setTimeout(() => {
        setLiveToast((curr) => (curr?.title === title && curr?.body === body ? null : curr));
      }, 4500);
    }
  });

  useRealtimeResync(() => {
    if (!approved) return;
    void Promise.all([refreshRefundBalance(), refreshNotifications()]);
  });

  const handleOpenNotification = async (item: StudentNotificationItem) => {
    setBellOpen(false);
    if (!item.readAt) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      await fetch("/api/student/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: item.id }),
      }).catch(() => undefined);
    }
    const targetHref =
      item.payloadJson && typeof item.payloadJson.href === "string"
        ? item.payloadJson.href
        : "/notifications";
    router.push(targetHref);
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) =>
      prev.map((n) => (n.readAt ? n : { ...n, readAt: new Date().toISOString() }))
    );
    setUnreadCount(0);
    await fetch("/api/student/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    }).catch(() => undefined);
  };

  const handleLogout = async () => {
    setNavToast("Signing out...");
    disconnect();
    setNotifications([]);
    setUnreadCount(0);
    clearAllAccountOfflineData();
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
            className="group flex items-center gap-gutter-sm min-w-0"
          >
            <motion.div
              whileHover={{ scale: 1.06, rotate: -3 }}
              whileTap={{ scale: 0.95 }}
              transition={MM_SPRING}
              className="w-9 h-9 lg:w-10 lg:h-10 rounded bg-light-primary-container flex items-center justify-center text-light-on-primary-container shadow-sm shrink-0"
            >
              <span
                className="material-symbols-outlined text-headline-sm lg:text-headline-md transition-transform duration-200 group-hover:scale-110"
                aria-hidden="true"
              >
                restaurant
              </span>
            </motion.div>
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
                    className={`relative px-3 py-1.5 rounded font-label text-label-md transition-colors duration-200 ${
                      active
                        ? "text-light-on-primary-soft"
                        : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-subtle"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="student-desktop-nav-active"
                        transition={MM_SPRING}
                        className="absolute inset-0 rounded bg-light-primary-soft"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1 transition-transform duration-150 hover:-translate-y-px">
                      {item.desktopLabel}
                    </span>
                  </Link>
                );
              })}
              {SECONDARY_STUDENT_LINKS.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative px-2.5 py-1.5 rounded font-label text-label-sm transition-colors duration-200 ${
                      active
                        ? "text-light-on-surface"
                        : "text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-subtle"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="student-desktop-nav-secondary-active"
                        transition={MM_SPRING}
                        className="absolute inset-0 rounded bg-light-surface-container"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          )}

          {approved ? (
            <div className="flex items-center gap-gutter-xs lg:gap-gutter-sm shrink-0">
              <ConnectionStatusPill
                status={realtimeStatus}
                onSyncClick={() => void syncNow()}
                compact
              />

              <motion.span
                id="header-refund-badge"
                role="status"
                whileHover={{ y: -1 }}
                transition={{ duration: 0.18, ease: MM_EASE }}
                className={`inline-flex items-center gap-gutter-xs px-2.5 py-1 lg:px-3 lg:py-1.5 rounded-full bg-light-success-container text-light-on-success-container font-label text-label-md shrink-0 shadow-sm tabular-nums transition-all duration-300 ${
                  refundPulse ? "ring-2 ring-light-primary/40 scale-[1.03]" : ""
                }`}
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  account_balance_wallet
                </span>
                <span>
                  Refund:{" "}
                  <AnimatedValueTransition valueKey={liveRefundPaise ?? 0}>
                    {liveRefundPaise !== undefined ? formatInr(liveRefundPaise) : "₹0"}
                  </AnimatedValueTransition>
                </span>
              </motion.span>

              <div className="relative" ref={bellRef}>
                <motion.button
                  id="student-notification-bell"
                  type="button"
                  aria-label="Student notifications"
                  aria-expanded={bellOpen}
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => setBellOpen((o) => !o)}
                  className="relative inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low shadow-sm transition"
                >
                  <motion.span
                    className="material-symbols-outlined text-body-lg"
                    aria-hidden="true"
                    animate={bellSwing ? { rotate: [0, -15, 14, -10, 8, -4, 0] } : { rotate: 0 }}
                    transition={{ duration: 0.65, ease: "easeInOut" }}
                  >
                    notifications
                  </motion.span>
                  <AnimatePresence>
                    {unreadCount > 0 ? (
                      <motion.span
                        key="unread-badge"
                        data-testid="student-unread-badge"
                        initial={{ scale: 0.3, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.3, opacity: 0 }}
                        transition={MM_SPRING}
                        className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-primary text-light-on-primary text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm"
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </motion.span>
                    ) : null}
                  </AnimatePresence>
                </motion.button>

                <AnimatePresence>
                  {bellOpen ? (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.2, ease: MM_EASE }}
                      className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-md bg-light-surface border border-light-outline-variant shadow-lg z-40 overflow-hidden origin-top-right"
                    >
                      <div className="flex items-center justify-between px-3 py-2 border-b border-light-outline-variant bg-light-surface-subtle">
                        <span className="font-label text-label-md text-light-on-surface">
                          Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          {unreadCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => void handleMarkAllRead()}
                              className="text-xs font-label text-light-primary hover:underline"
                            >
                              Mark all read
                            </button>
                          ) : null}
                          <Link
                            href="/notifications"
                            onClick={() => setBellOpen(false)}
                            className="text-xs font-label text-light-on-surface-variant hover:underline"
                          >
                            View all
                          </Link>
                        </div>
                      </div>
                      <div className="max-h-72 overflow-y-auto divide-y divide-light-outline-variant">
                        {notifications.length === 0 ? (
                          <p className="p-3 text-xs font-body text-light-on-surface-variant text-center">
                            No notifications yet.
                          </p>
                        ) : (
                          notifications.slice(0, 8).map((item, idx) => (
                            <motion.button
                              key={item.id}
                              type="button"
                              initial={{ opacity: 0, x: -6 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: idx * 0.03, duration: 0.18, ease: MM_EASE }}
                              onClick={() => void handleOpenNotification(item)}
                              className={`w-full text-left px-3 py-2.5 hover:bg-light-surface-subtle transition flex flex-col gap-0.5 ${
                                item.readAt ? "opacity-75" : "bg-light-primary-soft/20"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-label text-label-sm text-light-on-surface truncate">
                                  {item.title}
                                </span>
                                {!item.readAt ? (
                                  <span className="w-2 h-2 rounded-full bg-light-primary shrink-0" />
                                ) : null}
                              </div>
                              <span className="font-body text-xs text-light-on-surface-variant line-clamp-2">
                                {item.body}
                              </span>
                              <span className="font-label text-[11px] text-light-on-surface-variant tabular-nums">
                                {formatIstDateTime(new Date(item.createdAt))}
                              </span>
                            </motion.button>
                          ))
                        )}
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>

              {/* Mobile Quick Menu Hamburger */}
              <motion.button
                type="button"
                aria-label="Toggle quick navigation menu"
                aria-expanded={mobileMenuOpen}
                whileTap={{ scale: 0.92 }}
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low shadow-sm transition"
              >
                <span className="relative flex flex-col justify-center items-center w-4 h-4 gap-1">
                  <motion.span
                    animate={mobileMenuOpen ? { rotate: 45, y: 6 } : { rotate: 0, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="block h-0.5 w-4 rounded bg-light-on-surface"
                  />
                  <motion.span
                    animate={mobileMenuOpen ? { opacity: 0, scaleX: 0 } : { opacity: 1, scaleX: 1 }}
                    transition={{ duration: 0.15 }}
                    className="block h-0.5 w-4 rounded bg-light-on-surface"
                  />
                  <motion.span
                    animate={mobileMenuOpen ? { rotate: -45, y: -6 } : { rotate: 0, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="block h-0.5 w-4 rounded bg-light-on-surface"
                  />
                </span>
              </motion.button>

              <motion.button
                id="btn-signout"
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={handleLogout}
                className="inline-flex items-center justify-center px-2.5 py-1.5 lg:px-gutter-md lg:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-label-md shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low"
              >
                <span>Sign out</span>
              </motion.button>
            </div>
          ) : (
            <div className="flex items-center gap-gutter-xs lg:gap-gutter-sm shrink-0">
              <ConnectionStatusPill
                status={realtimeStatus}
                onSyncClick={() => void syncNow()}
                compact
              />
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

        {/* Smooth Mobile Expandable Quick Navigation Drawer */}
        <AnimatePresence initial={false}>
          {approved && mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0, y: -6 }}
              animate={{ opacity: 1, height: "auto", y: 0 }}
              exit={{ opacity: 0, height: 0, y: -6 }}
              transition={{ duration: 0.22, ease: MM_EASE }}
              className="lg:hidden overflow-hidden"
            >
              <div className="rounded-md border border-light-outline-variant bg-light-surface p-2.5 shadow-sm flex flex-col gap-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {SECONDARY_STUDENT_LINKS.map((item) => {
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`px-2 py-2 rounded text-center font-label text-label-sm transition ${
                          active
                            ? "bg-light-primary-soft text-light-on-primary-soft"
                            : "bg-light-surface-subtle text-light-on-surface hover:bg-light-surface-container-low"
                        }`}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="sm:hidden w-full py-1.5 rounded border border-light-outline-variant bg-light-surface-subtle font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-low"
                >
                  Sign out
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content */}
        <motion.main
          key={pathname}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: MM_EASE }}
          className="flex-1 flex flex-col gap-gutter-md lg:gap-gutter-lg"
        >
          {children}
        </motion.main>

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
                      className={`relative flex items-center justify-center gap-1 py-1.5 rounded font-label text-label-sm transition ${
                        active
                          ? "text-light-on-primary-soft"
                          : "text-light-on-surface-variant hover:bg-light-surface-subtle"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="student-mobile-nav-active"
                          transition={MM_SPRING}
                          className="absolute inset-0 rounded bg-light-primary-soft"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{item.mobileLabel}</span>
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

      <AnimatePresence>
        {liveToast && (
          <motion.div
            id="student-realtime-toast"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.22, ease: MM_EASE }}
            className="fixed top-4 right-4 z-50 max-w-sm rounded-md bg-light-surface border border-light-primary/40 shadow-lg px-4 py-3"
          >
            <p className="font-label text-label-md text-light-on-surface">{liveToast.title}</p>
            {liveToast.body ? (
              <p className="font-body text-xs text-light-on-surface-variant mt-0.5 line-clamp-2">
                {liveToast.body}
              </p>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {navToast && (
          <motion.div
            id="nav-transition-toast"
            role="status"
            initial={{ opacity: 0, y: 12, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 10, x: "-50%" }}
            transition={{ duration: 0.2, ease: MM_EASE }}
            className="fixed bottom-4 lg:bottom-6 left-1/2 z-50 inline-flex items-center gap-gutter-xs px-4 py-2 rounded-full bg-charcoal text-light-on-primary font-label text-label-md shadow-md"
          >
            <span
              className="material-symbols-outlined text-body-md animate-spin-icon"
              aria-hidden="true"
            >
              progress_activity
            </span>
            <span>{navToast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
