"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell,
  CalendarOff,
  Home,
  Menu as MenuIcon,
  MessageSquareWarning,
  QrCode,
  Settings,
  Users,
  UtensilsCrossed,
  X,
} from "lucide-react";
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
import { resolveStudentPageBackground, type BackgroundTone } from "@/lib/ui/page-backgrounds";

const PRIMARY_STUDENT_NAV = [
  { href: "/dashboard", mobileLabel: "Home", desktopLabel: "Dashboard" },
  { href: "/menu", mobileLabel: "Menu", desktopLabel: "Menu" },
  { href: "/meals", mobileLabel: "Cancel", desktopLabel: "Cancel Meal" },
  { href: "/qr", mobileLabel: "QR Pass", desktopLabel: "QR Pass" },
] as const;

const MOBILE_BOTTOM_NAV = [
  { href: "/dashboard", label: "Home", Icon: Home },
  { href: "/qr", label: "QR Pass", Icon: QrCode },
  { href: "/menu", label: "Menu", Icon: UtensilsCrossed },
] as const;

const SECONDARY_STUDENT_LINKS = [
  { href: "/guests", label: "Guests", Icon: Users },
  { href: "/notifications", label: "Alerts", Icon: Bell },
  { href: "/complaints", label: "Complaints", Icon: MessageSquareWarning },
  { href: "/settings", label: "Settings", Icon: Settings },
] as const;

