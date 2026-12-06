import fs from "node:fs/promises";
import sharp from "sharp";
import { expect, test } from "@playwright/test";

async function readLatestOtpForEmail(captureFile: string, email: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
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

test("full E2E mess journey: register -> approve -> cancel -> QR -> scan -> served -> report", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const captureFile = process.env.E2E_OTP_CAPTURE_FILE;
  test.skip(!captureFile, "Requires E2E_OTP_CAPTURE_FILE from npm run test:e2e:full");

  const studentEmail = "e2e.student@example.edu";
  const adminEmail = process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu";
  const adminPassword = process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!";

  const studentCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

  const studentPage = await studentCtx.newPage();
  const adminPage = await adminCtx.newPage();

  const errors: string[] = [];
  for (const p of [studentPage, adminPage]) {
    p.on("pageerror", (e) => errors.push(e.message));
  }

  // 1. Student Registration + Photo Upload + Email OTP
  const photoBuffer = await sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 29, g: 133, b: 95 } },
  })
    .png()
    .toBuffer();

  await studentPage.goto("/register", { waitUntil: "networkidle" });
  await expect(studentPage.getByText(/Cloudflare Turnstile test mode active/i)).toBeVisible();
  await studentPage.getByLabel(/Full Name/i).fill("E2E Test Student");
  await studentPage.getByLabel(/College USN/i).fill("1MS23E2E01");
  await studentPage.getByLabel(/Hostel Room Number/i).fill("A-99");
  await studentPage.getByLabel(/^Phone Number/i).fill("9876543210");
  await studentPage.getByLabel(/^Your Email Address$/i).fill(studentEmail);
  await studentPage.getByLabel(/Re-enter Email Address/i).fill(studentEmail);
  await studentPage.getByLabel(/^Password/i).fill("StudentPass123!");
  await studentPage.locator('input[type="file"]').setInputFiles({
    name: "student.png",
    mimeType: "image/png",
    buffer: photoBuffer,
  });
  await studentPage.locator('input[type="checkbox"]').check();
  await studentPage.getByRole("button", { name: /Register & Send Email OTP/i }).click();

  await expect(studentPage.getByLabel(/6-Digit Email OTP/i)).toBeVisible({ timeout: 15000 });
  await expect(
    studentPage.getByText(/Demo Mode \(Brevo API key not configured\): your OTP is \d{6}/i)
  ).toBeVisible();
  const regOtp = await readLatestOtpForEmail(captureFile!, studentEmail);
  await studentPage.getByLabel(/6-Digit Email OTP/i).fill(regOtp);
  await studentPage.getByRole("button", { name: /Verify Email & Continue/i }).click();

  await studentPage.waitForURL("**/dashboard");
  await expect(studentPage.getByText(/Application Status: Pending Approval/i)).toBeVisible();

  // 2. Admin Login (Password + Mandatory OTP) -> Approve Student
  await adminPage.goto("/admin/login", { waitUntil: "networkidle" });
  await adminPage.getByLabel(/Admin Email/i).fill(adminEmail);
  await adminPage.getByLabel(/Password/i).fill(adminPassword);
  await adminPage.getByRole("button", { name: /Send Login OTP/i }).click();

  await expect(adminPage.getByLabel(/6-Digit Admin OTP/i)).toBeVisible({ timeout: 15000 });
  await expect(
    adminPage.getByText(/Demo Mode \(Brevo API key not configured\): your login OTP is \d{6}/i)
  ).toBeVisible();
  const adminOtp = await readLatestOtpForEmail(captureFile!, adminEmail);
  await adminPage.getByLabel(/6-Digit Admin OTP/i).fill(adminOtp);
  await adminPage.getByRole("button", { name: /Sign in to Admin Portal/i }).click();

  await adminPage.waitForURL("**/admin");
  await expect(adminPage.getByText("E2E Test Student")).toBeVisible();
  await adminPage
    .getByRole("button", { name: /^Approve$/i })
    .first()
    .click();
  await adminPage.getByRole("button", { name: /Confirm Approval/i }).click();
  await expect(adminPage.getByText(/Assigned MESS ID: MESS-0001/i)).toBeVisible({ timeout: 15000 });

  // 3. Student sees APPROVED + MESS-0001, cancels & un-cancels meal, opens rotating QR
  await studentPage.reload({ waitUntil: "networkidle" });
  await expect(studentPage.getByText("MESS-0001", { exact: true }).first()).toBeVisible();

  await studentPage.goto("/meals", { waitUntil: "networkidle" });
  const tomorrowBreakfastBtn = studentPage
    .getByRole("button", { name: /Cancel BREAKFAST/i })
    .nth(1);
  await tomorrowBreakfastBtn.click();
  await expect(studentPage.getByText(/Cancelled BREAKFAST/i)).toBeVisible();
  await studentPage
    .getByRole("button", { name: /^Un-cancel$/i })
    .first()
    .click();
  await expect(studentPage.getByText(/Restored BREAKFAST/i)).toBeVisible();

  // In DEMO_MODE=true, QR appears live without waiting for cut-off for the active/upcoming meal
  const qrIssueRes = await studentPage.evaluate(async () => {
    const now = new Date();
    const ist = new Date(now.getTime() + 330 * 60 * 1000);
    const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    let targetDate = ist.toISOString().slice(0, 10);
    let mealType: "BREAKFAST" | "LUNCH" | "DINNER" = "DINNER";
    if (mins <= 630) {
      mealType = "BREAKFAST";
    } else if (mins <= 900) {
      mealType = "LUNCH";
    } else if (mins <= 1290) {
      mealType = "DINNER";
    } else {
      const tomorrow = new Date(ist.getTime() + 24 * 60 * 60 * 1000);
      targetDate = tomorrow.toISOString().slice(0, 10);
      mealType = "BREAKFAST";
    }
    const res = await fetch("/api/student/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mealDate: targetDate, mealType }),
    });
    return res.json() as Promise<{ rotatingToken?: string }>;
  });
  expect(qrIssueRes.rotatingToken).toMatch(/^v1\./);

  await studentPage.goto("/qr", { waitUntil: "networkidle" });
  await expect(studentPage.getByAltText(/Rotating one-time meal QR code/i)).toBeVisible({
    timeout: 15000,
  });

  // 4. Admin Scanner verifies rotating QR (first scan VALID/window, second scan ALREADY_SERVED)
  await adminPage.goto("/admin/scanner", { waitUntil: "networkidle" });
  await adminPage.getByPlaceholder(/Paste QR token/i).fill(qrIssueRes.rotatingToken!);
  await adminPage.getByRole("button", { name: /Verify Token/i }).click();
  await expect(adminPage.getByText(/VALID|TOO_EARLY|OUTSIDE_WINDOW/).first()).toBeVisible();

  if (
    await adminPage
      .getByText("VALID", { exact: true })
      .isVisible()
      .catch(() => false)
  ) {
    await adminPage.getByRole("button", { name: /Verify Token/i }).click();
    await expect(adminPage.getByText("ALREADY_SERVED", { exact: true })).toBeVisible();
  }

  // 5. Admin Reports loads cleanly with 6m/12m options and export links
  await adminPage.goto("/admin/reports", { waitUntil: "networkidle" });
  await expect(adminPage.getByRole("heading", { name: /Mess Analytics & Reports/i })).toBeVisible({
    timeout: 15000,
  });
  await expect(adminPage.getByText(/Data available:/i)).toBeVisible({ timeout: 15000 });
  await expect(adminPage.getByRole("link", { name: /Export CSV/i })).toBeVisible({
    timeout: 15000,
  });

  expect(errors).toEqual([]);
  await studentCtx.close();
  await adminCtx.close();
});
