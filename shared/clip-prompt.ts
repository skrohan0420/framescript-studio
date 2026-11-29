import type { PromptDraft } from "./prompt-templates";

type Fields = Record<string, unknown>;
const clipKeys = ["script", "timedNarration", "duration", "selectedDirection"] as const;

function record(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

function clipToken(clip: Fields) {
  return typeof clip.token === "string" ? clip.token : crypto.randomUUID();
}

export function clipFields(saved: Fields, id: string) {
  return record(record(saved.clips)[id]);
}

export function legacyClipPending(saved: Fields) {
  return ["script", "timedNarration", "selectedDirection"].some(key =>
    typeof saved[key] === "string" && saved[key].trim()) ||
    (typeof saved.duration === "number" && !saved.clips);
}

export function assignLegacyClip(saved: Fields, id: string) {
  const shared = { ...saved };
  const clip = { ...clipFields(saved, id) };
  for (const key of clipKeys) {
    if (key in shared) clip[key] = shared[key];
    delete shared[key];
  }
  return { ...shared, clips: { ...record(saved.clips), [id]: { ...clip, token: clipToken(clip), reviewed: false } } };
}

export function saveClipDraft(saved: Fields, id: string, next: PromptDraft, reviewed: boolean) {
  const { script, timedNarration, duration, selectedDirection, ...shared } = next;
  return {
    ...saved, ...shared,
    clips: { ...record(saved.clips), [id]: { script, timedNarration, duration, selectedDirection, reviewed, token: clipToken(clipFields(saved, id)) } },
  };
}

export function directionDetails(value: string, id: string) {
  const marker = /^[ \t]*FrameScript clip ID:[ \t]*(.*?)[ \t]*\r?$/gmi;
  const ids = [...value.matchAll(marker)].map(match => match[1].trim());
  return {
    text: value.replace(marker, "").trim(),
    tagged: ids.length > 0,
    mismatch: ids.some(tag => tag !== id),
  };
}
