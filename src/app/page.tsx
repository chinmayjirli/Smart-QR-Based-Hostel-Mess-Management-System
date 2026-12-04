import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
          </div>
        </section>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Mess Rules &amp; Regulations</CardTitle>
            <CardDescription>
              All meal timings, cancellations, and plan validity follow IST (Asia/Kolkata).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-2.5 pl-5 text-sm text-muted-foreground">
              <li>
                <strong className="text-foreground">Single Verified Account:</strong> Each student
                may register once using their own valid college USN, personal email (OTP verified),
                and clear front-facing photo.
              </li>
              <li>
                <strong className="text-foreground">Offline Payment &amp; MESS ID:</strong> Dining
                access activates only after an admin verifies Cash/UPI payment offline and issues
                your unique <span className="font-medium text-foreground">MESS ID</span>.
              </li>
              <li>
                <strong className="text-foreground">Strict 4-Hour Cancellation Cut-Off:</strong>{" "}
                Meals must be cancelled strictly before the 4-hour IST cut-off to earn refund credit
                (capped at plan fee paid). Missed meals without cancellation receive no refund.
              </li>
              <li>
                <strong className="text-foreground">Live Rotating One-Time QR Only:</strong> Present
                your live 30-second rotating QR at serving time. Screenshots and shared passes are
                rejected automatically, and misuse can result in account suspension.
              </li>
              <li>
                <strong className="text-foreground">Guests &amp; Plan Grace Period:</strong> Up to 3
                guests per host per meal may be pre-booked at least 2 hours before serving; a 5-day
                grace period applies after plan end date before dining access closes.
              </li>
            </ul>
          </CardContent>
        </Card>

        <div className="flex justify-center pt-1">
          <Link
            href="/admin"
            className="inline-flex h-10 items-center justify-center rounded-md bg-secondary px-6 text-sm font-medium text-secondary-foreground shadow-sm hover:bg-secondary/80"
          >
            Admin
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
