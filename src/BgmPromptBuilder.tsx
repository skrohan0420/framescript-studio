import { useMemo, useState } from "react";
import { Clipboard, Music, WandSparkles } from "lucide-react";
import type { Project } from "../shared/project";
import { sceneOffset } from "../shared/workflow";

function concise(value: string | undefined, limit = 420) {
  if (!value?.trim()) return "";
  const text = value.replace(/\\r?\\n/g, " ").replace(/\s+/g, " ").trim();
  if (/^\s*[\[{].*\b(?:identityGuide|fullScript|references|mascot)\b/is.test(text)) return "";
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
}

function voiceoverContext(project: Project) {
  const scenes = project.workflow?.scenes ?? [];
  const voiceover = (project.audio ?? [])
    .filter((clip) => clip.lane === "voice")
    .map((clip) => {
      const offset = clip.sceneId ? sceneOffset(project, clip.sceneId) : 0;
      const start = clip.start + offset;
      const end = start + clip.length;
      const scene = clip.sceneId ? scenes.find((item) => item.id === clip.sceneId) : undefined;
      const transcript = clip.transcript?.trim() || clip.transcriptWords?.map((word) => word.text).join(" ").trim();
      return transcript ? `Voiceover ${start.toFixed(1)}–${end.toFixed(1)}s${scene ? ` · ${scene.title}` : ""}:\n${transcript}` : "";
    })
    .filter(Boolean);
  const libraryTranscriptIds = new Set((project.audio ?? []).map((clip) => clip.sourceId).filter(Boolean));
  const libraryVoiceover = (project.audioLibrary ?? [])
    .filter((clip) => clip.lane === "voice" && !libraryTranscriptIds.has(clip.id))
    .map((clip) => {
      const transcript = clip.transcript?.trim() || clip.transcriptWords?.map((word) => word.text).join(" ").trim();
      return transcript ? `Voiceover source (${clip.name}; no timeline placement):\n${transcript}` : "";
    })
    .filter(Boolean);
  const allVoiceover = [...voiceover, ...libraryVoiceover];
  return allVoiceover;
}

export function timelineAudioContext(project: Project) {
  const scenes = project.workflow?.scenes ?? [];
  const allVoiceover = voiceoverContext(project);
  if (!scenes.length) {
    const promptNotes = ["visuals", "script", "notes", "style"]
      .map((key) => project.promptDraft?.[key])
      .filter((value): value is string => typeof value === "string" && !!value.trim())
      .map((value) => concise(value, 500))
      .filter(Boolean)
      .join("\n");
    const source = promptNotes.slice(0, 1600);
    return `Timeline: ${project.name}\nDuration: ${project.settings.duration.toFixed(1)} seconds\n${source ? `Saved scene context:\n${source}\n\n` : ""}${allVoiceover.length ? `Full voice transcripts:\n${allVoiceover.join("\n\n")}` : "Scene summary: See the attached animation source; add notes here if it needs extra explanation."}`;
  }
  let start = 0;
  const timeline = scenes.map((scene, index) => {
    const continuationNotes = (scene.visualContinuations ?? [])
      .filter((segment) => segment.context?.trim())
      .map((segment) => `At ${(start + segment.start).toFixed(1)}s: ${concise(segment.context, 220)}`);
    const section = [
      `Scene ${index + 1} (${start.toFixed(1)}–${(start + scene.duration).toFixed(1)}s): ${scene.title}`,
      concise(scene.visual, 320) ? `Visual: ${concise(scene.visual, 320)}` : "",
      concise(scene.narration, 320) ? `Narration: ${concise(scene.narration, 320)}` : "",
      concise(scene.visualContext, 320) ? `Saved visual direction: ${concise(scene.visualContext, 320)}` : "",
      ...continuationNotes,
    ].filter(Boolean).join("\n");
    start += scene.duration;
    return section;
  }).join("\n\n");
  const script = concise(project.workflow?.script, 1600);
  return [`Timeline: ${project.name}`, `Duration: ${scenes.reduce((sum, scene) => sum + scene.duration, 0).toFixed(1)} seconds`, script ? `Video script: ${script}` : "", timeline, allVoiceover.length ? `Full voice transcripts:\n${allVoiceover.join("\n\n")}` : ""].filter(Boolean).join("\n\n").slice(0, 6000 + allVoiceover.reduce((length, item) => length + item.length, 0));
}

function conceptsFrom(text: string) {
  const starts = [...text.matchAll(/^\s*(?:OPTION|CONCEPT)\s*[1-9]\s*[:—-].*$/gim)];
  return starts.map((match, index) => text.slice(match.index, starts[index + 1]?.index ?? text.length).trim());
}

export function BgmPromptBuilder({ project }: { project: Project }) {
  const timelineDuration = project.workflow?.scenes.reduce((sum, scene) => sum + scene.duration, 0) ?? project.settings.duration;
  const key = `framescript.bgm-prompt.v1.${project.name}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } })();
  const currentContext = timelineAudioContext(project);
  const savedSummary = typeof saved.summary === "string" ? saved.summary : "";
  const isOldOversizedSummary = savedSummary.length > 80_000 || savedSummary.includes("No visual description supplied") || savedSummary.includes('"fullScript"') || savedSummary.includes("identityGuide");
  const [summary, setSummary] = useState<string>(savedSummary && !isOldOversizedSummary ? savedSummary : currentContext);
  const [constraints, setConstraints] = useState<string>(saved.constraints || "Instrumental only. No vocals or lyrics. Keep the music supportive under narration.");
  const [response, setResponse] = useState<string>(saved.response || "");
  const [selected, setSelected] = useState<number>(saved.selected ?? 0);
  const [copied, setCopied] = useState("");
  const options = useMemo(() => conceptsFrom(response), [response]);
  const allVoiceover = voiceoverContext(project);
  const needsSceneNotes = !project.workflow?.scenes.some((scene) => scene.visual.trim() || scene.narration.trim() || scene.visualContext?.trim() || scene.visualContinuations?.some((segment) => segment.context?.trim())) && !concise(project.workflow?.script, 300) && allVoiceover.length === 0;
  const persist = (patch: Record<string, unknown>) => {
    try { localStorage.setItem(key, JSON.stringify({ summary, constraints, response, selected, ...patch })); } catch {}
  };
  const brief = `Create exactly three distinct concepts for one continuous background music track covering this entire video timeline. Use only the scene sequence, time ranges, written visual notes, and voiceover transcripts below to shape one coherent musical arc; do not create separate tracks per scene. Do not invent events. Return options in this exact format, each beginning with OPTION 1 — [short title] (then OPTION 2 and OPTION 3):\nConcept: ...\nStyle and mood: ...\nInstrumentation and sound: ...\nTempo / energy arc: ...\nHow the music evolves across the timeline: ...\nEnding: ...\nAvoid: ...\n\nFULL TIMELINE NOTES AND TRANSCRIPTS\n${summary}\n\nCONSTRAINTS\n${constraints}`;
  const finalPrompt = options[selected] ? `Compose one continuous ${timelineDuration.toFixed(1)}-second instrumental background music track for the full video. Follow the selected concept while respecting the scene order, approximate time ranges, and constraints below. Make transitions musically smooth, keep narration intelligible, and do not add vocals, lyrics, or sound effects unless explicitly requested.\n\nSELECTED CONCEPT\n${options[selected]}\n\nFULL TIMELINE\n${summary}\n\nCONSTRAINTS\n${constraints}` : "";
  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); window.setTimeout(() => setCopied(""), 1800); }
    catch { setCopied("Clipboard unavailable"); }
  };
  return <section className="prompt-form-card bgm-builder" aria-labelledby="bgm-builder-heading">
    <header className="bgm-heading">
      <div><span className="bgm-eyebrow">MUSIC WORKFLOW</span><h2 id="bgm-builder-heading"><Music size={18} aria-hidden="true" /> Full-timeline BGM</h2>
        <p>Shape one continuous score around the full sequence, then take a finished prompt to your music model.</p></div>
      <span className="bgm-duration">{timelineDuration.toFixed(1)} sec</span>
    </header>

    <section className="bgm-step" aria-labelledby="bgm-context-title">
      <div className="bgm-step-title"><span>1</span><div><h3 id="bgm-context-title">Review the timeline</h3><p>Scene context helps the music follow the story.</p></div>
        <button type="button" className="bgm-text-button" onClick={() => { setSummary(currentContext); persist({ summary: currentContext }); }}>Refresh</button>
      </div>
      {allVoiceover.length > 0 && <p className="bgm-source-note">All {allVoiceover.length} voice transcript{allVoiceover.length === 1 ? "" : "s"} are included verbatim with timeline timing.</p>}
      {needsSceneNotes && <p className="bgm-context-hint">No written scene notes or voice transcript are saved. Add a short summary of the key visual events to guide the music concepts.</p>}
      <label className="field"><span className="bgm-field-label">Timeline summary</span><textarea rows={5} value={summary} onChange={(e) => { setSummary(e.target.value); persist({ summary: e.target.value }); }} placeholder="Describe the key visuals, transitions, and emotional turns across the complete timeline." /></label>
    </section>

    <section className="bgm-step" aria-labelledby="bgm-constraints-title">
      <div className="bgm-step-title"><span>2</span><div><h3 id="bgm-constraints-title">Set the music direction</h3><p>Adjust these notes to guide all three concepts.</p></div></div>
      <label className="field"><span className="bgm-field-label">Sound and usage notes</span><textarea rows={3} value={constraints} onChange={(e) => { setConstraints(e.target.value); persist({ constraints: e.target.value }); }} placeholder="Mood, style, instruments, vocals, intensity, or music-generation limits" /></label>
    </section>

    <section className="bgm-step" aria-labelledby="bgm-concepts-title">
      <div className="bgm-step-title"><span>3</span><div><h3 id="bgm-concepts-title">Explore music concepts</h3><p>Copy the brief to a chat model, then paste its three options here.</p></div></div>
      <button type="button" className="bgm-primary-button" onClick={() => void copy(brief, "Concept brief copied")}><Clipboard size={16} aria-hidden="true" /> Copy concept brief</button>
      <label className="field"><span className="bgm-field-label">Paste the model’s response</span><textarea rows={5} value={response} onChange={(e) => { setResponse(e.target.value); setSelected(0); persist({ response: e.target.value, selected: 0 }); }} placeholder={'OPTION 1 — ...\nOPTION 2 — ...\nOPTION 3 — ...'} /></label>
      {options.length > 0 && <fieldset className="bgm-options"><legend>Choose a concept</legend>{options.map((option, index) => {
        const title = option.split("\n")[0].replace(/^\s*(?:OPTION|CONCEPT)\s*[1-9]\s*[:—-]\s*/i, "");
        const excerpt = option.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();
        return <label className={`bgm-option${selected === index ? " is-selected" : ""}`} key={index}><input type="radio" name="bgm-concept" checked={selected === index} onChange={() => { setSelected(index); persist({ selected: index }); }} /><span><strong>{title || `Option ${index + 1}`}</strong><small>{excerpt || option}</small></span></label>;
      })}</fieldset>}
    </section>

    {finalPrompt && <section className="bgm-step bgm-final" aria-labelledby="bgm-final-title"><div className="bgm-step-title"><span>4</span><div><h3 id="bgm-final-title">Your final music prompt</h3><p>Use this with your music-generation model.</p></div></div><textarea aria-label="Final music-generation prompt" rows={6} value={finalPrompt} readOnly /><button type="button" className="bgm-primary-button" onClick={() => void copy(finalPrompt, "Final prompt copied")}><WandSparkles size={16} aria-hidden="true" /> Copy final prompt</button></section>}
    <span className="bgm-copy-status" role="status" aria-live="polite">{copied}</span>
  </section>;
}