const MOBILE_MORE_LINKS = [
  { href: "/meals", label: "Cancel Meal", Icon: CalendarOff },
  ...SECONDARY_STUDENT_LINKS,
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
  mobileBg,
  desktopBg,
  objectPosition,
  tone,
  children,
}: {
  userLabel?: string;
  approved?: boolean;
  refundBalancePaise?: number;
  mobileBg?: string;
  desktopBg?: string;
  objectPosition?: string;
  tone?: BackgroundTone;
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
          objectPosition={objectPosition}
          tone={tone}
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
  mobileBg,
  desktopBg,
  objectPosition,
  tone,
  children,
}: {
  approved?: boolean;
  refundBalancePaise?: number;
  mobileBg?: string;
  desktopBg?: string;
  objectPosition?: string;
  tone?: BackgroundTone;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { status: realtimeStatus, disconnect, syncNow } = useRealtimeStatus();
  const [liveRefundPaise, setLiveRefundPaise] = useState<number | undefined>(refundBalancePaise);
  const [refundPulse, setRefundPulse] = useState(false);
  const [navToast, setNavToast] = useState<string | null>(null);
  const [liveToast, setLiveToast] = useState<{ title: string; body: string } | null>(null);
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

  const routeBg = resolveStudentPageBackground(pathname);
  const resolvedMobileBg = mobileBg ?? routeBg.mobileBg;
  const resolvedDesktopBg = desktopBg ?? routeBg.desktopBg;
  const resolvedObjectPos = objectPosition ?? routeBg.objectPosition;
  const resolvedTone = tone ?? routeBg.tone;

  return (
    <div
      id="messmate-root"
      className="relative overflow-x-hidden min-h-screen w-full flex flex-col justify-between bg-[#FAF8F5]"
    >
      <StitchBackdropLayer
        mobileBg={resolvedMobileBg}
        desktopBg={resolvedDesktopBg}
        objectPosition={resolvedObjectPos}
        tone={resolvedTone}
      />

      <div
        className={`relative z-10 flex-1 flex flex-col justify-between max-w-6xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-5 lg:pt-6 gap-4 lg:gap-6 ${
          approved ? "pb-[calc(5.75rem+env(safe-area-inset-bottom))] md:pb-6" : "pb-6"
        }`}
      >
        {/* Top Brand & Navigation Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <Link
            href={approved ? "/dashboard" : "/"}
            className="group flex items-center gap-gutter-sm min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <motion.div
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.96 }}
              transition={MM_SPRING}
              className="w-9 h-9 md:w-10 md:h-10 rounded bg-light-primary-container flex items-center justify-center text-light-on-primary-container shadow-sm shrink-0"
            >
              <span
                className="material-symbols-outlined text-headline-sm md:text-headline-md"
                aria-hidden="true"
              >
                restaurant
              </span>
            </motion.div>
            <div className="flex flex-col min-w-0">
              <span
                data-design-text-token="headline-sm"
                className="font-headline text-base sm:text-headline-sm text-light-on-surface leading-none mm-brand-settle truncate"
              >
                MessMate
              </span>
              <span
                data-design-text-token="label-md"
                className="hidden min-[360px]:inline font-label text-label-sm sm:text-label-md text-light-on-surface-variant truncate"
              >
                {approved ? "Student Portal" : "Hostel Mess Management"}
              </span>
            </div>
          </Link>

          {approved && (
            <nav
              aria-label="Student Portal Navigation"
              className="hidden md:inline-flex flex-wrap bg-light-surface border border-light-outline-variant rounded-md p-1 shadow-sm items-center gap-0.5"
            >
              {PRIMARY_STUDENT_NAV.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative px-2.5 lg:px-3 py-1.5 rounded font-label text-label-md transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                    <span className="relative z-10 inline-flex items-center gap-1">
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
                    className={`relative px-2 lg:px-2.5 py-1.5 rounded font-label text-label-sm transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
              <span className="hidden min-[375px]:inline-flex">
                <ConnectionStatusPill
                  status={realtimeStatus}
                  onSyncClick={() => void syncNow()}
                  compact
                />
              </span>

              <motion.span
                id="header-refund-badge"
                role="status"
                whileHover={{ y: -1 }}
                transition={{ duration: 0.18, ease: MM_EASE }}
                className={`inline-flex items-center gap-1 px-2 py-1 sm:px-3 sm:py-1.5 rounded-full bg-light-success-container text-light-on-success-container font-label text-xs sm:text-label-md shrink-0 shadow-sm tabular-nums transition-all duration-300 ${
                  refundPulse ? "ring-2 ring-light-primary/40 scale-[1.03]" : ""
                }`}
              >
                <span className="material-symbols-outlined text-sm sm:text-body-md" aria-hidden="true">
                  account_balance_wallet
                </span>
                <span>
                  <span className="hidden sm:inline">Refund: </span>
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

              {/* Mobile header omits duplicate hamburger; More tab on bottom bar toggles quick sheet */}

              <motion.button
                id="btn-signout"
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.96 }}
                onClick={handleLogout}
                className="inline-flex h-9 items-center justify-center px-2.5 md:px-gutter-md md:h-auto md:py-2 rounded bg-light-surface border border-light-outline-variant text-light-on-surface font-label text-xs md:text-label-md shrink-0 shadow-sm transition duration-press-feedback ease-press-feedback hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Sign out</span>
              </motion.button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <span className="hidden min-[375px]:inline-flex">
                <ConnectionStatusPill
                  status={realtimeStatus}
                  onSyncClick={() => void syncNow()}
                  compact
                />
              </span>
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

        {/* Mobile More Quick-Access Sheet (opened from bottom bar More button) */}
        <AnimatePresence initial={false}>
          {approved && mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.2, ease: MM_EASE }}
              className="md:hidden fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] inset-x-3 z-40"
            >
              <div
                aria-label="More student destinations"
                className="rounded-xl border border-light-outline-variant bg-light-surface p-3 shadow-lg flex flex-col gap-2"
              >
                <div className="flex items-center justify-between px-1 pb-1 border-b border-light-outline-variant">
                  <span className="font-label text-label-md text-light-on-surface">
                    More Services
                  </span>
                  <button
                    type="button"
                    aria-label="Close more menu"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded bg-light-surface-subtle text-light-on-surface-variant"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MOBILE_MORE_LINKS.map((item) => {
                    const active = pathname === item.href;
                    const NavIcon = item.Icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-md font-label text-label-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? "bg-light-success-container text-light-on-success-container"
                            : "bg-light-surface-subtle text-light-on-surface hover:bg-light-surface-container-low"
                        }`}
                      >
                        <NavIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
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

        <footer className="pt-gutter-sm border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
          <span
            data-design-text-token="label-md"
            className="font-label text-label-md text-light-on-surface-variant"
          >
            MessMate Hostel Portal
          </span>
        </footer>
      </div>

      {/* Single Sticky Mobile Bottom Navigation (<768px) */}
      {approved && (
        <nav
          aria-label="Mobile Student Navigation"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface/95 backdrop-blur border-t border-light-outline-variant shadow-[0_-4px_16px_rgba(0,0,0,0.06)] grid grid-cols-4 gap-1 px-2 pt-1.5 pb-1.5"
        >
          {MOBILE_BOTTOM_NAV.map((item) => {
            const active = pathname === item.href;
            const MobileIcon = item.Icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md font-label text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "text-light-on-success-container font-semibold"
                    : "text-light-on-surface-variant hover:bg-light-surface-subtle"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="student-mobile-nav-active"
                    transition={MM_SPRING}
                    className="absolute inset-0 rounded-md bg-light-success-container"
                    aria-hidden="true"
                  />
                )}
                <MobileIcon className="relative z-10 h-4 w-4" aria-hidden="true" />
                <span className="relative z-10 leading-none">{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            aria-label="Toggle quick navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md font-label text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              mobileMenuOpen || MOBILE_MORE_LINKS.some((m) => m.href === pathname)
                ? "text-light-on-success-container font-semibold"
                : "text-light-on-surface-variant hover:bg-light-surface-subtle"
            }`}
          >
            {(mobileMenuOpen || MOBILE_MORE_LINKS.some((m) => m.href === pathname)) && (
              <span
                className="absolute inset-0 rounded-md bg-light-success-container"
                aria-hidden="true"
              />
            )}
            <MenuIcon className="relative z-10 h-4 w-4" aria-hidden="true" />
            <span className="relative z-10 leading-none">More</span>
          </button>
        </nav>
      )}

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
            className="fixed bottom-20 md:bottom-6 left-1/2 z-50 inline-flex items-center gap-gutter-xs px-4 py-2 rounded-full bg-charcoal text-light-on-primary font-label text-label-md shadow-md"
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
