/** Compare isolated Chromium processes on the saved 4K scene. Diagnostic only. */
import init from "sql.js";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { renderExport } from "../server/export";
import type { Project, ExportOptions } from "../shared/project";
import type { RenderMetrics } from "../server/export-plan";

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
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
const options: ExportOptions = {
  format: "mp4", width: 3840, height: 2160, fps: 60, duration: 2, speed: 1,
  quality: 18, fit: "fit", transparent: false, time: 0,
  captureMode: "lossless", acceleration: "auto", graphics: "auto",
};
const output = path.resolve("test-results", "browser-processes-" + Date.now());
await fs.mkdir(output, { recursive: true });
const slices = [
  { name: "base", first: 0 },
  { name: "first-boundary", first: 14.6 },
];
const variants = [
  { name: "one-browser-two-pages", workers: 2, browserProcesses: 1 },
  { name: "two-browsers", workers: 2, browserProcesses: 2 },
  { name: "three-browsers", workers: 3, browserProcesses: 3 },
  { name: "one-browser-repeat", workers: 2, browserProcesses: 1 },
  { name: "identity-transform-omitted", workers: 2, browserProcesses: 1, skipIdentityTransform: true },
];
const results = [];
for (const slice of slices.filter((item) => !process.argv[2] || item.name === process.argv[2])) {
  const sampleTimes = Array.from({ length: 120 }, (_, index) => slice.first + index / 60);
  let referenceHash = "";
  let referenceFrames = "";
  let referenceAudio = "";
  for (const variant of variants.filter((item) => !process.argv[3] || process.argv[3].split(",").includes(item.name))) {
    const destination = path.join(output, `${slice.name}-${variant.name}.mp4`);
    let metrics: RenderMetrics | undefined;
    const started = performance.now();
    await renderExport(project, options, destination, ffmpeg, AbortSignal.timeout(600_000), () => {}, undefined, {
      ...variant,
      sampleTimes,
      cacheWholeExport: false,
      cacheFrames: false,
      failOnFallback: true,
      onMetrics: (value) => { metrics = value; },
    });
    const seconds = (performance.now() - started) / 1000;
    const sha256 = createHash("sha256").update(await fs.readFile(destination)).digest("hex");
    const decoded = spawnSync(ffmpeg, ["-v", "error", "-i", destination, "-map", "0:v:0", "-f", "framemd5", "-"], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
    if (decoded.status !== 0) throw Error(`Decode failed for ${destination}: ${decoded.stderr}`);
    const frames = decoded.stdout.split(/\r?\n/).filter((line) => line && !line.startsWith("#")).join("\n");
    const audio = spawnSync(ffmpeg, ["-v", "error", "-i", destination, "-map", "0:a:0", "-f", "hash", "-hash", "SHA256", "-"], { encoding: "utf8" });
    if (audio.status !== 0) throw Error(`Audio decode failed for ${destination}: ${audio.stderr}`);
    const audioHash = audio.stdout.trim();
    if (!referenceHash) { referenceHash = sha256; referenceFrames = frames; referenceAudio = audioHash; }
    const result = {
      slice: slice.name, variant: variant.name, seconds, sha256,
      byteIdentical: sha256 === referenceHash,
      decodedFramesIdentical: frames === referenceFrames,
      decodedAudioIdentical: audioHash === referenceAudio,
      frameCount: frames.split("\n").length,
      metrics,
    };
    results.push(result);
    await fs.writeFile(path.join(output, "results.json"), JSON.stringify(results, null, 2));
    console.log(JSON.stringify(result));
  }
}
