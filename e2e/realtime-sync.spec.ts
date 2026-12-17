import fs from "node:fs/promises";
import sharp from "sharp";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

async function readLatestOtpForEmail(captureFile: string, email: string): Promise<string> {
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

async function createSampleAvatarBuffer(): Promise<Buffer> {
  return sharp({
    create: { width: 180, height: 180, channels: 3, background: { r: 185, g: 28, b: 28 } },
  })
    .png()
    .toBuffer();
}

async function signInAdmin(
  page: Page,
  captureFile: string,
  adminEmail: string,
  adminPassword: string
) {
  await page.goto("/admin/login", { waitUntil: "load" });
  await page.getByLabel(/Admin Email/i).fill(adminEmail);
  await page.getByLabel(/^Password/i).fill(adminPassword);
  await page.getByRole("button", { name: /Send Login OTP/i }).click();

  const cooldownBanner = page.getByText(/Please wait \d+ seconds? before requesting another OTP/i);
  const otpInput = page.getByLabel(/6-Digit Admin OTP/i);
  await Promise.race([
    otpInput.waitFor({ state: "visible", timeout: 20000 }),
    cooldownBanner.waitFor({ state: "visible", timeout: 20000 }),
  ]);

  if (!(await otpInput.isVisible())) {
    const msg = (await cooldownBanner.textContent()) ?? "";
    const secMatch = /Please wait (\d+) second/i.exec(msg);
    const waitMs = (secMatch ? Number(secMatch[1]) + 1 : 10) * 1000;
    await new Promise((r) => setTimeout(r, waitMs));
    await page.getByRole("button", { name: /Send Login OTP/i }).click();
    await expect(otpInput).toBeVisible({ timeout: 20000 });
  }

  let otp = "";
  const devHint = page.getByText(/your login OTP is \d{6}/i);
  if (await devHint.isVisible().catch(() => false)) {
    const hintText = (await devHint.textContent()) ?? "";
    const m = /\b(\d{6})\b/.exec(hintText);
    if (m?.[1]) otp = m[1];
  }
  if (!otp) {
    otp = await readLatestOtpForEmail(captureFile, adminEmail);
  }
  await otpInput.fill(otp);
  await page.getByRole("button", { name: /Sign in to Admin Portal/i }).click();
  await page.waitForURL("**/admin", { timeout: 30000 });
  await expect(page.getByTestId("connection-status-pill").first()).toHaveAttribute(
    "data-status",
    "live",
    { timeout: 15000 }
  );
}

async function registerStudentUpToPending(
  page: Page,
  captureFile: string,
  student: { name: string; usn: string; room: string; phone: string; email: string; password: string }
) {
  const avatar = await createSampleAvatarBuffer();
  await page.goto("/register", { waitUntil: "networkidle" });
  await page.getByLabel(/Full Name/i).fill(student.name);
  await page.getByLabel(/College USN/i).fill(student.usn);
  await page.getByLabel(/Hostel Room Number/i).fill(student.room);
  await page.getByLabel(/^Phone Number/i).fill(student.phone);
  await page.getByLabel(/^Your Email Address$/i).fill(student.email);
  await page.getByLabel(/^Password/i).fill(student.password);
  await page.locator('input[type="file"]').setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: avatar,
  });
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: /Register & Send Email OTP/i }).click();

  await expect(page.getByLabel(/6-Digit Email OTP/i)).toBeVisible({ timeout: 15000 });
  const regOtp = await readLatestOtpForEmail(captureFile, student.email);
  await page.getByLabel(/6-Digit Email OTP/i).fill(regOtp);
  await page.getByRole("button", { name: /Verify Email & Continue/i }).click();
  await page.waitForURL("**/pending", { timeout: 30000 });
}

