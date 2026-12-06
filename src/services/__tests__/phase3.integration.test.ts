import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { generateReport } from "@/services/report.service";
import { seedDemoDataset } from "../../../prisma/demo-seed";
import { verifyDemoInvariants } from "../../../prisma/demo-verify";

async function resetTestDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "trusted_devices",
      "rate_limits",
      "otp_codes",
      "email_logs",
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

  it("seeds 50 demo students, passes all invariant checks, and computes accurate reports", async () => {
    const now = new Date("2026-12-04T07:00:00.000Z"); // 2026-12-04 12:30 IST
    const seeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });

    expect(seeded.studentsSeeded).toBe(50);
    expect(seeded.photosGenerated).toBe(50);

    const studentCount = await prisma.studentProfile.count();
    expect(studentCount).toBe(50);

    const verifyReport = await verifyDemoInvariants(prisma, now, {
      ...process.env,
      NODE_ENV: "test",
      DEMO_MODE: "true",
    });
    const failedChecks = verifyReport.checks.filter((c) => !c.passed);
    expect(failedChecks).toEqual([]);
    expect(verifyReport.ok).toBe(true);

    // Re-running demo:seed should be idempotent without creating duplicate records
    const reseeded = await seedDemoDataset(prisma, {
      now,
      env: { ...process.env, NODE_ENV: "test", DEMO_MODE: "true", DEMO_DATABASE: "true" },
    });
    expect(reseeded.alreadySeeded).toBe(true);
    expect(await prisma.studentProfile.count()).toBe(50);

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
