import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatIstDateTime } from "@/lib/time/ist";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const serverIstNow = formatIstDateTime(new Date());

  return (
    <AppShell
      navLinks={[
        { href: "/menu-offline", label: "Offline Menu" },
        { href: "/login", label: "Login" },
        { href: "/register", label: "Student Register" },
        { href: "/admin/login", label: "Admin" },
      ]}
    >
      <div className="space-y-8">
        <section className="rounded-2xl border bg-card p-6 shadow-sm sm:p-10">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="success">Veg Mess</Badge>
            <Badge variant="outline">IST Server Time: {serverIstNow}</Badge>
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
            College Hostel Mess Portal
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-muted-foreground sm:text-base">
            Register with your college USN and email OTP, track admin approval, manage meal
            cancellations before cut-off, and use your rotating one-time QR pass at the dining
            counter.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/register"
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow hover:bg-primary/90"
            >
              New Student Registration
            </Link>
            <Link
              href="/login"
              className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-5 text-sm font-medium shadow-sm hover:bg-accent"
            >
              Student Login
            </Link>
            <Link
              href="/admin/login"
              className="inline-flex h-10 items-center justify-center rounded-md bg-secondary px-5 text-sm font-medium text-secondary-foreground hover:bg-secondary/80"
            >
              Admin Portal
            </Link>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Register &amp; Verify</CardTitle>
              <CardDescription>Email OTP + Photo Upload</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Submit your USN, room number, personal email, and photo. Verified via 6-digit email
              OTP.
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Offline Payment &amp; Approval</CardTitle>
              <CardDescription>MESS ID Issued on Approval</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Admin verifies Cash/UPI payment offline, assigns your plan, and activates your unique
              MESS ID.
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">3. Cancel &amp; Rotating QR</CardTitle>
              <CardDescription>IST Cut-off Enforced</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Cancel meals strictly before the 4-hour IST cut-off or scan your rotating 30s QR pass
              at serving time.
            </CardContent>
          </Card>
        </section>
      </div>
    </AppShell>
  );
}
