import { useMemo, useState } from "react";
import { AudioLines, Clipboard, WandSparkles } from "lucide-react";
import type { Project } from "../shared/project";
import { timelineAudioContext } from "./BgmPromptBuilder";

function conceptsFrom(text: string) {
  const starts = [...text.matchAll(/^\s*(?:OPTION|CONCEPT)\s*[1-9]\s*[:—-].*$/gim)];
  return starts.map((match, index) => text.slice(match.index, starts[index + 1]?.index ?? text.length).trim());
}

export function SfxPromptBuilder({ project }: { project: Project }) {
  const duration = project.workflow?.scenes.reduce((sum, scene) => sum + scene.duration, 0) ?? project.settings.duration;
  const timeline = timelineAudioContext(project);
  const key = `framescript.sfx-prompt.v1.${project.name}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } })();
  const savedSummary = typeof saved.summary === "string" ? saved.summary : "";
  const oldSummary = savedSummary.length > 80_000 || savedSummary.includes("No visual description supplied") || savedSummary.includes('"fullScript"') || savedSummary.includes("identityGuide");
  const [summary, setSummary] = useState<string>(savedSummary && !oldSummary ? savedSummary : timeline);
  const [constraints, setConstraints] = useState<string>(saved.constraints || "Use sound effects only. No music, speech, or lyrics. Keep effects purposeful and leave pauses between important moments.");
  const [response, setResponse] = useState<string>(saved.response || "");
  const [selected, setSelected] = useState<number>(saved.selected ?? 0);
  const [copied, setCopied] = useState("");
  const options = useMemo(() => conceptsFrom(response), [response]);
  const persist = (patch: Record<string, unknown>) => {
    try { localStorage.setItem(key, JSON.stringify({ summary, constraints, response, selected, ...patch })); } catch {}
  };
  const brief = `Create exactly three distinct sound-effects concepts for the full video timeline below. Use the scene order, time ranges, written visuals, and complete voiceover transcripts to propose appropriate sound cues at relevant moments. Do not create music or duplicate speech. Do not invent events. Keep effects purposeful, timed to visible actions or transitions, and leave space where nothing needs a sound. For each option, return a short overall sound direction followed by a concise cue list with approximate timeline timestamps. Begin each option with OPTION 1 — [short title], then OPTION 2 and OPTION 3.\n\nFULL TIMELINE NOTES AND TRANSCRIPTS\n${summary}\n\nCONSTRAINTS\n${constraints}`;
  const finalPrompt = options[selected] ? `Create a full-timeline sound-effects track lasting ${duration.toFixed(1)} seconds. Follow the selected sound design and cue timing. Use only effects that support events shown or described; do not add music, speech, lyrics, or unsupported events. Leave quiet moments where the scene does not need an effect.\n\nSELECTED CONCEPT\n${options[selected]}\n\nFULL TIMELINE NOTES AND TRANSCRIPTS\n${summary}\n\nCONSTRAINTS\n${constraints}` : "";
  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); window.setTimeout(() => setCopied(""), 1800); }
    catch { setCopied("Clipboard unavailable"); }
  };
  return <section className="prompt-form-card bgm-builder" aria-labelledby="sfx-builder-heading">
    <header className="bgm-heading"><div><span className="bgm-eyebrow">SOUND EFFECTS WORKFLOW</span><h2 id="sfx-builder-heading"><AudioLines size={18} aria-hidden="true" /> Full-timeline SFX</h2><p>Plan purposeful sound cues across the complete timeline.</p></div><span className="bgm-duration">{duration.toFixed(1)} sec</span></header>
    <section className="bgm-step" aria-labelledby="sfx-context-title"><div className="bgm-step-title"><span>1</span><div><h3 id="sfx-context-title">Review the timeline</h3><p>Scene notes and transcripts guide cue timing.</p></div><button type="button" className="bgm-text-button" onClick={() => { setSummary(timeline); persist({ summary: timeline }); }}>Refresh</button></div>
      <label className="field"><span className="bgm-field-label">Timeline summary</span><textarea rows={5} value={summary} onChange={(e) => { setSummary(e.target.value); persist({ summary: e.target.value }); }} placeholder="Add key events or visual details that should guide sound cues." /></label>
    </section>
    <section className="bgm-step" aria-labelledby="sfx-direction-title"><div className="bgm-step-title"><span>2</span><div><h3 id="sfx-direction-title">Set the sound direction</h3><p>Choose how noticeable or stylized the effects should be.</p></div></div>
      <label className="field"><span className="bgm-field-label">Sound and usage notes</span><textarea rows={3} value={constraints} onChange={(e) => { setConstraints(e.target.value); persist({ constraints: e.target.value }); }} placeholder="Style, intensity, realism, effect density, or restrictions" /></label>
    </section>
    <section className="bgm-step" aria-labelledby="sfx-concepts-title"><div className="bgm-step-title"><span>3</span><div><h3 id="sfx-concepts-title">Explore sound concepts</h3><p>Copy the brief to a chat model, then paste its options here.</p></div></div>
      <button type="button" className="bgm-primary-button" onClick={() => void copy(brief, "SFX concept brief copied")}><Clipboard size={16} aria-hidden="true" /> Copy SFX concept brief</button>
      <label className="field"><span className="bgm-field-label">Paste the model’s response</span><textarea rows={5} value={response} onChange={(e) => { setResponse(e.target.value); setSelected(0); persist({ response: e.target.value, selected: 0 }); }} placeholder={'OPTION 1 — ...\nOPTION 2 — ...\nOPTION 3 — ...'} /></label>
      {options.length > 0 && <fieldset className="bgm-options"><legend>Choose a sound concept</legend>{options.map((option, index) => { const title = option.split("\n")[0].replace(/^\s*(?:OPTION|CONCEPT)\s*[1-9]\s*[:—-]\s*/i, ""); const excerpt = option.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim(); return <label className={`bgm-option${selected === index ? " is-selected" : ""}`} key={index}><input type="radio" name="sfx-concept" checked={selected === index} onChange={() => { setSelected(index); persist({ selected: index }); }} /><span><strong>{title || `Option ${index + 1}`}</strong><small>{excerpt || option}</small></span></label>; })}</fieldset>}
    </section>
    {finalPrompt && <section className="bgm-step bgm-final" aria-labelledby="sfx-final-title"><div className="bgm-step-title"><span>4</span><div><h3 id="sfx-final-title">Your final SFX prompt</h3><p>Use this with your sound-effects generation model.</p></div></div><textarea aria-label="Final sound-effects prompt" rows={6} value={finalPrompt} readOnly /><button type="button" className="bgm-primary-button" onClick={() => void copy(finalPrompt, "Final SFX prompt copied")}><WandSparkles size={16} aria-hidden="true" /> Copy final prompt</button></section>}
    <span className="bgm-copy-status" role="status" aria-live="polite">{copied}</span>
  </section>;
}
