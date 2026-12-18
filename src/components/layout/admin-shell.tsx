"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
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
import { clearAllAccountOfflineData } from "@/lib/pwa/offline-cache";
import { resolveAdminPageBackground } from "@/lib/ui/page-backgrounds";
import { ConnectionStatusPill } from "@/components/realtime/connection-status-pill";
import {
  RealtimeProvider,
  useRealtimeEvent,
  useRealtimeResync,
  useRealtimeStatus,
} from "@/components/realtime/realtime-provider";
import { Button } from "@/components/ui/button";
import { formatIstDateTime } from "@/lib/time/ist";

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

interface AdminNotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  payloadJson?: { studentProfileId?: string; studentName?: string; href?: string } | null;
  readAt: string | null;
  createdAt: string;
}

const DEFAULT_ADMIN_POLL_MS = 15_000;
const DEMO_ADMIN_POLL_MS = 5_000;

function resolveAdminPollMs(demoMode: boolean): number {
  const raw = Number(process.env.NEXT_PUBLIC_ADMIN_POLL_MS ?? "");
  if (Number.isFinite(raw) && raw >= 200) return raw;
  return demoMode ? DEMO_ADMIN_POLL_MS : DEFAULT_ADMIN_POLL_MS;
}

export interface AdminRuntimeStatus {
  pollState: "checking" | "live" | "reconnecting";
  healthOk: boolean | null;
  istTime: string | null;
  demoMode: boolean;
}

export function AdminShell({
  adminName,
  children,
}: {
  adminName?: string;
  children: React.ReactNode;
}) {
  return (
    <RealtimeProvider userId={adminName} enabled>
      <AdminShellInner adminName={adminName}>{children}</AdminShellInner>
    </RealtimeProvider>
  );
}

