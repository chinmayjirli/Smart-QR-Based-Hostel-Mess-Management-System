import { expect, test, type Page } from "@playwright/test";

async function extractDemoOtpFromPage(page: Page): Promise<string> {
  const demoNotice = page.getByText(/your login OTP is \d{6}/i);
  await expect(demoNotice).toBeVisible({ timeout: 15000 });
  const text = (await demoNotice.textContent()) ?? "";
  const match = /your login OTP is (\d{6})/i.exec(text);
  if (!match?.[1]) {
    throw new Error(`Could not extract 6-digit OTP from notice: ${text}`);
  }
  return match[1];
}

test("admin login and role-based redirects never route admins to /pending even after pending student session", async ({
  browser,
}) => {
  test.setTimeout(150_000);

  const adminEmail = "warden.desk@staff.example.com";
  const adminPassword = "DemoAdmin123!";
  const pendingEmail = "diya.deshmukh@example.com";
  const approvedEmail = "aarav.patil@example.com";
  const studentPassword = "DemoStudent123!";

  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    // 1. Unauthenticated protected routes redirect to the matching login page
    await page.goto("/admin", { waitUntil: "load" });
    await page.waitForURL("**/admin/login");
    await page.goto("/dashboard", { waitUntil: "load" });
    await page.waitForURL("**/login");

    // 2. Unapproved pending student login -> lands on /pending
    await page.getByLabel(/Email Address/i).fill(pendingEmail);
    await page.getByLabel(/^Password/i).fill(studentPassword);
    await page.getByRole("button", { name: /^Continue$/i }).click();
    const pendingOtp = await extractDemoOtpFromPage(page);
    await page.getByLabel(/6-Digit Email OTP/i).fill(pendingOtp);
    await page.getByRole("button", { name: /Verify OTP & Login/i }).click();
    await page.waitForURL("**/pending", { timeout: 20000 });

    // Pending student cannot access /admin -> redirected back to /pending
    await page.goto("/admin", { waitUntil: "load" });
    await page.waitForURL("**/pending");

    // 3. Click Admin Login on Welcome page WHILE holding pending student session -> opens /admin/login (NOT /pending)
    await page.goto("/", { waitUntil: "load" });
    await page.getByRole("link", { name: /Admin Login/i }).click();
    await page.waitForURL("**/admin/login");
    await expect(page.getByRole("heading", { name: /Admin Login/i })).toBeVisible();

    // 4. Student credentials rejected on /admin/login
    await page.getByLabel(/Admin Email/i).fill(pendingEmail);
    await page.getByLabel(/^Password/i).fill(studentPassword);
    await page.getByRole("button", { name: /Send Login OTP/i }).click();
    await expect(page.getByText(/This portal is for administrators only/i)).toBeVisible({
      timeout: 10000,
    });

    // 5. Invalid admin credentials rejected
    await page.getByLabel(/Admin Email/i).fill(adminEmail);
    await page.getByLabel(/^Password/i).fill("WrongAdminPass123!");
    await page.getByRole("button", { name: /Send Login OTP/i }).click();
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible({ timeout: 10000 });

    // 6. Valid Admin credentials + OTP -> redirects strictly to /admin (never /pending)
    await page.getByLabel(/Admin Email/i).fill(adminEmail);
    await page.getByLabel(/^Password/i).fill(adminPassword);
    await page.getByRole("button", { name: /Send Login OTP/i }).click();

    const otpInput = page.getByLabel(/6-Digit Admin OTP/i);
    await expect(otpInput).toBeVisible({ timeout: 15000 });
    const adminOtp = await extractDemoOtpFromPage(page);
    await otpInput.fill(adminOtp);
    await page.getByRole("button", { name: /Sign in to Admin Portal/i }).click();

    await page.waitForURL("**/admin", { timeout: 20000 });
    await expect(page).not.toHaveURL(/\/pending/);

    // 7. Admin visiting /pending is redirected back to /admin
    await page.goto("/pending", { waitUntil: "load" });
    await page.waitForURL("**/admin");

    // 8. Logout clears session so /admin redirects back to /admin/login
    await page.getByRole("button", { name: /Sign out/i }).click();
    await page.waitForURL("**/");
    await page.goto("/admin", { waitUntil: "load" });
    await page.waitForURL("**/admin/login");

    // 9. Approved student login -> redirects to /dashboard and cannot access /admin
    await page.goto("/login", { waitUntil: "load" });
    await page.getByLabel(/Email Address/i).fill(approvedEmail);
    await page.getByLabel(/^Password/i).fill(studentPassword);
    await page.getByRole("button", { name: /^Continue$/i }).click();
    const approvedOtp = await extractDemoOtpFromPage(page);
    await page.getByLabel(/6-Digit Email OTP/i).fill(approvedOtp);
    await page.getByRole("button", { name: /Verify OTP & Login/i }).click();
    await page.waitForURL("**/dashboard", { timeout: 20000 });

    await page.goto("/admin", { waitUntil: "load" });
    await page.waitForURL("**/dashboard");
  } finally {
    await ctx.close();
  }
});
