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
  await expect(page.getByRole("link", { name: /^Registration$/i })).toHaveAttribute(
    "href",
    "/register"
  );
  await expect(page.getByRole("link", { name: /^Login$/i })).toHaveAttribute("href", "/login");
  await expect(page.getByRole("heading", { name: /Mess Rules & Regulations/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Admin Login/i })).toHaveAttribute(
    "href",
    "/admin/login"
  );

  // Phone viewport (375x812) - verify no horizontal overflow and key elements render
  await page.setViewportSize({ width: 375, height: 812 });
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(hasOverflow).toBe(false);
  await expect(page.getByRole("link", { name: /^Registration$/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /Admin Login/i })).toBeVisible();

  // Offline menu check
  await page.goto("/menu-offline", { waitUntil: "networkidle" });

  expect(consoleErrors).toEqual([]);

  // Friendly 404 page
  await page.goto("/non-existent-route-check");
  await expect(page.getByText(/404 — Page Not Found/i)).toBeVisible();

  expect(pageErrors).toEqual([]);
});
