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
  test.setTimeout(210_000);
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

  // 1. Admin signs in first and keeps /admin open to observe live registration polling
  await adminPage.goto("/admin/login", { waitUntil: "load" });
  await adminPage
    .getByRole("button", { name: /Fill Demo Admin/i })
    .waitFor({ state: "visible", timeout: 20000 });
  await adminPage.getByLabel(/Admin Email/i).fill(adminEmail);
  await adminPage.getByLabel(/^Password/i).fill(adminPassword);
  await adminPage.getByRole("button", { name: /Send Login OTP/i }).click();

  await expect(adminPage.getByLabel(/6-Digit Admin OTP/i)).toBeVisible({ timeout: 15000 });
  await expect(
    adminPage.getByText(/Demo Mode \(Gmail SMTP not configured\): your login OTP is \d{6}/i)
  ).toBeVisible();
  const adminOtp = await readLatestOtpForEmail(captureFile!, adminEmail);
  await adminPage.getByLabel(/6-Digit Admin OTP/i).fill(adminOtp);
  await adminPage.getByRole("button", { name: /Sign in to Admin Portal/i }).click();

  await adminPage.waitForURL("**/admin");
  await expect(adminPage.getByTestId("demo-mode-banner")).toHaveCount(0);
  await expect(adminPage.getByText(/^Live · /)).toBeVisible({ timeout: 10000 });
  await expect(adminPage.getByText("E2E Test Student")).toHaveCount(0);

  // 2. Student Registration + Photo Upload + Email OTP in separate browser context
  const photoBuffer = await sharp({
    create: { width: 200, height: 200, channels: 3, background: { r: 29, g: 133, b: 95 } },
  })
    .png()
    .toBuffer();

  await studentPage.goto("/register", { waitUntil: "networkidle" });
  await expect(studentPage.getByText(/Cloudflare Turnstile test mode active/i)).toHaveCount(0);
  await expect(studentPage.getByLabel(/Re-enter Email Address/i)).toHaveCount(0);
  await expect(studentPage.getByLabel(/Meal Plan/i)).toHaveCount(0);

  await studentPage.getByLabel(/Full Name/i).fill("E2E Test Student");
  await studentPage.getByLabel(/College USN/i).fill("2BA25CS901");
  await studentPage.getByLabel(/Hostel Room Number/i).fill("A-99");
  await studentPage.getByLabel(/^Phone Number/i).fill("9876543210");
  await studentPage.getByLabel(/^Your Email Address$/i).fill(studentEmail);
  const pwInput = studentPage.getByLabel(/^Password/i);
  await pwInput.fill("StudentPass123!");
  await studentPage.getByRole("button", { name: "Show password" }).click();
  await expect(pwInput).toHaveAttribute("type", "text");
  await studentPage.getByRole("button", { name: "Hide password" }).click();
  await expect(pwInput).toHaveAttribute("type", "password");

  await studentPage.locator('input[type="file"]').setInputFiles({
    name: "student.png",
    mimeType: "image/png",
    buffer: photoBuffer,
  });
  await studentPage.locator('input[type="checkbox"]').check();
  await studentPage.getByRole("button", { name: /Register & Send Email OTP/i }).click();

  await expect(studentPage.getByLabel(/6-Digit Email OTP/i)).toBeVisible({ timeout: 15000 });
  await expect(studentPage.getByText(studentEmail).first()).toBeVisible();
  await expect(studentPage.getByRole("button", { name: /Change email/i })).toBeVisible();
  await expect(
    studentPage.getByText(/Demo Mode \(Gmail SMTP not configured\): your OTP is \d{6}/i)
  ).toBeVisible();

  // Check admin sees live notification toast, unread badge, and new pending student immediately
  await expect(adminPage.getByText(/New registration: E2E Test Student/i).first()).toBeVisible({
    timeout: 10000,
  });
  await expect(adminPage.getByTestId("admin-unread-badge")).toBeVisible({ timeout: 10000 });
  await expect(adminPage.getByText("E2E Test Student").first()).toBeVisible({ timeout: 10000 });

  const regOtp = await readLatestOtpForEmail(captureFile!, studentEmail);
  await studentPage.getByLabel(/6-Digit Email OTP/i).fill(regOtp);
  await studentPage.getByRole("button", { name: /Verify Email & Continue/i }).click();

  await studentPage.waitForURL("**/pending");
  await expect(studentPage.getByText(/Waiting for admin approval/i).first()).toBeVisible();

  // 3. Admin inspects bell dropdown, clears unread notifications, and approves live student
  await adminPage.bringToFront();

  await adminPage.getByRole("button", { name: "Notifications" }).click();
  await expect(adminPage.getByText(/New registration request/i).first()).toBeVisible();
  await adminPage.getByRole("button", { name: /Mark all as read/i }).click();
  await adminPage.getByRole("button", { name: "Notifications" }).click();

  await adminPage
    .getByRole("button", { name: /^Approve$/i })
    .first()
    .click();
  await adminPage.getByRole("button", { name: /Confirm Approval/i }).click();
  await expect(adminPage.getByText(/Assigned MESS ID: MESS-0036/i)).toBeVisible({ timeout: 15000 });

  // 4. Student's /pending page automatically transitions to /dashboard without manual reload
  await studentPage.bringToFront();
  await studentPage.waitForURL("**/dashboard", { timeout: 15000 });
  await expect(studentPage.getByText("MESS-0036", { exact: true }).first()).toBeVisible({
    timeout: 10000,
  });

  // Signed-in student visiting /login is redirected to /dashboard
  await studentPage.goto("/login");
  await expect(studentPage).toHaveURL(/\/dashboard$/);

  await studentPage.goto("/meals");
  await studentPage.getByRole("tab", { name: /^1 Week$/i }).click();
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const tmrwIst = new Date(istNow.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const tmrwBreakfastCard = studentPage.getByTestId(`meal-card-${tmrwIst}-BREAKFAST`);
  await expect(tmrwBreakfastCard).toBeVisible({ timeout: 15000 });
  await tmrwBreakfastCard.click();
  await studentPage.getByRole("button", { name: /Cancel selected meals/i }).click();
  const holdConfirm = studentPage.getByTestId("hold-confirm-button");
  await expect(holdConfirm).toBeVisible({ timeout: 10000 });
  await holdConfirm.dispatchEvent("pointerdown");
  await expect(studentPage.getByTestId("celebration-banner")).toBeVisible({ timeout: 15000 });
  await studentPage
    .getByRole("button", { name: new RegExp(`Undo Breakfast on ${tmrwIst}`, "i") })
    .click();
  await expect(studentPage.getByText(/Restored Breakfast/i)).toBeVisible({ timeout: 15000 });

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

  await studentPage.goto("/qr");
  await expect(studentPage.getByAltText(/Rotating one-time meal QR code/i)).toBeVisible({
    timeout: 15000,
  });

  // 4. Admin Scanner verifies rotating QR (first scan VALID/window, second scan ALREADY_SERVED)
  await adminPage.goto("/admin/scanner", { waitUntil: "networkidle" });
  // Mint/read fresh rotating token with >=22s left in the 30s step so cold Next.js compile of /api/admin/scan cannot cross boundary
  const remainderMs = 30_000 - (Date.now() % 30_000);
  if (remainderMs < 22_000) {
    await new Promise((r) => setTimeout(r, remainderMs + 250));
  }
  const freshQrRes = await studentPage.evaluate(async () => {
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
  await adminPage.getByPlaceholder(/Paste QR token/i).fill(freshQrRes.rotatingToken!);
  await adminPage.getByRole("button", { name: /Verify Token/i }).click();
  await expect(adminPage.getByText(/VALID|TOO_EARLY|OUTSIDE_WINDOW/).first()).toBeVisible({
    timeout: 25000,
  });

  if (
    await adminPage
      .getByText("VALID", { exact: true })
      .isVisible()
      .catch(() => false)
  ) {
    await adminPage.getByRole("button", { name: /Verify Token/i }).click();
    await expect(adminPage.getByText("ALREADY_SERVED", { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
  }

  // 5. Verify Student /menu 14-day rotation, Admin /admin/menu Week 1 & Week 2, pagination, and Reports
  await studentPage.goto("/menu");
  await expect(
    studentPage.getByRole("heading", { name: /Weekly & 14-Day Rotating Menu/i })
  ).toBeVisible({
    timeout: 15000,
  });
  await expect(studentPage.getByText(/Rotation Week \d+ \(Cycle Week [12]\)/)).toBeVisible();
  await expect(studentPage.getByText(/Jolada Rotti/i)).toHaveCount(0);

  await adminPage.goto("/admin/menu");
  await expect(adminPage.getByText(/14-Day Master Menu/i)).toBeVisible({ timeout: 15000 });
  await expect(adminPage.getByText(/Idli \+ Sambar \+ Coconut Chutney/i).first()).toBeVisible({
    timeout: 15000,
  });
  await adminPage
    .getByRole("button", { name: /Week 2 \(Days 8–14\)/i })
    .first()
    .click();
  await expect(adminPage.getByText(/Vegetable Poha \+ Banana/i).first()).toBeVisible({
    timeout: 15000,
  });

  await adminPage.goto("/admin/students");
  await expect(adminPage.getByText(/51 Shown/i)).toBeVisible({ timeout: 15000 });
  await expect(adminPage.getByText(/Page 1 of 4/i)).toBeVisible();
  await adminPage.getByRole("button", { name: "Next", exact: true }).click();
  await expect(adminPage.getByText(/Page 2 of 4/i)).toBeVisible();

  await adminPage.goto("/admin/reports");
  await expect(adminPage.getByRole("heading", { name: /Mess Analytics & Reports/i })).toBeVisible({
    timeout: 15000,
  });
  await expect(adminPage.getByText(/Data available:/i)).toBeVisible({ timeout: 15000 });
  await expect(adminPage.getByRole("link", { name: /Export CSV/i })).toBeVisible({
    timeout: 15000,
  });

  // 6. Student signs out -> lands on welcome page and can open /login normally
  await studentPage.goto("/dashboard");
  await studentPage
    .getByRole("button", { name: /Sign out/i })
    .first()
    .click();
  await studentPage.waitForURL((url) => url.pathname === "/");
  await expect(studentPage.getByRole("link", { name: /^Registration$/i })).toBeVisible();
  await studentPage.goto("/login");
  await expect(studentPage).toHaveURL(/\/login$/);

  expect(errors).toEqual([]);
  await studentCtx.close();
  await adminCtx.close();
});
