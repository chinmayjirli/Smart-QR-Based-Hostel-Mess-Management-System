"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StudentShell } from "@/components/layout/student-shell";
import { InstallAppCard } from "@/components/pwa/install-app-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  clearAllAccountOfflineData,
  readMenuSnapshot,
  readStudentDashboardSnapshot,
  STUDENT_MENU_SNAPSHOT_KEY,
} from "@/lib/pwa/offline-cache";
import { formatIstDateTime } from "@/lib/time/ist";

interface StudentSettingsHeader {
  id?: string;
  name?: string;
  messId?: string | null;
  roomNumber?: string;
  refundBalancePaise?: number;
}

export default function StudentSettingsPage() {
  const [profile, setProfile] = useState<StudentSettingsHeader | null>(null);
  const [dashboardCachedAt, setDashboardCachedAt] = useState<number | null>(null);
  const [menuCachedAt, setMenuCachedAt] = useState<number | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const refreshSnapshotState = useCallback(() => {
    setDashboardCachedAt(readStudentDashboardSnapshot()?.cachedAt ?? null);
    setMenuCachedAt(readMenuSnapshot(STUDENT_MENU_SNAPSHOT_KEY)?.cachedAt ?? null);
  }, []);

  useEffect(() => {
    refreshSnapshotState();
    fetch("/api/student/profile")
      .then((res) => {
        if (res.status === 401 || res.status === 403) {
          clearAllAccountOfflineData();
          refreshSnapshotState();
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((json: StudentSettingsHeader | null) => {
        if (json) {
          setProfile(json);
          return;
        }
        const snap = readStudentDashboardSnapshot();
        if (snap) {
          setProfile({
            id: snap.userId,
            name: snap.name,
            messId: snap.messId,
            roomNumber: snap.roomNumber,
          });
        }
      })
      .catch(() => {
        const snap = readStudentDashboardSnapshot();
        if (snap) {
          setProfile({
            id: snap.userId,
            name: snap.name,
            messId: snap.messId,
            roomNumber: snap.roomNumber,
          });
        }
      });
  }, [refreshSnapshotState]);

  const handleClearOfflineData = () => {
    clearAllAccountOfflineData();
    refreshSnapshotState();
    setCacheNotice("Offline dashboard and menu snapshots cleared from this browser.");
  };

  return (
    <StudentShell
      userLabel={profile?.id}
      approved
      refundBalancePaise={profile?.refundBalancePaise}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-light-on-surface">
              Student Settings &amp; App Install
            </h1>
            <p className="font-body text-sm text-light-on-surface-variant">
              Install MessMate on your device or continue using the portal in any browser.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-md border border-light-outline-variant bg-light-surface px-3 py-1.5 font-label text-label-md text-light-on-surface shadow-sm hover:bg-light-surface-subtle transition"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              arrow_back
            </span>
            <span>Back to Dashboard</span>
          </Link>
        </div>

        <InstallAppCard portalLabel="Student Portal" />

        <Card>
          <CardHeader>
            <CardTitle>Offline Data (24-Hour Retention)</CardTitle>
            <CardDescription>
              Only your basic Mess ID card info and loaded menus are cached for 24 hours. QR passes,
              OTPs, and financial balances are never stored offline.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                <p className="font-label text-label-sm text-light-on-surface-variant">
                  Dashboard Snapshot
                </p>
                <p className="mt-0.5 font-mono text-mono-md text-light-on-surface">
                  {dashboardCachedAt
                    ? `Saved ${formatIstDateTime(new Date(dashboardCachedAt))}`
                    : "Not cached"}
                </p>
              </div>
              <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
                <p className="font-label text-label-sm text-light-on-surface-variant">
                  14-Day Menu Snapshot
                </p>
                <p className="mt-0.5 font-mono text-mono-md text-light-on-surface">
                  {menuCachedAt ? `Saved ${formatIstDateTime(new Date(menuCachedAt))}` : "Not cached"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-body text-xs text-light-on-surface-variant">
                {cacheNotice ?? "Automatically cleared on sign out or after 24 hours."}
              </p>
              <Button variant="outline" size="sm" onClick={handleClearOfflineData}>
                Clear Offline Data
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Portal Account</CardTitle>
            <CardDescription>Verified hostel mess details on file.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
              <p className="font-label text-label-sm text-light-on-surface-variant">Student</p>
              <p className="mt-0.5 font-label text-label-md text-light-on-surface">
                {profile?.name ?? "Loading..."}
              </p>
            </div>
            <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
              <p className="font-label text-label-sm text-light-on-surface-variant">MESS ID</p>
              <p className="mt-0.5 font-mono text-mono-md text-light-on-surface">
                {profile?.messId ?? "—"}
              </p>
            </div>
            <div className="rounded border border-light-outline-variant bg-light-surface-subtle p-3">
              <p className="font-label text-label-sm text-light-on-surface-variant">Hostel Room</p>
              <p className="mt-0.5 font-label text-label-md text-light-on-surface">
                {profile?.roomNumber ?? "—"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </StudentShell>
  );
}
