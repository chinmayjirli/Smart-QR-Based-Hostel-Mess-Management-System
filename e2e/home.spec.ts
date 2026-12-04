import { expect, test } from "@playwright/test";

test("home page renders portal links and IST timestamp", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /College Hostel Mess Portal/i })).toBeVisible();
  await expect(page.getByRole("link", { name: /New Student Registration/i })).toBeVisible();
  await expect(page.getByText(/IST Server Time:/i)).toBeVisible();
});
