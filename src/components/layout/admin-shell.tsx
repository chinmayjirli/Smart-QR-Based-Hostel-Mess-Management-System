"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";

export function AdminShell({
  adminName,
  children,
}: {
  adminName?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/admin/login");
  };

  return (
    <AppShell
      title="Mess Admin Portal"
      userLabel={adminName}
      navLinks={[
        { href: "/admin", label: "Approvals" },
        { href: "/admin/scanner", label: "Scan QR" },
        { href: "/admin/counts", label: "Counts" },
        { href: "/admin/reports", label: "Reports" },
        { href: "/admin/ai-helper", label: "AI Helper" },
        { href: "/admin/menu", label: "Menu" },
        { href: "/admin/students", label: "Students" },
        { href: "/admin/refunds", label: "Refunds" },
        { href: "/admin/complaints", label: "Complaints" },
        { href: "/admin/settings", label: "Settings" },
        { href: "/admin/admins", label: "Admins" },
        { href: "/admin/audit-log", label: "Audit" },
      ]}
      onLogout={handleLogout}
    >
      {children}
    </AppShell>
  );
}
