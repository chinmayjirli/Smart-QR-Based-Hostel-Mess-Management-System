import Link from "next/link";
import {
  CalendarX,
  ChevronRight,
  Clock,
  Gavel,
  QrCode,
  ShieldAlert,
  Sparkles,
  Users,
  Utensils,
} from "lucide-react";
import { WelcomeHero } from "@/components/home/welcome-hero";
import { AppShell } from "@/components/layout/app-shell";
import { isDemoMode } from "@/lib/env";
import { formatIstDateTime, formatIstMinutes, nowIst } from "@/lib/time/ist";
import { getResolvedMenuForRange } from "@/services/menu.service";

export const dynamic = "force-dynamic";

function resolveCurrentMealBadge(minutesOfDay: number): { label: string; live: boolean } {
  if (minutesOfDay >= 450 && minutesOfDay <= 630) return { label: "Breakfast Live", live: true };
  if (minutesOfDay >= 750 && minutesOfDay <= 900) return { label: "Lunch Live", live: true };
  if (minutesOfDay >= 1200 && minutesOfDay <= 1290) return { label: "Dinner Live", live: true };
  return { label: "Veg Mess Open", live: false };
}

export default async function HomePage() {
  const ist = nowIst();
  const serverIstNow = formatIstDateTime(ist.utc);
  const mealPulse = resolveCurrentMealBadge(ist.minutesOfDay);
  const demoActive = isDemoMode();

  let todayDishes: Array<{ mealType: string; dishes: string[] }> = [];
  try {
    const resolved = await getResolvedMenuForRange(ist.istDate, 1);
    todayDishes = (resolved.days[0]?.meals ?? []).map((m) => ({
      mealType: m.mealType,
      dishes: m.dishes,
    }));
  } catch {
    todayDishes = [];
  }

  return (
    <AppShell
      navLinks={[
        { href: "/menu-offline", label: "Offline Menu" },
        { href: "/login", label: "Login" },
        { href: "/register", label: "Student Register" },
      ]}
      rightSlot={
        <span
          role="status"
          className="inline-flex items-center gap-1.5 rounded-full bg-light-success-container px-3 py-1 text-xs font-semibold text-light-on-success-container"
        >
          <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden="true">
            {mealPulse.live && (
              <span className="animate-live-ring absolute inline-flex h-full w-full rounded-full bg-light-success" />
            )}
            <span className="relative inline-flex h-2 w-2 rounded-full bg-light-success" />
          </span>
          <span>{mealPulse.label}</span>
        </span>
      }
    >
      <div className="flex flex-col gap-8">
        {/* Hidden accessible heading matching portal title */}
        <h2 className="sr-only">College Hostel Mess Portal</h2>

        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <WelcomeHero />

          {/* Right 5 Columns: Mess Rules & Regulations + Today's Veg Menu Snapshot */}
          <section className="flex flex-col gap-4 lg:col-span-5">
            <div className="mm-card-rise flex flex-col gap-4 rounded-xl border border-light-outline-variant bg-light-surface p-5 shadow-sm sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-light-outline-variant pb-3">
                <div className="flex items-center gap-2">
                  <Gavel className="h-4 w-4 text-light-primary" />
                  <h2 className="font-display text-base font-bold text-light-on-surface">
                    Mess Rules &amp; Regulations
                  </h2>
                </div>
                <span className="text-xs font-semibold text-light-on-surface-variant">
                  Hostel Guidelines
                </span>
              </div>

              <ul className="grid grid-cols-1 gap-2 text-xs text-light-on-surface-variant sm:text-sm">
                <li className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-3 py-2.5">
                  <QrCode className="mt-0.5 h-4 w-4 shrink-0 text-light-primary" />
                  <span>
                    Carry your live rotating 30s QR pass for every meal; screenshots and shared
                    passes are rejected automatically.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-3 py-2.5">
                  <CalendarX className="mt-0.5 h-4 w-4 shrink-0 text-light-primary" />
                  <span>
                    Cancel meals strictly before the 4-hour IST cut-off to earn fee-capped refund
                    credits.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-3 py-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-light-primary" />
                  <span>
                    IST Server Time:{" "}
                    <span className="font-mono font-semibold text-light-on-surface tabular-nums">
                      {serverIstNow}
                    </span>
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-3 py-2.5">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-light-primary" />
                  <span>
                    Up to 3 guests per host per meal (pre-book 2h ahead); 5-day grace applies after
                    plan expiry.
                  </span>
                </li>
              </ul>

              {todayDishes.length > 0 && (
                <div className="border-t border-light-outline-variant pt-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-light-on-surface">
                    <span className="inline-flex items-center gap-1.5">
                      <Utensils className="h-3.5 w-3.5 text-light-primary" />
                      Today&apos;s Pure Veg Menu
                    </span>
                    <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                      {formatIstMinutes(450)} – {formatIstMinutes(1290)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {todayDishes.map((meal) => (
                      <div
                        key={meal.mealType}
                        className="flex items-center justify-between gap-2 rounded-lg border border-light-outline-variant bg-light-surface-subtle px-2.5 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-light-on-surface">{meal.mealType}</span>
                        <span className="truncate text-light-on-surface-variant">
                          {meal.dishes.length > 0 ? meal.dishes.join(", ") : "Menu pending"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Demo Mode Quick Information Card (ONLY rendered when DEMO_MODE=true) */}
        {demoActive && (
          <section className="rounded-xl border border-light-primary/25 bg-light-primary-soft/60 p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-light-primary/15 pb-3">
              <div className="flex items-center gap-2 text-light-on-primary-soft">
                <Sparkles className="h-4 w-4" />
                <h2 className="font-display text-sm font-bold sm:text-base">
                  Demo Mode Active — Preloaded 15 Students &amp; 30 Days of Mess Data
                </h2>
              </div>
              <span className="rounded-full bg-light-primary px-2.5 py-0.5 text-[11px] font-semibold text-light-on-primary">
                QR Cutoff Bypassed · On-Screen Demo OTP
              </span>
            </div>

            <div className="mt-3 grid gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-light-outline-variant bg-light-surface p-3">
                <div className="font-semibold text-light-on-surface">Admin Command</div>
                <div className="mt-1 font-mono text-[11px] text-light-on-surface-variant">
                  admin@example.edu
                </div>
                <div className="font-mono text-[11px] text-light-on-surface-variant">
                  ChangeMeStrongPass123!
                </div>
              </div>
              <div className="rounded-lg border border-light-outline-variant bg-light-surface p-3">
                <div className="font-semibold text-light-on-surface">
                  Approved Student (MESS-0001)
                </div>
                <div className="mt-1 font-mono text-[11px] text-light-on-surface-variant">
                  1ms23cs001@demo.edu
                </div>
                <div className="font-mono text-[11px] text-light-on-surface-variant">
                  DemoStudent123!
                </div>
              </div>
              <div className="rounded-lg border border-light-outline-variant bg-light-surface p-3">
                <div className="font-semibold text-light-on-surface">Grace / Expiring Soon</div>
                <div className="mt-1 font-mono text-[11px] text-light-on-surface-variant">
                  1ms23cs009@demo.edu (Grace)
                </div>
                <div className="font-mono text-[11px] text-light-on-surface-variant">
                  1ms23cs010@demo.edu (Expiring)
                </div>
              </div>
              <div className="rounded-lg border border-light-outline-variant bg-light-surface p-3">
                <div className="font-semibold text-light-on-surface">
                  Pending &gt;24h / Suspended
                </div>
                <div className="mt-1 font-mono text-[11px] text-light-on-surface-variant">
                  1ms23cs012@demo.edu (Pending)
                </div>
                <div className="font-mono text-[11px] text-light-on-surface-variant">
                  1ms23cs015@demo.edu (Suspended)
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Footer with Discreet Admin Redirect Button */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-light-outline-variant pt-4">
          <span className="text-xs font-semibold text-light-on-surface-variant">
            MessMate · Single-Mess Vegetarian Hostel Portal
          </span>
          <Link
            href="/admin"
            className="group inline-flex h-9 items-center gap-1.5 rounded-lg border border-light-outline-variant bg-light-surface px-4 text-xs font-semibold text-light-on-surface shadow-sm transition hover:bg-light-surface-container-low"
          >
            <ShieldAlert className="h-3.5 w-3.5 text-light-primary" />
            <span>Admin</span>
            <ChevronRight className="h-3.5 w-3.5 text-light-on-surface-variant transition-transform group-hover:translate-x-0.5" />
          </Link>
        </footer>
      </div>
    </AppShell>
  );
}
