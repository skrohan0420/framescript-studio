/** Run the saved workspace through a cold full export without changing app state.
 * Output and event log are written under ignored test-results/. */
import init from "sql.js";
import { createRequire } from "node:module";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { renderExport } from "../server/export";
import type { RenderMetrics } from "../server/export-plan";
import type { Project, ExportOptions } from "../shared/project";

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
  asset.data =
    "data:" + String(row.header) + "," +
    (String(row.header).includes(";base64")
      ? bytes.toString("base64")
      : encodeURIComponent(bytes.toString("utf8")));
}
const options: ExportOptions = {
  format: "mp4",
  width: 3840,
  height: 2160,
  fps: 60,
  duration: project.settings.duration,
  speed: 1,
  quality: 18,
  fit: "fit",
  transparent: false,
  time: 0,
  captureMode: "lossless",
  acceleration: "auto",
  graphics: "auto",
};
const browserProcesses = Number(process.argv[2] ?? 1);
if (!Number.isInteger(browserProcesses) || browserProcesses < 1 || browserProcesses > 4)
  throw Error("Browser process count must be 1–4");
const folder = path.resolve("test-results", `full-export-${browserProcesses}-browsers-` + Date.now());
await fs.mkdir(folder, { recursive: true });
const destination = path.join(folder, "Whatever-s1.mp4");
const log = path.join(folder, "progress.jsonl");
let metrics: RenderMetrics | undefined;
const started = performance.now();
const record = async (entry: unknown) =>
  fs.appendFile(log, JSON.stringify({ at: new Date().toISOString(), ...entry as object }) + "\n");
await record({ type: "start", options, browserProcesses, projectName: project.name, output: destination });
try {
  await renderExport(
    project,
    options,
    destination,
    createRequire(import.meta.url)("ffmpeg-static"),
    AbortSignal.timeout(1_800_000),
    (progress) => {
      if (progress.done % 30 === 0 || progress.stage !== "Rendering")
        void record({ type: "progress", progress });
      if (progress.done % 300 === 0 || progress.stage !== "Rendering")
        console.log(`${progress.stage}: ${progress.done}/${progress.total}`);
    },
    undefined,
    {
      cacheWholeExport: false,
      cacheFrames: false,
      workers: 2,
      browserProcesses,
      onMetrics: (value) => { metrics = value; },
    },
  );
  const result = { status: "complete", seconds: (performance.now() - started) / 1000, metrics, destination };
  await fs.writeFile(path.join(folder, "result.json"), JSON.stringify(result, null, 2));
  await record({ type: "complete", result });
  console.log(JSON.stringify(result));
} catch (error) {
  const result = { status: "failed", seconds: (performance.now() - started) / 1000, error: String(error) };
  await fs.writeFile(path.join(folder, "result.json"), JSON.stringify(result, null, 2));
  await record({ type: "failed", result });
  console.error(JSON.stringify(result));
  process.exitCode = 1;
}
