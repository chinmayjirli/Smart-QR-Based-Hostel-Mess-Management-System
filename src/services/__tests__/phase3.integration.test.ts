import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { generateReport } from "@/services/report.service";
import { seedDemoDataset } from "../../../prisma/demo-seed";

async function resetTestDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "complaints",
      "ratings",
      "notifications",
      "refunds",
      "guests",
      "qr_passes",
      "meal_snapshots",
      "cancellations",
      "menu_history",
      "menu_cycles",
      "menu_templates",
      "menu_items",
      "terms",
      "meal_settings",
      "subscriptions",
      "plans",
      "student_profiles",
      "users"
    RESTART IDENTITY CASCADE;
  `);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "mess_id_seq" RESTART WITH 1;`);
}

describe("Phase 3 Demo Seed & 30-day Report Real-PG Integration", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("seeds 15 dummy students, 10 photos, and 30 days of mess data and computes accurate reports", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
    const seeded = await seedDemoDataset(prisma, now);

    expect(seeded.studentsSeeded).toBe(15);
    expect(seeded.photosGenerated).toBe(10);

    const studentCount = await prisma.studentProfile.count();
    expect(studentCount).toBe(15);

    const report12m = await generateReport({
      range: "12m",
      view: "meal",
      todayIst: "2026-12-04",
    });

    expect(report12m.dataAvailableDays).toBeGreaterThanOrEqual(30);
    expect(report12m.rows).toHaveLength(3);
    expect(report12m.totals.served).toBeGreaterThan(0);
    expect(report12m.totals.cancelled).toBeGreaterThan(0);
    expect(report12m.totals.guests).toBeGreaterThan(0);
    expect(report12m.insights.some((l) => l.includes("attendance"))).toBe(true);
  });
});
