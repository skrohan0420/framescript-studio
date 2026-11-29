import { expect, test } from "@playwright/test";

test("Copy and Download appears only on the Output tab", async ({ page }) => {
  await page.goto("/#editor");
  await page.getByRole("button", { name: "Prompts panel", exact: true }).click();
  const builder = page.locator(".prompt-drawer");
  const copy = builder.getByRole("button", { name: /^Copy and Download/ });

  for (const tab of ["Brief", "Identity", "Mascot", "Direction"]) {
    await builder.getByRole("tab", { name: tab, exact: true }).click();
    await expect(copy).toHaveCount(0);
  }

  await builder.getByRole("tab", { name: "Output", exact: true }).click();
  await expect(copy).toHaveCount(1);
  await builder.getByRole("tab", { name: "Brief", exact: true }).click();
  await expect(copy).toHaveCount(0);
});
