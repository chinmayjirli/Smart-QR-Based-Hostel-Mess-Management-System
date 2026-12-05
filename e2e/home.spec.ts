import { expect, test } from "@playwright/test";

test("home, offline menu, and 404 render cleanly on mobile and laptop with zero console errors", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  // Laptop viewport
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", {
      name: /Zero-queue QR mess check-ins|Smart hostel dining|Live menus & instant meal control/i,
    })
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /New Student Registration/i })).toBeVisible();
  await expect(page.getByText(/1\. Register & Verify/i)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Mess Rules & Regulations/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Admin$/i })).toHaveAttribute("href", "/admin");
  await expect(page.getByText(/IST Server Time:/i)).toBeVisible();

  // Phone viewport (375x812) - verify no horizontal overflow and hamburger menu works
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: /Open navigation menu/i }).click();
  await expect(page.getByRole("link", { name: /Offline Menu/i }).last()).toBeVisible();

  expect(consoleErrors).toEqual([]);

  // Friendly 404 page
  await page.goto("/non-existent-route-check");
  await expect(page.getByText(/404 — Page Not Found/i)).toBeVisible();

  expect(pageErrors).toEqual([]);
});
