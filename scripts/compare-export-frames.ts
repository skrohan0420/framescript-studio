/** Compare decoded video frames and PCM audio from two exports. */
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const [reference, candidate] = process.argv.slice(2);
if (!reference || !candidate) throw Error("Pass reference.mp4 candidate.mp4");
const ffmpeg = createRequire(import.meta.url)("ffmpeg-static") as string;
function run(file: string, args: string[]) {
  const result = spawnSync(ffmpeg, ["-v", "error", "-i", file, ...args], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) throw Error(`${file}: ${result.stderr}`);
  return result.stdout;
}
function frames(file: string) {
  const output = run(file, ["-map", "0:v:0", "-f", "framemd5", "-"]);
  return {
    metadata: output.split(/\r?\n/).filter((line) => line.startsWith("#")),
    records: output.split(/\r?\n/).filter((line) => line && !line.startsWith("#")),
  };
}
const a = frames(reference), b = frames(candidate);
const audioA = run(reference, ["-map", "0:a:0", "-f", "hash", "-hash", "SHA256", "-"]).trim();
const audioB = run(candidate, ["-map", "0:a:0", "-f", "hash", "-hash", "SHA256", "-"]).trim();
const changed = [];
for (let index = 0; index < Math.max(a.records.length, b.records.length); index++)
  if (a.records[index] !== b.records[index])
    changed.push({ index, reference: a.records[index], candidate: b.records[index] });
console.log(JSON.stringify({
  reference,
  candidate,
  referenceFrames: a.records.length,
  candidateFrames: b.records.length,
  metadataEqual: JSON.stringify(a.metadata) === JSON.stringify(b.metadata),
  audioEqual: audioA === audioB,
  changedCount: changed.length,
  changed: changed.slice(0, 20),
}, null, 2));
