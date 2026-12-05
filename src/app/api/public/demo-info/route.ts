import { NextResponse } from "next/server";
import { isDemoMode } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDemoMode()) {
    return NextResponse.json({ demoMode: false, accounts: [] });
  }

  return NextResponse.json({
    demoMode: true,
    datasetSummary:
      "15 dummy students · 30 days of menus, meals, QR passes, cancellations & refunds",
    accounts: [
      {
        role: "ADMIN",
        label: "Mess Administrator (Mandatory OTP)",
        email: (process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu").toLowerCase(),
        password: process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!",
        tag: "Admin Command",
      },
      {
        role: "STUDENT",
        label: "Aarav Nair · MESS-0001 (Approved)",
        email: "1ms23cs001@demo.edu",
        password: "DemoStudent123!",
        tag: "Active Plan",
      },
      {
        role: "STUDENT",
        label: "Pooja Hegde · MESS-0010 (Expiring Soon)",
        email: "1ms23cs010@demo.edu",
        password: "DemoStudent123!",
        tag: "3d Remaining",
      },
      {
        role: "STUDENT",
        label: "Pranav Patil · MESS-0009 (Grace Period)",
        email: "1ms23cs009@demo.edu",
        password: "DemoStudent123!",
        tag: "5-Day Grace",
      },
      {
        role: "STUDENT",
        label: "Niharika Bhat (Pending >24h)",
        email: "1ms23cs012@demo.edu",
        password: "DemoStudent123!",
        tag: "Pending Queue",
      },
    ],
  });
}
