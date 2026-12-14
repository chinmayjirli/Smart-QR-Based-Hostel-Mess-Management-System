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
      "50 fictional students (35 approved, 10 pending, 5 rejected) · 30 days of menus, meals, QR passes & refunds",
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
        label: "Aarav Patil · MESS-0001 (Approved)",
        email: "aarav.patil@example.com",
        password: "DemoStudent123!",
        tag: "Active Plan",
      },
      {
        role: "STUDENT",
        label: "Harish Reddy · MESS-0024 (Expiring Soon)",
        email: "harish.reddy@example.com",
        password: "DemoStudent123!",
        tag: "1d Remaining",
      },
      {
        role: "STUDENT",
        label: "Niharika Pai · MESS-0028 (Grace Period)",
        email: "niharika.pai@example.com",
        password: "DemoStudent123!",
        tag: "Grace Period",
      },
      {
        role: "STUDENT",
        label: "Diya Deshmukh (Pending >24h)",
        email: "diya.deshmukh@example.com",
        password: "DemoStudent123!",
        tag: "Pending Queue",
      },
    ],
  });
}