function AdminShellInner({
  adminName,
  children,
}: {
  adminName?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { status: realtimeStatus, disconnect, syncNow } = useRealtimeStatus();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  const [istTime, setIstTime] = useState<string | null>(null);
  const [pollState, setPollState] = useState<"checking" | "live" | "reconnecting">("checking");

  const seenIdsRef = useRef<Set<string> | null>(null);
  const prevPendingRef = useRef<number | null>(null);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const lastPollOkAtRef = useRef<number | null>(null);

  const emitStatus = useCallback((next: AdminRuntimeStatus) => {
    if (typeof window !== "undefined") {
      (window as unknown as { __messmateAdminStatus?: AdminRuntimeStatus }).__messmateAdminStatus =
        next;
      window.dispatchEvent(new CustomEvent("messmate:admin-status", { detail: next }));
    }
  }, []);

  const lastHealthFetchAtRef = useRef<number>(0);

  const pollNotifications = useCallback(async () => {
    const activePollMs = resolveAdminPollMs(demoMode);
    const nowMs = Date.now();
    const shouldFetchHealth =
      healthOk === null || !istTime || nowMs - lastHealthFetchAtRef.current >= 45_000;
    try {
      const [notifRes, healthRes] = await Promise.all([
        fetch("/api/admin/notifications", { cache: "no-store" }),
        shouldFetchHealth ? fetch("/api/health", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (notifRes.status === 401) {
        window.location.assign("/admin/login?expired=1");
        return;
      }

      let nextHealthOk: boolean | null = healthOk;
      let nextIstTime = istTime;
      let nextDemoMode = demoMode;

      if (healthRes) {
        lastHealthFetchAtRef.current = nowMs;
        if (healthRes.ok) {
          const hJson = (await healthRes.json()) as {
            ok?: boolean;
            demoMode?: boolean;
            istTime?: string;
          };
          nextHealthOk = hJson.ok === true;
          nextIstTime = hJson.istTime ?? null;
          if (typeof hJson.demoMode === "boolean") {
            nextDemoMode = hJson.demoMode;
          }
        } else {
          nextHealthOk = false;
        }
      }

      if (!notifRes.ok) {
        setPollState("reconnecting");
        setHealthOk(nextHealthOk);
        setIstTime(nextIstTime);
        setDemoMode(nextDemoMode);
        emitStatus({
          pollState: "reconnecting",
          healthOk: nextHealthOk,
          istTime: nextIstTime,
          demoMode: nextDemoMode,
        });
        return;
      }

      const json = (await notifRes.json()) as {
        notifications?: AdminNotificationItem[];
        unreadCount?: number;
        pendingApprovalsCount?: number;
        demoMode?: boolean;
      };
      if (typeof json.demoMode === "boolean") {
        nextDemoMode = json.demoMode;
      }
      const items = json.notifications ?? [];
      const nextUnread = json.unreadCount ?? 0;
      const nextPending = json.pendingApprovalsCount ?? 0;

      if (seenIdsRef.current !== null) {
        const newlyArrived = items.find((item) => !seenIdsRef.current!.has(item.id));
        if (newlyArrived) {
          const toastLabel =
            newlyArrived.type === "NEW_REGISTRATION"
              ? `New registration: ${newlyArrived.payloadJson?.studentName ?? newlyArrived.body}`
              : newlyArrived.title;
          setToastText(toastLabel);
          setTimeout(() => setToastText(null), 5000);
        }
      }
      seenIdsRef.current = new Set(items.map((i) => i.id));

      if (prevPendingRef.current !== null && prevPendingRef.current !== nextPending) {
        window.dispatchEvent(new CustomEvent("messmate:admin-queue-refresh"));
      }
      prevPendingRef.current = nextPending;

      lastPollOkAtRef.current = Date.now();
      setNotifications(items);
      setUnreadCount(nextUnread);
      setPendingApprovalsCount(nextPending);
      setDemoMode(nextDemoMode);
      setHealthOk(nextHealthOk);
      setIstTime(nextIstTime);
      const effectivePollState = realtimeStatus === "live" ? "live" : "reconnecting";
      setPollState(effectivePollState);
      emitStatus({
        pollState: effectivePollState,
        healthOk: nextHealthOk,
        istTime: nextIstTime,
        demoMode: nextDemoMode,
      });
    } catch {
      const stale =
        lastPollOkAtRef.current === null ||
        Date.now() - lastPollOkAtRef.current > activePollMs + 2000;
      const nextState = stale ? "reconnecting" : "live";
      setPollState(nextState);
      emitStatus({
        pollState: nextState,
        healthOk: false,
        istTime,
        demoMode,
      });
    }
  }, [demoMode, emitStatus, healthOk, istTime, realtimeStatus]);

  useRealtimeEvent(
    [
      "notification.created",
      "notification.read",
      "student.registered",
      "student.email_verified",
      "student.reapplied",
      "student.approved",
      "student.rejected",
      "student.rejection_reversed",
      "student.suspended",
      "student.unsuspended",
      "complaint.submitted",
      "complaint.updated",
      "meal.cancelled",
      "meal.uncancelled",
      "meal.closed",
      "meal.reopened",
      "guest.booked",
      "guest.served",
      "qr.served",
      "subscription.updated",
      "refund.paid",
    ],
    () => {
      void pollNotifications();
    }
  );

  useRealtimeResync(() => {
    void pollNotifications();
  });

  useEffect(() => {
    const mappedState: AdminRuntimeStatus["pollState"] =
      realtimeStatus === "live"
        ? "live"
        : realtimeStatus === "connecting"
          ? "checking"
          : "reconnecting";
    setPollState(mappedState);
    emitStatus({
      pollState: mappedState,
      healthOk,
      istTime,
      demoMode,
    });
  }, [demoMode, emitStatus, healthOk, istTime, realtimeStatus]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title =
      pendingApprovalsCount > 0
        ? `(${pendingApprovalsCount}) Approvals · MessMate`
        : "MessMate — Hostel Mess Management Portal";
  }, [pendingApprovalsCount]);

  useEffect(() => {
    const baseMs = resolveAdminPollMs(demoMode);
    const intervalMs = realtimeStatus === "live" ? Math.max(baseMs, 30_000) : baseMs;
    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) return;
      timer = setInterval(() => {
        if (!document.hidden) {
          void pollNotifications();
        }
        if (
          lastPollOkAtRef.current !== null &&
          Date.now() - lastPollOkAtRef.current > intervalMs + 2500
        ) {
          setPollState("reconnecting");
        }
      }, intervalMs);
    };

    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        void pollNotifications();
        startPolling();
      }
    };

    const onFocus = () => {
      if (!document.hidden) {
        void pollNotifications();
      }
    };

    void pollNotifications();
    if (!document.hidden) startPolling();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);

    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [demoMode, pollNotifications, realtimeStatus]);

  useEffect(() => {
    if (!bellOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [bellOpen]);

  const handleMarkAllRead = async () => {
    const res = await fetch("/api/admin/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_all_read" }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        notifications?: AdminNotificationItem[];
        unreadCount?: number;
        pendingApprovalsCount?: number;
      };
      setNotifications(json.notifications ?? []);
      setUnreadCount(json.unreadCount ?? 0);
      if (typeof json.pendingApprovalsCount === "number") {
        setPendingApprovalsCount(json.pendingApprovalsCount);
      }
    }
  };

  const handleNotificationClick = async (item: AdminNotificationItem) => {
    setBellOpen(false);
    if (!item.readAt) {
      await fetch("/api/admin/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", notificationId: item.id }),
      }).catch(() => undefined);
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (item.payloadJson?.href) {
      router.push(item.payloadJson.href);
      return;
    }
    const profileId = item.payloadJson?.studentProfileId;
    if (item.type === "NEW_COMPLAINT") {
      router.push("/admin/complaints");
    } else if (item.type === "MEAL_CANCELLED" || item.type === "GUEST_BOOKED") {
      router.push("/admin/counts");
    } else if (item.type === "RENEWAL_REQUESTED") {
      router.push("/admin/students");
    } else if (profileId) {
      router.push(`/admin?highlight=${encodeURIComponent(profileId)}#approval-queue`);
    } else {
      router.push("/admin#approval-queue");
    }
  };

  const handleLogout = async () => {
    disconnect();
    seenIdsRef.current = null;
    prevPendingRef.current = null;
    setNotifications([]);
    setUnreadCount(0);
    setPendingApprovalsCount(0);
    clearAllAccountOfflineData();
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  };

  const adminBackground = resolveAdminPageBackground(pathname);

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-[#FAF8F5] text-light-on-surface">
      <StitchBackdropLayer
        mobileBg={adminBackground.mobileBg}
        desktopBg={adminBackground.desktopBg}
        objectPosition={adminBackground.objectPosition}
        tone={adminBackground.tone}
      />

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
                  const useHardNav =
                    item.href === "/admin/scanner" || pathname === "/admin/scanner";
                  const navClasses = active
                    ? "flex items-center justify-between gap-2.5 rounded-lg bg-light-primary-soft px-3 py-2.5 text-xs font-semibold text-light-on-primary-soft"
                    : "flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-xs font-semibold text-light-on-surface-variant hover:bg-light-surface-subtle hover:text-light-on-surface";
                  const inner = (
                    <>
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.href === "/admin" && pendingApprovalsCount > 0 && (
                        <span className="rounded-full bg-light-primary px-2 py-0.5 text-[11px] font-bold text-light-on-primary tabular-nums">
                          {pendingApprovalsCount}
                        </span>
                      )}
                    </>
                  );
                  return useHardNav ? (
                    <a
                      key={item.href}
                      href={item.href}
                      onClick={() => setDrawerOpen(false)}
                      className={navClasses}
                    >
                      {inner}
                    </a>
                  ) : (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setDrawerOpen(false)}
                      className={navClasses}
                    >
                      {inner}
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
                const useHardNav = item.href === "/admin/scanner" || pathname === "/admin/scanner";
                const navClasses = active
                  ? "flex items-center justify-between gap-2.5 rounded-lg bg-light-primary-soft px-3 py-2 text-xs font-semibold text-light-on-primary-soft transition"
                  : "flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-light-on-surface-variant transition hover:bg-light-surface-subtle hover:text-light-on-surface";
                const inner = (
                  <>
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.href === "/admin" && pendingApprovalsCount > 0 && (
                      <span
                        data-testid="sidebar-pending-badge"
                        className="rounded-full bg-light-primary px-2 py-0.5 text-[11px] font-bold text-light-on-primary tabular-nums"
                      >
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </>
                );
                return useHardNav ? (
                  <a key={item.href} href={item.href} className={navClasses}>
                    {inner}
                  </a>
                ) : (
                  <Link key={item.href} href={item.href} className={navClasses}>
                    {inner}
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
                {healthOk === null ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-light-on-surface-variant">
                    <span className="h-2 w-2 rounded-full bg-light-outline" aria-hidden="true" />
                    Checking...
                  </span>
                ) : healthOk && pollState === "live" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-light-success">
                    <span className="h-2 w-2 rounded-full bg-light-success" aria-hidden="true" />
                    Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-light-warning">
                    <span className="h-2 w-2 rounded-full bg-light-warning" aria-hidden="true" />
                    {healthOk ? "Reconnecting" : "Unreachable"}
                  </span>
                )}
              </div>
              <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                {istTime ?? "Checking server IST time..."}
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
          {/* Top Admin Header (Mobile menu + Desktop/Mobile Bell & Notifications) */}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-light-outline-variant bg-light-surface/95 px-3 py-2 backdrop-blur sm:px-6 sm:py-2.5 lg:px-8">
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                aria-label="Open admin menu"
                onClick={() => setDrawerOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-display text-base font-bold leading-none">MessMate</span>
                <span className="hidden truncate text-[11px] font-semibold text-light-on-surface-variant min-[360px]:inline">
                  Admin Command
                </span>
              </div>
            </div>

            <div className="hidden lg:flex items-center gap-3">
              {pathname === "/admin/ai-helper" ? (
                <nav
                  aria-label="Breadcrumb"
                  className="flex items-center gap-2 text-[13px]"
                >
                  <Link href="/admin" className="text-[#526071] hover:text-[#243447] transition">
                    Admin Panel
                  </Link>
                  <span className="text-[#526071]">/</span>
                  <span className="font-semibold text-[#243447]">Meal Preparation Planner</span>
                </nav>
              ) : (
                <Link
                  href="/admin#approval-queue"
                  className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-subtle px-3 py-1 text-xs font-semibold text-light-on-surface hover:bg-light-surface-container-low"
                >
                  <span>Pending Approvals</span>
                  <span className="rounded-full bg-light-primary px-2 py-0.5 text-[11px] font-bold text-light-on-primary tabular-nums">
                    {pendingApprovalsCount}
                  </span>
                </Link>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <span className="hidden md:inline-flex">
                <ConnectionStatusPill
                  status={realtimeStatus}
                  labelSuffix={istTime ? istTime : undefined}
                  onSyncClick={() => {
                    void syncNow();
                    void pollNotifications();
                  }}
                />
              </span>
              <span className="hidden min-[380px]:inline-flex md:hidden">
                <ConnectionStatusPill
                  status={realtimeStatus}
                  compact
                  onSyncClick={() => {
                    void syncNow();
                    void pollNotifications();
                  }}
                />
              </span>

              {/* Notification Bell & Dropdown */}
              <div ref={bellRef} className="relative">
                <button
                  type="button"
                  aria-label="Notifications"
                  aria-expanded={bellOpen}
                  onClick={() => setBellOpen((prev) => !prev)}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded border border-light-outline-variant bg-light-surface text-light-on-surface shadow-sm hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span
                      data-testid="admin-unread-badge"
                      className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-light-primary px-1 font-label text-[10px] font-bold text-light-on-primary tabular-nums"
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="absolute right-0 top-11 z-40 w-80 max-w-[90vw] rounded-md border border-light-outline-variant bg-light-surface p-3 shadow-lg">
                    <div className="flex items-center justify-between border-b border-light-outline-variant pb-2 mb-2">
                      <span className="font-label text-sm font-semibold text-light-on-surface">
                        Notifications
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleMarkAllRead()}
                        className="font-label text-xs font-semibold text-light-primary hover:underline"
                      >
                        Mark all as read
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-light-on-surface-variant">
                        No recent notifications.
                      </p>
                    ) : (
                      <ul className="flex max-h-80 flex-col gap-1.5 overflow-y-auto">
                        {notifications.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => void handleNotificationClick(item)}
                              className={`w-full rounded border p-2 text-left transition hover:bg-light-surface-container-low ${
                                item.readAt
                                  ? "border-light-outline-variant bg-light-surface"
                                  : "border-light-primary/30 bg-light-primary-soft/60"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-label text-xs font-semibold text-light-on-surface">
                                  {item.title}
                                </span>
                                {!item.readAt && (
                                  <span className="h-2 w-2 rounded-full bg-light-primary shrink-0" />
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-light-on-surface-variant">
                                {item.body}
                              </p>
                              <p className="mt-1 text-[10px] text-light-on-surface-variant tabular-nums">
                                {formatIstDateTime(new Date(item.createdAt))}
                              </p>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 px-2.5 text-xs lg:hidden"
                onClick={handleLogout}
              >
                Sign out
              </Button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 py-5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:py-6 lg:pb-6">
            {children}
          </main>

          {/* Mobile Quick Admin Bottom Navigation Bar */}
          <nav
            aria-label="Mobile Admin Quick Navigation"
            className="fixed bottom-0 inset-x-0 z-30 border-t border-light-outline-variant bg-light-surface/95 backdrop-blur px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 lg:hidden shadow-[0_-4px_16px_rgba(24,24,27,0.06)]"
          >
            {ADMIN_NAV_ITEMS.filter((item) =>
              ["/admin", "/admin/scanner", "/admin/students", "/admin/reports"].includes(item.href)
            ).map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              const shortLabel =
                item.href === "/admin"
                  ? "Live"
                  : item.href === "/admin/scanner"
                    ? "Scan"
                    : item.href === "/admin/students"
                      ? "Students"
                      : "Reports";
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex min-h-[44px] flex-col items-center justify-center rounded-md px-1 text-[11px] font-label transition ${
                    active
                      ? "bg-light-primary-soft text-light-on-primary-soft font-semibold"
                      : "text-light-on-surface-variant hover:bg-light-surface-subtle"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-full">{shortLabel}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex min-h-[44px] flex-col items-center justify-center rounded-md px-1 text-[11px] font-label text-light-on-surface-variant hover:bg-light-surface-subtle transition"
            >
              <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">More</span>
            </button>
          </nav>
        </div>
      </div>

      {toastText && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 right-4 z-50 rounded-md border border-light-primary/30 bg-charcoal px-4 py-2.5 text-xs font-semibold text-white shadow-lg lg:bottom-5 lg:right-5"
        >
          {toastText}
        </div>
      )}
    </div>
  );
}
