import { promises as fs } from "node:fs";
import path from "node:path";
import { projectSchema, type Project } from "../shared/project";
import { MAX_PROJECT_TRANSFER_BYTES } from "../shared/project-size";
export async function atomicWrite(file: string, data: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(temp, data, { encoding: "utf8", flush: true });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}
export async function saveProject(file: string, p: Project) {
  await atomicWrite(file, JSON.stringify(projectSchema.parse(p), null, 2));
}
export async function loadProject(file: string) {
  const stat = await fs.stat(file);
  if (stat.size > MAX_PROJECT_TRANSFER_BYTES) throw Error("Project exceeds 4.25 GB");
  return projectSchema.parse(JSON.parse(await fs.readFile(file, "utf8")));
}