function getTodayAndTomorrowIst(): {
  todayIst: string;
  tomorrowIst: string;
  qrTargetDate: string;
  qrTargetMeal: "BREAKFAST" | "LUNCH" | "DINNER";
} {
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const todayIst = istNow.toISOString().slice(0, 10);
  const tomorrowIst = new Date(istNow.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const mins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  if (mins <= 630) {
    return { todayIst, tomorrowIst, qrTargetDate: todayIst, qrTargetMeal: "BREAKFAST" };
  }
  if (mins <= 900) {
    return { todayIst, tomorrowIst, qrTargetDate: todayIst, qrTargetMeal: "LUNCH" };
  }
  if (mins <= 1290) {
    return { todayIst, tomorrowIst, qrTargetDate: todayIst, qrTargetMeal: "DINNER" };
  }
  return { todayIst, tomorrowIst, qrTargetDate: tomorrowIst, qrTargetMeal: "BREAKFAST" };
}

test.describe.serial("MessMate Real-Time Student & Admin Synchronization (TESTS 1-10)", () => {
  const adminEmail = process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu";
  const adminPassword = process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!";

  const studentA = {
    name: "Realtime Alpha",
    usn: "2BA25IS911",
    room: "B-201",
    phone: "9876501111",
    email: "rt.alpha@example.edu",
    password: "StudentPass123!",
  };
  const studentB = {
    name: "Realtime Beta",
    usn: "2BA25IS912",
    room: "B-202",
    phone: "9876502222",
    email: "rt.beta@example.edu",
    password: "StudentPass123!",
  };
  const studentC = {
    name: "Realtime Concurrency",
    usn: "2BA25IS913",
    room: "B-203",
    phone: "9876503333",
    email: "rt.gamma@example.edu",
    password: "StudentPass123!",
  };

  let adminCtx: BrowserContext;
  let studentACtx: BrowserContext;
  let adminPage: Page;
  let studentAPage: Page;
  let savedAdminStorageState: Awaited<ReturnType<BrowserContext["storageState"]>> | undefined;

  async function initContexts(browser: Browser) {
    const captureFile = process.env.E2E_OTP_CAPTURE_FILE!;
    if (savedAdminStorageState) {
      adminCtx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        storageState: savedAdminStorageState,
      });
      adminPage = await adminCtx.newPage();
      await adminPage.goto("/admin", { waitUntil: "load" });
      await expect(adminPage.getByTestId("connection-status-pill").first()).toHaveAttribute(
        "data-status",
        "live",
        { timeout: 15000 }
      );
    } else {
      adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      adminPage = await adminCtx.newPage();
      await signInAdmin(adminPage, captureFile, adminEmail, adminPassword);
      savedAdminStorageState = await adminCtx.storageState();
    }
    studentACtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    studentAPage = await studentACtx.newPage();
  }

  test("TESTS 1-6: live reg/approve, meal cancel->counts/refund, menu push, QR serve, complaint lifecycle, suspend", async ({
    browser,
  }) => {
    test.setTimeout(270_000);
    const captureFile = process.env.E2E_OTP_CAPTURE_FILE;
    test.skip(!captureFile, "Requires E2E_OTP_CAPTURE_FILE from npm run test:e2e:full");

    await initContexts(browser);
    try {
      // TEST 1: Student registers (mobile viewport) -> Admin receives live queue update -> Approves -> Student auto-enters dashboard
      await registerStudentUpToPending(studentAPage, captureFile!, studentA);
      await expect(studentAPage.getByTestId("connection-status-pill").first()).toHaveAttribute(
        "data-status",
        "live",
        { timeout: 10000 }
      );

      await adminPage.bringToFront();
      await expect(adminPage.getByText("Realtime Alpha").first()).toBeVisible({ timeout: 10000 });
      const alphaCard = adminPage.locator('[id^="pending-student-"]', {
        hasText: "Realtime Alpha",
      });
      await alphaCard.getByRole("button", { name: /^Approve$/i }).click();
      await alphaCard.getByRole("button", { name: /Confirm Approval/i }).click();
      await expect(adminPage.getByText(/Assigned MESS ID:/i)).toBeVisible({ timeout: 15000 });

      await studentAPage.bringToFront();
      await studentAPage.waitForURL("**/dashboard", { timeout: 30000 });
      await expect(studentAPage.getByTestId("connection-status-pill").first()).toHaveAttribute(
        "data-status",
        "live",
        { timeout: 10000 }
      );

      // TEST 2: Student cancels tomorrow LUNCH -> Admin /admin/counts sees updated count without reload & Student refund badge updates
      const { tomorrowIst, qrTargetDate, qrTargetMeal } = getTodayAndTomorrowIst();
      await adminPage.goto("/admin/counts", { waitUntil: "networkidle" });
      await adminPage.locator('input[type="date"]').fill(tomorrowIst);
      await adminPage.locator("select").selectOption("LUNCH");
      const countSummaryLocator = adminPage.getByText(/Eligible:\s*\d+.*Cancelled:\s*\d+/);
      await expect(countSummaryLocator).toBeVisible({ timeout: 10000 });
      const beforeCancelledText = await countSummaryLocator.textContent();

      await studentAPage.goto("/meals", { waitUntil: "networkidle" });
      const refundBefore = await studentAPage.locator("#header-refund-badge").textContent();
      await studentAPage.getByRole("tab", { name: /^1 Week$/i }).click();
      await studentAPage.getByTestId(`meal-card-${tomorrowIst}-LUNCH`).click();
      await studentAPage.getByRole("button", { name: /Cancel selected meals/i }).click();
      const holdBtn = studentAPage.getByTestId("hold-confirm-button");
      await expect(holdBtn).toBeVisible({ timeout: 10000 });
      await holdBtn.dispatchEvent("pointerdown");
      await expect(studentAPage.getByTestId("celebration-banner")).toBeVisible({ timeout: 10000 });

      await expect(studentAPage.locator("#header-refund-badge")).not.toHaveText(refundBefore ?? "", {
        timeout: 10000,
      });
      await adminPage.bringToFront();
      await expect
        .poll(async () => await countSummaryLocator.textContent(), { timeout: 10000 })
        .not.toBe(beforeCancelledText);

      // TEST 3: Admin changes tomorrow's Lunch menu -> Student /menu updates automatically without reload
      await studentAPage.goto("/menu", { waitUntil: "networkidle" });
      await studentAPage
        .locator('[aria-label="Select day of week"] [role="tab"]')
        .nth(1)
        .click();

      await adminPage.goto("/admin/menu", { waitUntil: "networkidle" });
      await adminPage.locator('input[type="date"]').first().fill(tomorrowIst);
      await adminPage.locator("select").first().selectOption("LUNCH");
      await adminPage
        .locator("form")
        .first()
        .locator('input[type="text"], input:not([type="date"])')
        .first()
        .fill("Realtime Special Pulao, Veg Raita");
      await adminPage.getByRole("button", { name: /Publish Daily Menu/i }).click();
      await expect(adminPage.getByText(/Daily menu updated/i)).toBeVisible({ timeout: 10000 });

      await studentAPage.bringToFront();
      await expect(studentAPage.getByText("Realtime Special Pulao", { exact: true })).toBeVisible({
        timeout: 15000,
      });

      // TEST 4: Admin scans QR meal as served -> Student /qr sees SERVED status + Admin recent scans updates
      await studentAPage.goto("/qr", { waitUntil: "networkidle" });
      await expect(studentAPage.getByAltText(/Rotating one-time meal QR code/i)).toBeVisible({
        timeout: 15000,
      });

      const stepRemA = 30_000 - (Date.now() % 30_000);
      if (stepRemA < 15_000) {
        await new Promise((r) => setTimeout(r, stepRemA + 250));
      }

      const qrPayload = await studentAPage.evaluate(
        async ({ mealDate, mealType }) => {
          const res = await fetch("/api/student/qr", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mealDate, mealType }),
          });
          return (await res.json()) as { rotatingToken: string };
        },
        { mealDate: qrTargetDate, mealType: qrTargetMeal }
      );

      await adminPage.goto("/admin/scanner", { waitUntil: "networkidle" });
      await adminPage.locator("#demo-time-select").selectOption(qrTargetMeal);
      await adminPage.getByPlaceholder(/Paste QR token/i).fill(qrPayload.rotatingToken);
      await adminPage.getByRole("button", { name: /Verify Token/i }).click();
      await expect(adminPage.getByText("VALID", { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });

      await studentAPage.bringToFront();
      await expect(studentAPage.getByText(/Meal served/i)).toBeVisible({ timeout: 10000 });

      // TEST 5: Student submits complaint -> Admin receives notification & resolves -> Student sees resolved + response
      await adminPage.goto("/admin/complaints", { waitUntil: "networkidle" });
      await studentAPage.goto("/complaints", { waitUntil: "networkidle" });
      await studentAPage.getByLabel(/Subject/i).fill("Realtime Cold Tea");
      await studentAPage.getByLabel(/Message/i).fill("Breakfast tea kettle was lukewarm today.");
      await studentAPage.getByRole("button", { name: /Send to Admin/i }).click();
      await expect(studentAPage.getByText("Realtime Cold Tea").first()).toBeVisible({
        timeout: 10000,
      });

      await adminPage.bringToFront();
      await expect(adminPage.getByText("Realtime Cold Tea").first()).toBeVisible({ timeout: 10000 });
      const complaintCard = adminPage.locator('[data-testid^="admin-complaint-"]', {
        hasText: "Realtime Cold Tea",
      });
      await complaintCard.locator("select").selectOption("RESOLVED");
      await complaintCard
        .getByPlaceholder(/Write admin response/i)
        .fill("Kettle thermostat adjusted immediately.");
      await complaintCard.getByRole("button", { name: /^Update$/i }).click();
      await expect(adminPage.getByText(/Complaint status updated/i)).toBeVisible({ timeout: 10000 });

      await studentAPage.bringToFront();
      const coldTeaCard = studentAPage.locator('[data-testid^="student-complaint-"]', {
        hasText: "Realtime Cold Tea",
      });
      await expect(coldTeaCard.getByText("Kettle thermostat adjusted immediately.")).toBeVisible({
        timeout: 10000,
      });
      await expect(coldTeaCard.getByText("Resolved", { exact: true })).toBeVisible({
        timeout: 10000,
      });

      // TEST 6: Admin suspends student -> Student dashboard reacts automatically with restriction / /pending
      await studentAPage.goto("/dashboard", { waitUntil: "networkidle" });
      await adminPage.goto("/admin/students", { waitUntil: "networkidle" });
      await adminPage.getByPlaceholder(/Search name, USN, MESS ID/i).fill(studentA.usn);
      await expect(adminPage.getByText("Realtime Alpha").first()).toBeVisible({ timeout: 10000 });
      adminPage.once("dialog", async (dialog) => {
        await dialog.accept("Policy violation during E2E test");
      });
      await adminPage.getByRole("button", { name: /^Suspend$/i }).first().click();

      await studentAPage.bringToFront();
      await studentAPage.waitForURL("**/pending", { timeout: 30000 });
      await expect(studentAPage.getByText(/Account Suspended/i)).toBeVisible({ timeout: 15000 });
    } finally {
      await adminCtx.close();
      await studentACtx.close();
    }
  });

  test("TESTS 7-10: reconnect sync, dual-admin concurrency, Student A/B isolation, logout & account switch cleanup", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const captureFile = process.env.E2E_OTP_CAPTURE_FILE;
    test.skip(!captureFile, "Requires E2E_OTP_CAPTURE_FILE from npm run test:e2e:full");

    await initContexts(browser);
    const adminCtx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const studentBCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage2 = await adminCtx2.newPage();
    const studentBPage = await studentBCtx.newPage();

    try {
      await signInAdmin(
        adminPage2,
        captureFile!,
        "warden.desk@staff.example.com",
        "DemoAdmin123!"
      );

      // Register Student B and Student C; approve Student B cleanly
      await registerStudentUpToPending(studentBPage, captureFile!, studentB);
      await adminPage.bringToFront();
      const betaCard = adminPage.locator('[id^="pending-student-"]', {
        hasText: "Realtime Beta",
      });
      await expect(betaCard).toBeVisible({ timeout: 10000 });
      await betaCard.getByRole("button", { name: /^Approve$/i }).click();
      await betaCard.getByRole("button", { name: /Confirm Approval/i }).click();
      await studentBPage.waitForURL("**/dashboard", { timeout: 30000 });

      // TEST 7: Connection disconnect -> Admin updates menu -> Student reconnects & syncs missed update automatically
      const { tomorrowIst } = getTodayAndTomorrowIst();
      await studentBPage.goto("/menu", { waitUntil: "networkidle" });
      await studentBPage
        .locator('[aria-label="Select day of week"] [role="tab"]')
        .nth(1)
        .click();

      await studentBCtx.setOffline(true);
      await expect(studentBPage.getByTestId("connection-status-pill").first()).toHaveAttribute(
        "data-status",
        "offline",
        { timeout: 10000 }
      );

      await adminPage.goto("/admin/menu", { waitUntil: "networkidle" });
      await adminPage.locator('input[type="date"]').first().fill(tomorrowIst);
      await adminPage.locator("select").first().selectOption("DINNER");
      await adminPage
        .locator("form")
        .first()
        .locator('input[type="text"], input:not([type="date"])')
        .first()
        .fill("Offline Sync Jolada Rotti");
      await adminPage.getByRole("button", { name: /Publish Daily Menu/i }).click();
      await expect(adminPage.getByText(/Daily menu updated/i)).toBeVisible({ timeout: 10000 });

      await studentBCtx.setOffline(false);
      await expect(studentBPage.getByTestId("connection-status-pill").first()).toHaveAttribute(
        "data-status",
        "live",
        { timeout: 15000 }
      );
      await expect(studentBPage.getByText("Offline Sync Jolada Rotti", { exact: true })).toBeVisible({
        timeout: 15000,
      });

      // TEST 8: Dual-admin concurrent approval of Student C -> exactly one wins (200), second receives 409 Conflict
      await registerStudentUpToPending(studentAPage, captureFile!, studentC);
      const listRes = await adminPage.request.get("/api/admin/students?status=PENDING");
      const listJson = (await listRes.json()) as {
        students: Array<{ id: string; name: string }>;
      };
      const targetC = listJson.students.find((s) => s.name === "Realtime Concurrency");
      expect(targetC).toBeTruthy();

      const approvePayload = {
        planType: "MONTHLY",
        amountPaidRupees: "3000.00",
        paymentMode: "UPI",
        startDate: getTodayAndTomorrowIst().todayIst,
      };
      const [r1, r2] = await Promise.all([
        adminPage.request.post(`/api/admin/students/${targetC!.id}/approve`, {
          data: approvePayload,
        }),
        adminPage2.request.post(`/api/admin/students/${targetC!.id}/approve`, {
          data: approvePayload,
        }),
      ]);
      const statuses = [r1.status(), r2.status()].sort();
      expect(statuses).toEqual([200, 409]);

      await studentAPage.waitForURL("**/dashboard", { timeout: 30000 });

      // TEST 9: Student C actions/notifications must NEVER leak to Student B
      await studentAPage.goto("/complaints", { waitUntil: "networkidle" });
      await studentAPage.getByLabel(/Subject/i).fill("Private Gamma Issue Only");
      await studentAPage.getByLabel(/Message/i).fill("Private note only for Student C.");
      await studentAPage.getByRole("button", { name: /Send to Admin/i }).click();
      await expect(studentAPage.getByText("Private Gamma Issue Only").first()).toBeVisible({
        timeout: 10000,
      });

      await studentBPage.goto("/complaints", { waitUntil: "networkidle" });
      await expect(studentBPage.getByText("Private Gamma Issue Only")).toHaveCount(0);
      const bSyncRes = await studentBPage.request.get("/api/realtime/sync?since=0");
      const bSyncJson = (await bSyncRes.json()) as {
        events: Array<{ channel: string; payload: Record<string, unknown> }>;
      };
      expect(
        bSyncJson.events.some(
          (e) =>
            JSON.stringify(e.payload).includes("Private Gamma Issue Only") ||
            e.channel === "admin"
        )
      ).toBe(false);

      // TEST 10: Logout & Account Switch cleanup in the SAME browser context (studentBCtx)
      await studentBPage.locator("#btn-signout").click();
      await studentBPage.waitForURL(/\/$/, { timeout: 15000 });

      await studentBPage.goto("/login", { waitUntil: "networkidle" });
      await studentBPage.getByLabel(/Email/i).fill(studentC.email);
      await studentBPage.getByLabel(/^Password/i).fill(studentC.password);
      await studentBPage.getByRole("button", { name: /^Continue$/i }).click();

      const otpField = studentBPage.getByLabel(/6-Digit Email OTP/i);
      await Promise.race([
        otpField.waitFor({ state: "visible", timeout: 15000 }),
        studentBPage.waitForURL("**/dashboard", { timeout: 15000 }),
      ]).catch(() => undefined);

      if (await otpField.isVisible()) {
        const loginOtp = await readLatestOtpForEmail(captureFile!, studentC.email);
        await otpField.fill(loginOtp);
        await studentBPage.getByRole("button", { name: /Verify OTP & Login/i }).click();
      }
      await studentBPage.waitForURL("**/dashboard", { timeout: 30000 });
      await expect(studentBPage.getByText("Realtime Concurrency").first()).toBeVisible({
        timeout: 10000,
      });
      await expect(studentBPage.getByText("Realtime Beta")).toHaveCount(0);
      await studentBPage.goto("/complaints", { waitUntil: "networkidle" });
      await expect(studentBPage.getByText("Private Gamma Issue Only").first()).toBeVisible({
        timeout: 10000,
      });
    } finally {
      await adminCtx.close();
      await adminCtx2.close();
      await studentACtx.close();
      await studentBCtx.close();
    }
  });
});
