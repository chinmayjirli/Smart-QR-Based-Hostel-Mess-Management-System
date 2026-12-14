import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";
import { chromium, expect, test } from "@playwright/test";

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

/**
 * Generates an uncompressed YUV4MPEG2 (.y4m) video file purely in Node using qrcode + sharp
 * so Chromium's --use-file-for-fake-video-capture streams crisp QR frames without ffmpeg.
 */
async function createQrY4mVideo(qrText: string, outPath: string, frameCount = 15): Promise<Buffer> {
  const width = 640;
  const height = 480;
  const qrPng = await QRCode.toBuffer(qrText, {
    width: 340,
    margin: 4,
    errorCorrectionLevel: "M",
  });

  const compositedPng = await sharp({
    create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
  })
    .composite([{ input: qrPng, left: (width - 340) / 2, top: (height - 340) / 2 }])
    .png()
    .toBuffer();

  const { data: rgb } = await sharp(compositedPng)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ySize = width * height;
  const uvWidth = width / 2;
  const uvHeight = height / 2;
  const uvSize = uvWidth * uvHeight;
  const yuvFrame = Buffer.alloc(ySize + uvSize * 2);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const r = rgb[idx]!;
      const g = rgb[idx + 1]!;
      const b = rgb[idx + 2]!;
      const yVal = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
      yuvFrame[y * width + x] = Math.max(0, Math.min(255, yVal));

      if (y % 2 === 0 && x % 2 === 0) {
        const uVal = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
        const vVal = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
        const uvIdx = (y / 2) * uvWidth + x / 2;
        yuvFrame[ySize + uvIdx] = Math.max(0, Math.min(255, uVal));
        yuvFrame[ySize + uvSize + uvIdx] = Math.max(0, Math.min(255, vVal));
      }
    }
  }

  const chunks: Buffer[] = [Buffer.from(`YUV4MPEG2 W${width} H${height} F5:1 Ip A1:1 C420\n`)];
  const frameHeader = Buffer.from("FRAME\n");
  for (let f = 0; f < frameCount; f++) {
    chunks.push(frameHeader, yuvFrame);
  }
  await fs.writeFile(outPath, Buffer.concat(chunks));
  return compositedPng;
}

