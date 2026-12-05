"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";

export function StudentShell({
  userLabel,
  approved = false,
  children,
}: {
  userLabel?: string;
  approved?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  const navLinks = approved
    ? [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/meals", label: "Menu & Cancel" },
        { href: "/qr", label: "QR Pass" },
        { href: "/guests", label: "Guests" },
        { href: "/notifications", label: "Alerts" },
        { href: "/complaints", label: "Complaints" },
      ]
    : [{ href: "/dashboard", label: "Status" }];

  return (
    <AppShell
      title="MessMate"
      subtitle="Student Portal"
      userLabel={userLabel}
      navLinks={navLinks}
      onLogout={handleLogout}
    >
      {children}
    </AppShell>
  );
}
