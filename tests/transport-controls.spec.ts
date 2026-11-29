import { expect, test } from "@playwright/test";

test("preview transport has compact distinct controls and persistent volume", async ({ page }) => {
  await page.goto("/#editor");
  const transport = page.locator(".center > .transport");
  await expect(transport.getByRole("button", { name: "Restart playback" }).locator("svg.lucide-skip-back")).toBeVisible();
  await expect(transport.getByRole("button", { name: "Loop playback" }).locator("svg.lucide-rotate-ccw")).toBeVisible();
  const volume = transport.getByRole("slider", { name: "Preview volume" });
  await expect(volume).toHaveValue("1");
  await volume.fill("0.4");
  await transport.getByRole("button", { name: "Mute preview" }).click();
  await expect(volume).toHaveValue("0");
  await transport.getByRole("button", { name: "Unmute preview" }).click();
  await expect(volume).toHaveValue("0.4");
  expect((await volume.boundingBox())!.width).toBeGreaterThanOrEqual(90);
  await volume.hover();
  await page.mouse.wheel(0, -100);
  await expect(volume).toHaveValue("0.45");
  await page.mouse.wheel(0, 100);
  await expect(volume).toHaveValue("0.4");
  await expect.poll(async () => (await transport.boundingBox())?.height).toBeLessThanOrEqual(42);
  await transport.screenshot({ path: "test-results/transport-controls.png" });
  await page.reload();
  await expect(page.locator(".center > .transport").getByRole("slider", { name: "Preview volume" })).toHaveValue("0.4");
});