test("live webcam QR scanner decodes fake camera stream under strict self-hosted CSP", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const captureFile = process.env.E2E_OTP_CAPTURE_FILE;
  test.skip(!captureFile, "Requires E2E_OTP_CAPTURE_FILE from npm run test:e2e:full");

  const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
  const adminEmail = process.env.ADMIN_SEED_EMAIL ?? "admin@example.edu";
  const adminPassword = process.env.ADMIN_SEED_PASSWORD ?? "ChangeMeStrongPass123!";
  const studentEmail = "e2e.cam.student@example.edu";
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mess-cam-e2e-"));
  const validY4mPath = path.join(tmpDir, "valid-qr.y4m");

  try {
    // 1. Verify route-scoped Permissions-Policy & self-only CSP on live HTTP responses
    const homeRes = await fetch(`${baseURL}/`);
    expect(homeRes.headers.get("permissions-policy")).toContain("camera=()");

    const scannerHeadRes = await fetch(`${baseURL}/admin/scanner`, { redirect: "manual" });
    expect(scannerHeadRes.headers.get("permissions-policy")).toContain("camera=(self)");
    const cspValue = scannerHeadRes.headers.get("content-security-policy") ?? "";
    expect(cspValue).toContain("'wasm-unsafe-eval'");
    expect(cspValue).not.toMatch(/jsdelivr|unpkg|cdnjs/i);

    // 2. Register, verify, and approve an isolated student, then issue a live v1 token
    const studentCtx = await browser.newContext({ baseURL });
    const adminApiCtx = await browser.newContext({ baseURL });

    const photoBuffer = await sharp({
      create: { width: 160, height: 160, channels: 3, background: { r: 29, g: 133, b: 95 } },
    })
      .png()
      .toBuffer();

    const studentPage = await studentCtx.newPage();
    await studentPage.goto("/register", { waitUntil: "networkidle" });
    await studentPage.getByLabel(/Full Name/i).fill("Cam E2E Student");
    await studentPage.getByLabel(/College USN/i).fill("2BA25CS902");
    await studentPage.getByLabel(/Hostel Room Number/i).fill("C-202");
    await studentPage.getByLabel(/^Phone Number/i).fill("9876543211");
    await studentPage.getByLabel(/^Your Email Address$/i).fill(studentEmail);
    await studentPage.getByLabel(/^Password/i).fill("StudentPass123!");
    await studentPage.locator('input[type="file"]').setInputFiles({
      name: "cam-student.png",
      mimeType: "image/png",
      buffer: photoBuffer,
    });
    await studentPage.locator('input[type="checkbox"]').check();
    await studentPage.getByRole("button", { name: /Register & Send Email OTP/i }).click();
    await expect(studentPage.getByLabel(/6-Digit Email OTP/i)).toBeVisible({ timeout: 15000 });
    const studentOtp = await readLatestOtpForEmail(captureFile!, studentEmail);
    await studentPage.getByLabel(/6-Digit Email OTP/i).fill(studentOtp);
    await studentPage.getByRole("button", { name: /Verify Email & Continue/i }).click();
    await studentPage.waitForURL("**/pending");

    // Admin signs in via UI in adminApiCtx to approve student & capture session storageState
    const adminSeedPage = await adminApiCtx.newPage();
    await adminSeedPage.goto("/admin/login", { waitUntil: "load" });
    await adminSeedPage.getByLabel(/Admin Email/i).fill(adminEmail);
    await adminSeedPage.getByLabel(/^Password/i).fill(adminPassword);
    await adminSeedPage.getByRole("button", { name: /Send Login OTP/i }).click();
    const camAdminOtpInput = adminSeedPage.getByLabel(/6-Digit Admin OTP/i);
    const camCooldown = adminSeedPage.getByText(
      /Please wait \d+ seconds? before requesting another OTP/i
    );
    await Promise.race([
      camAdminOtpInput.waitFor({ state: "visible", timeout: 20000 }),
      camCooldown.waitFor({ state: "visible", timeout: 20000 }),
    ]);
    if (!(await camAdminOtpInput.isVisible())) {
      const msg = (await camCooldown.textContent()) ?? "";
      const secMatch = /Please wait (\d+) second/i.exec(msg);
      const waitMs = (secMatch ? Number(secMatch[1]) + 1 : 10) * 1000;
      await new Promise((r) => setTimeout(r, waitMs));
      await adminSeedPage.getByRole("button", { name: /Send Login OTP/i }).click();
      await expect(camAdminOtpInput).toBeVisible({ timeout: 20000 });
    }
    const adminOtp1 = await readLatestOtpForEmail(captureFile!, adminEmail);
    await camAdminOtpInput.fill(adminOtp1);
    await adminSeedPage.getByRole("button", { name: /Sign in to Admin Portal/i }).click();
    await adminSeedPage.waitForURL("**/admin");

    const studentCard = adminSeedPage
      .locator("div")
      .filter({ hasText: "Cam E2E Student" })
      .filter({ has: adminSeedPage.getByRole("button", { name: /^Approve$/i }) })
      .last();
    await studentCard.getByRole("button", { name: /^Approve$/i }).click();
    await adminSeedPage.getByRole("button", { name: /Confirm Approval/i }).click();
    await studentPage.waitForURL("**/dashboard", { timeout: 20000 });

    const adminStorageState = await adminApiCtx.storageState();

    // Ensure at least ~20s remaining in current 30s TOTP step before capturing fake video
    const remainderInStepMs = 30_000 - (Date.now() % 30_000);
    if (remainderInStepMs < 20_000) {
      await new Promise((r) => setTimeout(r, remainderInStepMs + 250));
    }

    const { liveToken, targetMeal } = await studentPage.evaluate(async () => {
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
      const json = (await res.json()) as { rotatingToken?: string };
      return { liveToken: json.rotatingToken ?? "", targetMeal: mealType };
    });
    expect(liveToken).toMatch(/^v1\./);

    // 3. Generate fake camera .y4m video containing the live v1 token
    const validPng = await createQrY4mVideo(liveToken, validY4mPath, 20);
    await studentCtx.close();
    await adminApiCtx.close();

    // 4. Launch Chromium with Chromium's fake camera streaming validY4mPath
    const camBrowser = await chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-video-capture=${validY4mPath}`,
      ],
    });

    try {
      const camCtx = await camBrowser.newContext({
        baseURL,
        viewport: { width: 1280, height: 800 },
        permissions: ["camera"],
        storageState: adminStorageState,
      });
      const page = await camCtx.newPage();

      const externalUrls: string[] = [];
      const wasmStatuses: number[] = [];
      const cspViolations: string[] = [];

      page.on("request", (req) => {
        const u = req.url();
        if (
          !u.startsWith("http://localhost") &&
          !u.startsWith("http://127.0.0.1") &&
          !u.startsWith("blob:") &&
          !u.startsWith("data:")
        ) {
          externalUrls.push(u);
        }
      });
      page.on("response", (res) => {
        if (res.url().includes("/wasm/zxing_reader.wasm")) {
          wasmStatuses.push(res.status());
        }
      });
      await page.addInitScript(() => {
        window.addEventListener("securitypolicyviolation", (ev) => {
          (window as unknown as { __cspErrors?: string[] }).__cspErrors =
            (window as unknown as { __cspErrors?: string[] }).__cspErrors || [];
          (window as unknown as { __cspErrors?: string[] }).__cspErrors!.push(
            `${ev.violatedDirective}:${ev.blockedURI}`
          );
        });
      });

      const scannerPageRes = await page.goto("/admin/scanner", { waitUntil: "load" });
      expect(scannerPageRes?.headers()["permissions-policy"] ?? "").toContain("camera=(self)");
      await expect(page.getByTestId("scanner-status-pill")).toHaveText(/Idle/i);

      // Set Demo Gate Time to matching meal window so test runs reliably at any hour
      await page.getByLabel(/Demo gate time override/i).selectOption(targetMeal);

      await page.getByRole("button", { name: /Start Camera Scanner/i }).click();

      // Fake camera should decode the live v1 token, mark SERVED, and show VALID + student name
      await expect(page.getByText("VALID", { exact: true }).first()).toBeVisible({
        timeout: 20000,
      });
      await expect(page.getByText(/Cam E2E Student/i).first()).toBeVisible({ timeout: 10000 });

      // Stop camera cleanly
      await page.getByRole("button", { name: /Stop Camera Scanner/i }).click();
      await expect(page.getByTestId("scanner-status-pill")).toHaveText(/Idle/i);

      // Test Demo Scan from Image upload using stale token -> EXPIRED_CODE rejection
      const staleParts = liveToken.split(".");
      const staleToken = `v1.${staleParts[1]}.${Number(staleParts[2]) - 10}.0000000000000000`;
      const stalePng = await createQrY4mVideo(staleToken, path.join(tmpDir, "stale.y4m"), 2);
      await page.getByLabel(/Scan QR from uploaded image/i).setInputFiles({
        name: "stale-qr.png",
        mimeType: "image/png",
        buffer: stalePng,
      });
      await expect(page.getByText("INVALID", { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });

      // Upload already-served live screenshot too -> ALREADY_SERVED
      await page.getByLabel(/Scan QR from uploaded image/i).setInputFiles({
        name: "already-served.png",
        mimeType: "image/png",
        buffer: validPng,
      });
      await expect(page.getByText("ALREADY_SERVED", { exact: true }).first()).toBeVisible({
        timeout: 10000,
      });

      // Reload page and prove Verified/Rejected counters + Recent Gate Scans persisted in PostgreSQL
      await page.reload({ waitUntil: "load" });
      await expect(page.getByText(/Cam E2E Student/i).first()).toBeVisible({ timeout: 15000 });

      const recordedCspViolations = await page.evaluate(
        () => (window as unknown as { __cspErrors?: string[] }).__cspErrors ?? []
      );
      cspViolations.push(...recordedCspViolations);

      expect(externalUrls).toEqual([]);
      expect(wasmStatuses.some((s) => s === 200)).toBe(true);
      expect(cspViolations).toEqual([]);
    } finally {
      await camBrowser.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
