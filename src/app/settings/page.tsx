"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { StudentShell } from "@/components/layout/student-shell";
import { InstallAppCard } from "@/components/pwa/install-app-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface StudentSettingsHeader {
  id?: string;
  name?: string;
  messId?: string | null;
  roomNumber?: string;
  refundBalancePaise?: number;
}

export default function StudentSettingsPage() {
  const [profile, setProfile] = useState<StudentSettingsHeader | null>(null);

  useEffect(() => {
    fetch("/api/student/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: StudentSettingsHeader | null) => {
        if (json) setProfile(json);
      })
      .catch(() => undefined);
  }, []);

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
