import { expect, test } from "@playwright/test";
import { newProject } from "../shared/project";
import { initialWorkflow } from "../shared/workflow";

test("preview quality scales both nested 3D continuation buffers", async ({ page }) => {
  const project = newProject();
  project.settings = { ...project.settings, width: 3840, height: 2160, duration: 4 };
  project.html = '<canvas id="stage" width="3840" height="2160"></canvas>';
  project.js = `const view = FrameScript3D.create({ canvas: document.getElementById('stage'), width: 3840, height: 2160 }); window.renderFrame = () => view.render();`;
  project.workflow = initialWorkflow(project);
  const scene = project.workflow.scenes[0];
  scene.visualDuration = 2;
  scene.visualContinuations = [{
    id: crypto.randomUUID(), start: 2, duration: 2,
    html: project.html, css: "", js: project.js,
  }];
  await page.route("**/api/workspaceGet", route => route.fulfill({ json: { result: project } }));
  await page.route("**/api/autosave", route => route.fulfill({ json: { result: true } }));
  await page.goto("/#editor");
  await page.getByRole("combobox", { name: "Preview quality" }).selectOption("1080");

  const preview = page.frameLocator('iframe[title="Animation preview"]');
  const original = preview.frameLocator('iframe[title="Original visual"]').locator("#stage");
  const continuation = preview.frameLocator('iframe[title="Visual continuation"]').locator("#stage");
  await expect.poll(() => original.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(1920);
  await expect.poll(() => continuation.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(1920);
  await expect(continuation).toHaveJSProperty("height", 1080);

  await page.getByRole("combobox", { name: "Preview quality" }).selectOption("fast");
  await expect.poll(() => original.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(640);
  await expect.poll(() => continuation.evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBe(640);
  await expect(continuation).toHaveJSProperty("height", 360);

  await page.getByRole("slider", { name: "Timeline position" }).fill("2.5");
  await expect.poll(() => preview.locator("body").evaluate(body =>
    document.elementFromPoint(body.clientWidth / 2, body.clientHeight / 2)?.getAttribute("title")))
    .toBe("Visual continuation");
});
