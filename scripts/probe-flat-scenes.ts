/** Diagnostic-only comparison of nested composition and direct scene documents. */
import init from "sql.js";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page, type CDPSession } from "playwright";
import { documentFor } from "../shared/runtime";
import { waitForSceneFonts } from "../server/render-fonts";
import type { Project } from "../shared/project";

const SQL = await init();
const database = new SQL.Database(readFileSync(".framescript/studio.db"));
const rows = database.exec("SELECT value FROM kv WHERE key='workspace'");
if (!rows.length) throw Error("Saved workspace is missing");
const project = JSON.parse(String(rows[0].values[0][0])) as Project;
for (const asset of [...project.assets, ...(project.audio ?? []), ...(project.audioLibrary ?? [])]) {
  if (!asset.data?.startsWith("media://")) continue;
  const statement = database.prepare("SELECT header,filename FROM media WHERE id=?");
  statement.bind([asset.data.slice(8)]);
  if (!statement.step()) throw Error(`Missing media ${asset.id}`);
  const row = statement.getAsObject(); statement.free();
  const bytes = readFileSync(path.join(".framescript/media", String(row.filename)));
  asset.data = "data:" + String(row.header) + "," +
    (String(row.header).includes(";base64") ? bytes.toString("base64") : encodeURIComponent(bytes.toString("utf8")));
}
const scene = project.workflow?.scenes[0];
if (!scene?.visualContinuations?.length) throw Error("Saved workspace has no visual continuations");
const parts = [
  { start: 0, duration: scene.visualContinuations[0].start, html: project.html, css: project.css, js: project.js },
  ...scene.visualContinuations.map((part) => ({
    start: part.start, duration: part.duration, html: part.html, css: part.css, js: part.js,
  })),
];
const browser = await chromium.launch({ headless: true, args: ["--use-gl=angle", "--use-angle=d3d11"] });
const output = path.resolve("test-results", "flat-scene-probe-" + Date.now());
await fs.mkdir(output, { recursive: true });
async function setup(document: string) {
  const page = await browser.newPage({ viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 1 });
  const session = await page.context().newCDPSession(page);
  await page.setContent(document, { waitUntil: "load" });
  await waitForSceneFonts(page);
  return { page, session };
}
async function seekWrapper(page: Page, time: number) {
  await page.evaluate((value) => (window as any).__fsSeek(value), time);
  const times = new Map([[page.mainFrame(), time]]);
  for (const child of page.frames().slice(1)) {
    const parentTime = times.get(child.parentFrame()!);
    if (parentTime === undefined) continue;
    const element = await child.frameElement();
    const info = await element.evaluate((node) => ({
      visible: getComputedStyle(node as Element).visibility !== "hidden",
      start: (node as HTMLElement).dataset.start,
    }));
    if (!info.visible || info.start === undefined) continue;
    const childTime = Math.max(0, parentTime - Number(info.start));
    times.set(child, childTime);
    await child.evaluate((value) => (window as any).__fsSeek?.(value), childTime);
  }
}
async function shot(session: CDPSession) {
  const start = performance.now();
  const result = await session.send("Page.captureScreenshot", {
    format: "png", fromSurface: true, captureBeyondViewport: false,
    optimizeForSpeed: true,
  });
  return { data: Buffer.from(result.data, "base64"), ms: performance.now() - start };
}
try {
  const wrapper = await setup(documentFor(project, { export: true }));
  try {
    const results = [];
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];
      const flat = { ...project, workflow: undefined, assets: [],
        html: part.html, css: part.css, js: part.js,
        settings: { ...project.settings, duration: index === 0 ? project.settings.duration : part.duration } };
      const direct = await setup(documentFor(flat, {
        export: true, visualContinuations: [], sourceOffset: index === 0 ? scene.sourceOffset : 0,
        visualDuration: index === 0 ? scene.visualDuration : undefined,
        transparentVisualGap: index === 0,
        textEditing: false,
      }));
      try {
        const sample = [0.25, 0.5, 0.75].map((fraction) => part.start + part.duration * fraction);
        if (index > 0) sample.unshift(part.start + 1 / 60);
        if (index < parts.length - 1) sample.push(part.start + part.duration - 1 / 60);
        for (const time of sample) {
          await seekWrapper(wrapper.page, time);
          const reference = await shot(wrapper.session);
          await direct.page.evaluate((value) => (window as any).__fsSeek(value), time - part.start);
          const candidate = await shot(direct.session);
          const equal = reference.data.equals(candidate.data);
          if (!equal) {
            const stem = `part-${index}-time-${time.toFixed(6)}`;
            await Promise.all([
              fs.writeFile(path.join(output, stem + "-wrapper.png"), reference.data),
              fs.writeFile(path.join(output, stem + "-direct.png"), candidate.data),
            ]);
          }
          results.push({ part: index, time, equal,
            referenceBytes: reference.data.length, candidateBytes: candidate.data.length,
            referenceCaptureMs: reference.ms, candidateCaptureMs: candidate.ms });
        }
      } finally { await direct.page.close(); }
    }
    await fs.writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
    console.log(JSON.stringify({ output, samples: results.length, mismatches: results.filter((item) => !item.equal),
      meanReferenceMs: results.reduce((sum, item) => sum + item.referenceCaptureMs, 0) / results.length,
      meanCandidateMs: results.reduce((sum, item) => sum + item.candidateCaptureMs, 0) / results.length }, null, 2));
  } finally { await wrapper.page.close(); }
} finally { await browser.close(); }
