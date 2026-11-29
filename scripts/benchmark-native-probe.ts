import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { renderExport } from "../server/export";
import type { RenderMetrics } from "../server/export-plan";
import { newProject, type ExportOptions } from "../shared/project";

const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
const frames = Number(process.argv[2] ?? 120);
const graphics = process.argv[3] ?? "auto";
if (!Number.isInteger(frames) || frames < 1 || frames > 36000)
  throw Error("Frame count must be an integer between 1 and 36000");
if (graphics !== "auto" && graphics !== "hardware")
  throw Error("Graphics mode must be auto or hardware");
const binary = path.resolve(
  "experiments/native-export-probe/target/x86_64-pc-windows-gnu/release/native-export-probe.exe",
);
const directory = path.resolve("test-results/native-export-probe", String(Date.now()));
await fs.mkdir(directory, { recursive: true });
const project = newProject();
project.settings = {
  ...project.settings,
  width: 3840,
  height: 2160,
  fps: 60,
  duration: frames / 60,
  timing: "seek",
};
project.html = '<canvas width="3840" height="2160"></canvas>';
project.css = "html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{display:block}";
project.js = `const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false});window.renderFrame=t=>{const frame=Math.round(t*60),r=(frame*3)%256,g=(frame*5+17)%256,b=(frame*7+41)%256;ctx.fillStyle='rgb('+r+','+g+','+b+')';ctx.fillRect(0,0,3840,2160)};`;
const options: ExportOptions = {
  format: "mp4", width: 3840, height: 2160, fps: 60,
  duration: frames / 60, speed: 1, quality: 20, fit: "fit",
  transparent: false, time: 0, captureMode: "lossless",
  acceleration: "auto", graphics,
};
const browserVideo = path.join(directory, "browser.mp4");
const nativeVideo = path.join(directory, "native.mp4");
let browserMetrics: RenderMetrics | undefined;
const browserStart = performance.now();
await renderExport(
  project, options, browserVideo, ffmpeg, new AbortController().signal,
  () => {}, undefined,
  { workers: 1, rawCanvas: true, rawStreaming: true, failOnFallback: true,
    onMetrics: metrics => { browserMetrics = metrics; } },
);
const browserMs = performance.now() - browserStart;
if (browserMetrics?.encoder !== "h264_qsv" || browserMetrics.capture !== "rgba")
  throw Error("Browser baseline did not use RGBA capture and QSV encoding");

const native = spawnSync(binary, [ffmpeg, nativeVideo, String(frames)], {
  encoding: "utf8", maxBuffer: 1024 * 1024,
});
if (native.status !== 0)
  throw Error(`Native probe failed: ${native.error ?? native.stderr ?? native.stdout}`);
const nativeMetrics = JSON.parse(native.stdout.trim());
const verifyStart = performance.now();
const verify = spawnSync(ffmpeg, ["-v", "error", "-i", nativeVideo, "-f", "null", "-"], {
  encoding: "utf8", maxBuffer: 1024 * 1024,
});
if (verify.status !== 0) throw Error(`Native video verification failed: ${verify.stderr}`);
const nativeVerificationMs = performance.now() - verifyStart;

function frameMd5(video: string) {
  const result = spawnSync(ffmpeg, ["-v", "error", "-i", video, "-map", "0:v:0", "-f", "framemd5", "-"], {
    encoding: "utf8", maxBuffer: 10 * 1024 * 1024,
  });
  if (result.status !== 0) throw Error(`Frame decode failed: ${result.stderr}`);
  const records = result.stdout.split(/\r?\n/).filter(line => line && !line.startsWith("#"));
  if (records.length !== frames) throw Error(`Expected ${frames} frames; got ${records.length}`);
  if (!result.stdout.includes("#dimensions 0: 3840x2160") ||
      !result.stdout.includes("#tb 0: 1/60"))
    throw Error("Frame dimensions or time base changed");
  return { records, hash: createHash("sha256").update(records.join("\n")).digest("hex") };
}
const browserMd5 = frameMd5(browserVideo);
const nativeMd5 = frameMd5(nativeVideo);
const differentFrames = browserMd5.records.reduce(
  (count, record, index) => count + Number(record !== nativeMd5.records[index]), 0,
);
const result = {
  fixture: "4K/60 full-frame solid RGB, exact deterministic color per frame",
  browserGraphicsSetting: graphics,
  limitation: "Controlled transfer/encoding probe; does not represent the existing Three.js timeline or arbitrary HTML/CSS scenes.",
  frames, directory, browserMs, browserMetrics,
  nativeMetrics, nativeVerificationMs,
  nativeComparableMs: nativeMetrics.wallMs + nativeVerificationMs,
  browserDecodedHash: browserMd5.hash,
  nativeDecodedHash: nativeMd5.hash,
  differentFrames,
  qualityPass: differentFrames === 0,
};
await fs.writeFile(path.join(directory, "results.json"), JSON.stringify(result, null, 2));
await fs.writeFile(path.join(directory, "browser.framemd5"), browserMd5.records.join("\n") + "\n");
await fs.writeFile(path.join(directory, "native.framemd5"), nativeMd5.records.join("\n") + "\n");
console.log(JSON.stringify(result, null, 2));
if (!result.qualityPass)
  throw Error(`Quality gate failed: ${differentFrames} decoded frames differ`);
