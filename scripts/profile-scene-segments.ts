/** Diagnostic-only 4K capture profile. Never changes production export routing. */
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
for (const asset of [
  ...project.assets,
  ...(project.audio ?? []),
  ...(project.audioLibrary ?? []),
]) {
  if (!asset.data?.startsWith("media://")) continue;
  const statement = database.prepare("SELECT header,filename FROM media WHERE id=?");
  statement.bind([asset.data.slice(8)]);
  if (!statement.step()) throw Error(`Missing media ${asset.id}`);
  const row = statement.getAsObject();
  statement.free();
  const bytes = readFileSync(path.join(".framescript/media", String(row.filename)));
  asset.data = "data:" + String(row.header) + "," +
    (String(row.header).includes(";base64")
      ? bytes.toString("base64")
      : encodeURIComponent(bytes.toString("utf8")));
}

const starts = [
  0,
  ...(project.workflow?.scenes[0]?.visualContinuations ?? []).map((part) => part.start),
];
const ends = [...starts.slice(1), project.settings.duration];
const trace = process.argv.includes("--trace");
const traceFraction = Number(process.argv.find((arg) => arg.startsWith("--trace-fraction="))?.split("=")[1] ?? "0.5");
const requestedFraction = process.argv.find((arg) => arg.startsWith("--fraction="))?.split("=")[1];
const requestedParts = process.argv.slice(2).filter((arg) => !arg.startsWith("--")).map(Number);
const parts = requestedParts.length ? requestedParts : starts.map((_, i) => i);
const output = path.resolve("test-results", "scene-segment-profile-" + Date.now());
await fs.mkdir(output, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=d3d11"],
});
type FrameMeasurement = {
  time: number;
  seekMs: number;
  glFinishMs: number;
  glContexts: number;
  fullCaptureMs: number;
  tinyCaptureMs: number;
  fullBytes: number;
  tinyBytes: number;
  wallMs: number;
};
async function seekAndFinish(page: Page, time: number) {
  const start = performance.now();
  await page.evaluate((value) => (window as any).__fsSeek(value), time);
  const frameTimes = new Map([[page.mainFrame(), time]]);
  let glFinishMs = 0;
  let glContexts = 0;
  for (const child of page.frames().slice(1)) {
    const parentTime = frameTimes.get(child.parentFrame()!);
    if (parentTime === undefined) continue;
    const element = await child.frameElement();
    const info = await element.evaluate((node) => ({
      visible: getComputedStyle(node as Element).visibility !== "hidden",
      start: (node as HTMLElement).dataset.start,
    }));
    if (!info.visible || info.start === undefined) continue;
    const childTime = Math.max(0, parentTime - Number(info.start));
    frameTimes.set(child, childTime);
    const diagnostic = await child.evaluate((value) => {
      (window as any).__fsSeek?.(value);
      const canvas = document.querySelector("canvas");
      const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl");
      const before = performance.now();
      gl?.finish();
      return { finishMs: performance.now() - before, found: !!gl };
    }, childTime);
    glFinishMs += diagnostic.finishMs;
    if (diagnostic.found) glContexts++;
  }
  return { seekMs: performance.now() - start, glFinishMs, glContexts };
}
async function capture(session: CDPSession, tiny: boolean) {
  const start = performance.now();
  const result = await session.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false,
    ...(tiny ? { clip: { x: 0, y: 0, width: 16, height: 16, scale: 1 } } : {}),
    optimizeForSpeed: true,
  });
  return { ms: performance.now() - start, bytes: Buffer.byteLength(result.data, "base64") };
}
function summarize(values: FrameMeasurement[]) {
  const total = (key: keyof FrameMeasurement) =>
    values.reduce((sum, value) => sum + value[key], 0);
  return {
    frames: values.length,
    wallMs: total("wallMs"),
    seekMs: total("seekMs"),
    glFinishMs: total("glFinishMs"),
    glContextObservations: total("glContexts"),
    fullCaptureMs: total("fullCaptureMs"),
    tinyCaptureMs: total("tinyCaptureMs"),
    fullBytes: total("fullBytes"),
  };
}
try {
  for (const part of parts) {
    if (!Number.isInteger(part) || part < 0 || part >= starts.length)
      throw Error(`Invalid part ${part}`);
    for (const fraction of requestedFraction ? [Number(requestedFraction)] : trace ? [traceFraction] : [0.25, 0.5, 0.75]) {
      const center = starts[part] + (ends[part] - starts[part]) * fraction;
      const first = center - 0.5;
      const page = await browser.newPage({
        viewport: { width: 3840, height: 2160 },
        deviceScaleFactor: 1,
      });
      const session = await page.context().newCDPSession(page);
      try {
        await page.setContent(documentFor(project, { export: true }), { waitUntil: "load" });
        await waitForSceneFonts(page);
        const traceThisWindow = trace;
        const traceSession = traceThisWindow ? await browser.newBrowserCDPSession() : undefined;
        const traceComplete = traceSession
          ? new Promise<{ stream?: string; dataLossOccurred: boolean }>((resolve) =>
              traceSession.once("Tracing.tracingComplete", resolve))
          : undefined;
        if (traceSession)
          await traceSession.send("Tracing.start", {
            categories: "gpu,viz,cc,devtools.timeline,disabled-by-default-gpu.service",
            transferMode: "ReturnAsStream",
            streamFormat: "json",
          });
        const frames: FrameMeasurement[] = [];
        for (let index = 0; index < 60; index++) {
          const time = first + index / 60;
          const frameStart = performance.now();
          const diagnostic = await seekAndFinish(page, time);
          // Alternate order to expose any second-capture caching effect.
          const tinyFirst = index % 2 === 0;
          const a = await capture(session, tinyFirst);
          const b = await capture(session, !tinyFirst);
          const tiny = tinyFirst ? a : b;
          const full = tinyFirst ? b : a;
          frames.push({
            time,
            ...diagnostic,
            fullCaptureMs: full.ms,
            tinyCaptureMs: tiny.ms,
            fullBytes: full.bytes,
            tinyBytes: tiny.bytes,
            wallMs: performance.now() - frameStart,
          });
        }
        const result = { part, fraction, center, start: first, end: first + 1, summary: summarize(frames), frames };
        const name = `part-${part}-${Math.round(fraction * 100)}.json`;
        await fs.writeFile(path.join(output, name), JSON.stringify(result, null, 2));
        console.log(JSON.stringify({ file: path.join(output, name), part, fraction, summary: result.summary }));
        if (traceSession && traceComplete) {
          await traceSession.send("Tracing.end");
          const complete = await traceComplete;
          if (!complete.stream) throw Error("CDP trace stream was not returned");
          const traceFile = path.join(output, `part-${part}-${Math.round(fraction * 100)}-trace.json`);
          const file = await fs.open(traceFile, "w");
          try {
            for (;;) {
              const chunk = await traceSession.send("IO.read", { handle: complete.stream, size: 1024 * 1024 });
              await file.write(chunk.base64Encoded ? Buffer.from(chunk.data, "base64") : chunk.data);
              if (chunk.eof) break;
            }
          } finally {
            await file.close();
            await traceSession.send("IO.close", { handle: complete.stream });
            await traceSession.detach();
          }
          console.log(JSON.stringify({ traceFile, dataLossOccurred: complete.dataLossOccurred }));
        }
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
