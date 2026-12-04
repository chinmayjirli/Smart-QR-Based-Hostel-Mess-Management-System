"use client";

import React from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function GlobalErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AppShell navLinks={[{ href: "/", label: "Home" }]}>
      <div className="mx-auto max-w-md py-12">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Something Went Wrong</CardTitle>
            <CardDescription>
              An unexpected error occurred while loading this page. Your mess data is safe.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button onClick={() => reset()}>Try Again</Button>
            <Link
              href="/menu-offline"
              className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
            >
              View Offline Menu
            </Link>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
