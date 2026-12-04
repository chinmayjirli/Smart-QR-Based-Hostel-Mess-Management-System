import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <AppShell navLinks={[{ href: "/", label: "Home" }]}>
      <div className="mx-auto max-w-md py-12">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">404 — Page Not Found</CardTitle>
            <CardDescription>
              The mess portal page you requested does not exist or has moved.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link
              href="/"
              className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              Go Home
            </Link>
            <Link
              href="/menu-offline"
              className="inline-flex h-10 items-center rounded-md border px-4 text-sm font-medium"
            >
              Offline Menu
            </Link>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
