import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];

async function extractOtpFromPageOrFile(page: Page, email: string): Promise<string> {
  const demoNotice = page.getByText(/your login OTP is \d{6}/i);
  if (await demoNotice.isVisible({ timeout: 3000 }).catch(() => false)) {
    const text = (await demoNotice.textContent()) ?? "";
    const match = /your login OTP is (\d{6})/i.exec(text);
    if (match?.[1]) return match[1];
  }
  const captureFile = process.env.E2E_OTP_CAPTURE_FILE;
  if (!captureFile) {
    throw new Error("E2E_OTP_CAPTURE_FILE is not set and demo OTP hint was unavailable.");
  }
  for (let attempt = 0; attempt < 25; attempt++) {
    const raw = await fs.readFile(captureFile, "utf8").catch(() => "");
    const lines = raw.trim().split("\n").filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      const parsed = JSON.parse(lines[i]!) as { toEmail: string; textContent: string };
      if (parsed.toEmail.toLowerCase() === email.toLowerCase()) {
        const match = /\b(\d{6})\b/.exec(parsed.textContent);
        if (match?.[1]) return match[1];
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for OTP for ${email}`);
}

async function assertNoHorizontalOverflowAcrossViewports(page: Page, route: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(route, { waitUntil: "load" });
  await page.waitForTimeout(400);

  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(60);
    const overflowPx = await page.evaluate(
      () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    );
    expect(overflowPx, `${route} @ ${vp.width}x${vp.height} horizontal overflow`).toBe(0);
  }
}

test("student & admin portals stay free of horizontal overflow across 320px–1920px viewports", async ({
  browser,
}) => {
  test.setTimeout(180_000);

  const studentCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  const adminPage = await adminCtx.newPage();

  try {
    await assertNoHorizontalOverflowAcrossViewports(studentPage, "/");
    await assertNoHorizontalOverflowAcrossViewports(studentPage, "/login");
    await assertNoHorizontalOverflowAcrossViewports(studentPage, "/register");

    await studentPage.goto("/login", { waitUntil: "load" });
    await studentPage.getByLabel(/Email Address/i).fill("aarav.patil@example.com");
    await studentPage.getByLabel(/^Password/i).fill("DemoStudent123!");
    await studentPage.getByRole("button", { name: /^Continue$/i }).click();
    await studentPage.getByLabel(/6-Digit Email OTP/i).waitFor({ state: "visible", timeout: 20_000 });
    const sOtp = await extractOtpFromPageOrFile(studentPage, "aarav.patil@example.com");
    await studentPage.getByLabel(/6-Digit Email OTP/i).fill(sOtp);
    await studentPage.getByRole("button", { name: /Verify OTP & Login/i }).click();
    await studentPage.waitForURL("**/dashboard", { timeout: 25_000 });

    for (const route of ["/dashboard", "/meals", "/menu", "/qr", "/settings"]) {
      await assertNoHorizontalOverflowAcrossViewports(studentPage, route);
    }

    await adminPage.goto("/admin/login", { waitUntil: "load" });
    await adminPage.getByLabel(/Admin Email/i).fill("warden.desk@staff.example.com");
    await adminPage.getByLabel(/^Password/i).fill("DemoAdmin123!");
    await adminPage.getByRole("button", { name: /Send Login OTP/i }).click();
    await adminPage.getByLabel(/6-Digit Admin OTP/i).waitFor({ state: "visible", timeout: 20_000 });
    const aOtp = await extractOtpFromPageOrFile(adminPage, "warden.desk@staff.example.com");
    await adminPage.getByLabel(/6-Digit Admin OTP/i).fill(aOtp);
    await adminPage.getByRole("button", { name: /Sign in to Admin Portal/i }).click();
    await adminPage.waitForURL("**/admin", { timeout: 25_000 });

    for (const route of [
      "/admin",
      "/admin/ai-helper",
      "/admin/counts",
      "/admin/reports",
      "/admin/students",
      "/admin/audit-log",
    ]) {
      await assertNoHorizontalOverflowAcrossViewports(adminPage, route);
    }

    // Focused Desktop / Tablet / Mobile check for redesigned Meal Preparation Planner page
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await adminPage.setViewportSize(vp);
      await adminPage.goto("/admin/ai-helper", { waitUntil: "load" });
      await expect(
        adminPage.getByRole("heading", { name: "Meal Preparation Planner" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        adminPage.getByRole("heading", { name: /^Meal Selection$/i })
      ).toBeVisible();
      await expect(
        adminPage.getByRole("heading", { name: /^Live Student Meal Count$/i })
      ).toBeVisible();
      const overflowPx = await adminPage.evaluate(
        () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      );
      expect(overflowPx, `/admin/ai-helper @ ${vp.width}x${vp.height}`).toBe(0);
    }

    await expect(adminPage.getByTestId("preparation-quantity-report")).toHaveCount(0);
    await adminPage.getByTestId("btn-recommend-ingredients").click();
    await expect(adminPage.getByTestId("preparation-quantity-report")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      adminPage.getByTestId("preparation-ingredients-table")
    ).toBeVisible({ timeout: 15_000 });
    const postReportOverflowPx = await adminPage.evaluate(
      () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    );
    expect(postReportOverflowPx, "/admin/ai-helper post-report @ 390x844").toBe(0);
  } finally {
    await studentCtx.close();
    await adminCtx.close();
  }
});
