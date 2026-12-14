import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function readLatestOtpForEmail(captureFile: string | undefined, email: string): Promise<string> {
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

async function signInSeededStudent(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "load" });
  await page.getByLabel(/Email Address/i).fill(email);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole("button", { name: /^Continue$/i }).click();

  const otpInput = page.getByLabel(/6-Digit Email OTP/i);
  const cooldownBanner = page.getByText(/Please wait \d+ seconds? before requesting another OTP/i);
  await Promise.race([
    otpInput.waitFor({ state: "visible", timeout: 20000 }),
    cooldownBanner.waitFor({ state: "visible", timeout: 20000 }),
  ]);

  if (!(await otpInput.isVisible())) {
    const msg = (await cooldownBanner.textContent()) ?? "";
    const secMatch = /Please wait (\d+) second/i.exec(msg);
    const waitMs = (secMatch ? Number(secMatch[1]) + 1 : 10) * 1000;
    await new Promise((r) => setTimeout(r, waitMs));
    await page.getByRole("button", { name: /^Continue$/i }).click();
    await expect(otpInput).toBeVisible({ timeout: 20000 });
  }

  let otp = "";
  const demoHint = page.getByText(/your login OTP is \d{6}/i);
  if (await demoHint.isVisible().catch(() => false)) {
    const text = (await demoHint.textContent()) ?? "";
    const m = /\b(\d{6})\b/.exec(text);
    if (m?.[1]) otp = m[1];
  }
  if (!otp) {
    otp = await readLatestOtpForEmail(process.env.E2E_OTP_CAPTURE_FILE, email);
  }

  await otpInput.fill(otp);
  await page.getByRole("button", { name: /Verify OTP & Login/i }).click();
  await page.waitForURL("**/dashboard", { timeout: 30000 });
}

test.describe("Student Dashboard Motion Graphics & Interactions", () => {
  test("verifies animated dashboard sections, tabs, QR pass, calendar modal, notifications, navigation, and mobile drawer without console errors", async ({
    browser,
  }) => {
    test.setTimeout(120000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    try {
      await signInSeededStudent(page, "aarav.patil@example.com", "DemoStudent123!");

      // Hero & student details
      await expect(page.getByRole("heading", { name: /Welcome back, Aarav/i })).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByText("MESS-0001").first()).toBeVisible();
      await expect(page.getByText(/Today's Meal Service/i)).toBeVisible();
      await expect(page.getByText(/Today's Menu/i)).toBeVisible();

      // Switch Breakfast / Lunch / Dinner menu tabs smoothly
      await page.getByRole("button", { name: /^Breakfast$/i }).click();
      await expect(page.getByRole("listitem").first()).toBeVisible();
      await page.getByRole("button", { name: /^Dinner$/i }).click();
      await expect(page.getByRole("listitem").first()).toBeVisible();
      await page.getByRole("button", { name: /^Lunch$/i }).click();

      // Open Notification Bell Dropdown & close on Escape
      await page.locator("#student-notification-bell").click();
      await expect(page.getByText(/^Notifications/i).first()).toBeVisible();
      await page.keyboard.press("Escape");

      // Open 14-day menu via animated CTA
      await page.getByRole("link", { name: /View Full 14-Day Rotating Menu/i }).click();
      await page.waitForURL("**/menu", { timeout: 15000 });
      await expect(page.getByRole("heading", { name: /Weekly & 14-Day Rotating Menu/i })).toBeVisible();

      // Open QR Pass via navigation
      await page.getByRole("link", { name: /^QR Pass$/i }).first().click();
      await page.waitForURL("**/qr", { timeout: 15000 });
      await expect(page.getByRole("heading", { name: /Mess QR Pass/i })).toBeVisible();
      await expect(page.getByAltText(/Rotating one-time meal QR code/i)).toBeVisible({
        timeout: 15000,
      });
      await page.getByRole("button", { name: /Refresh Pass Code/i }).click();
      await expect(page.getByAltText(/Rotating one-time meal QR code/i)).toBeVisible({
        timeout: 15000,
      });

      // Open Cancel Meal & test animated calendar modal
      await page.getByRole("link", { name: /^Cancel Meal$/i }).first().click();
      await page.waitForURL("**/meals", { timeout: 15000 });
      await page.getByRole("button", { name: /Open calendar to cancel multiple days/i }).click();
      await expect(page.locator("#calendar-modal")).toBeVisible();
      await page.getByRole("button", { name: /Close calendar/i }).click();
      await expect(page.locator("#calendar-modal")).toBeHidden();

      // Mobile viewport + reduced motion emulation
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/dashboard", { waitUntil: "load" });
      await expect(page.getByRole("heading", { name: /Hi, Aarav/i })).toBeVisible({
        timeout: 15000,
      });
      await page.getByRole("button", { name: /Toggle quick navigation menu/i }).click();
      await expect(page.getByRole("link", { name: /^Complaints$/i }).first()).toBeVisible();

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
