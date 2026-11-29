/** Summarize CDP trace event counts and durations; durations can overlap. */
import { readFileSync } from "node:fs";
const file = process.argv[2];
if (!file) throw Error("Pass a trace JSON path");
type Event = {
  pid: number; tid: number; ph: string; name: string; cat?: string;
  dur?: number; args?: { name?: string };
};
const events = (JSON.parse(readFileSync(file, "utf8")) as { traceEvents: Event[] }).traceEvents;
const processes = new Map<number, string>();
for (const event of events)
  if (event.ph === "M" && event.name === "process_name" && event.args?.name)
    processes.set(event.pid, event.args.name);
const aggregate = new Map<string, { count: number; totalMs: number; maxMs: number; category: string }>();
for (const event of events) {
  if (event.ph !== "X" || typeof event.dur !== "number") continue;
  const key = `${processes.get(event.pid) ?? event.pid} | ${event.name}`;
  const value = aggregate.get(key) ?? { count: 0, totalMs: 0, maxMs: 0, category: event.cat ?? "" };
  value.count++;
  value.totalMs += event.dur / 1000;
  value.maxMs = Math.max(value.maxMs, event.dur / 1000);
  aggregate.set(key, value);
}
const sorted = [...aggregate].map(([name, value]) => ({ name, ...value }))
  .sort((a, b) => b.totalMs - a.totalMs);
console.log(JSON.stringify({
  events: events.length,
  processes: [...processes].map(([pid, name]) => ({ pid, name })),
  topDurations: sorted.slice(0, 35),
  compositor: sorted.filter((item) => /gpu|viz|cc|composit|screenshot|copy|readback|raster|draw|submit/i.test(item.name + " " + item.category)).slice(0, 35),
}, null, 2));
