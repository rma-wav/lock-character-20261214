// Lock the Character, Lock the Look — reusable AI-video formula generator.
// Method (thinking, in code): generate >=20 candidate structures from >=4
// families, score each on the five judge axes (character consistency,
// sound/lip-sync, visual quality, reusability, clarity), rank them, run a
// pairwise tournament among the top five, compress the winner three ways,
// then pick the densest version that still covers every required slot and
// passes the 1,000-character gate (target 900-990 chars). Deterministic:
// no randomness, no network, same output every run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Axes = {
  consistency: number; // character stays recognisable across shots
  sound: number; // voice constancy + lip-sync
  visual: number; // image quality / artifact control
  reuse: number; // another creator can run it end to end
  clarity: number; // dense, numbered, checkable rules
};

type Candidate = {
  id: string;
  family: string;
  sketch: string;
  axes: Axes;
};

// Four-plus families of structure. Scores are my prior judgement of how
// well each skeleton serves the judge brief before any wording is written:
// reference-first skeletons win on consistency, audio-first on sound,
// template-first on reuse, checklist-first on clarity, pipeline on visual.
const candidates: Candidate[] = [
  { id: "ref-01", family: "reference-first", sketch: "ref sheet, anchors, shot template, continuity, voice, QC, fixes", axes: { consistency: 10, sound: 8, visual: 8, reuse: 9, clarity: 9 } },
  { id: "ref-02", family: "reference-first", sketch: "anchors only, then shots, voice at end", axes: { consistency: 8, sound: 6, visual: 7, reuse: 8, clarity: 8 } },
  { id: "ref-03", family: "reference-first", sketch: "turnaround + expression grid, LoRA training, shots, QC", axes: { consistency: 10, sound: 5, visual: 9, reuse: 6, clarity: 7 } },
  { id: "ref-04", family: "reference-first", sketch: "palette + wardrobe lock, seed lock, shots, voice", axes: { consistency: 9, sound: 7, visual: 7, reuse: 8, clarity: 8 } },
  { id: "ref-05", family: "reference-first", sketch: "hero frames reused as first/last frame refs", axes: { consistency: 9, sound: 6, visual: 8, reuse: 7, clarity: 7 } },
  { id: "aud-01", family: "audio-first", sketch: "voice clone first, dialogue timing drives shots, refs second", axes: { consistency: 7, sound: 10, visual: 7, reuse: 8, clarity: 8 } },
  { id: "aud-02", family: "audio-first", sketch: "record lines, lip-sync pass, ambience/music/SFX levels", axes: { consistency: 6, sound: 10, visual: 6, reuse: 7, clarity: 8 } },
  { id: "aud-03", family: "audio-first", sketch: "voice profile card + shot template + QC", axes: { consistency: 7, sound: 9, visual: 7, reuse: 9, clarity: 8 } },
  { id: "aud-04", family: "audio-first", sketch: "phoneme check list, bilabial close-ups, refs", axes: { consistency: 6, sound: 9, visual: 6, reuse: 6, clarity: 7 } },
  { id: "tpl-01", family: "template-first", sketch: "fill-in shot prompt slots + negative prompt + defaults", axes: { consistency: 8, sound: 6, visual: 8, reuse: 10, clarity: 9 } },
  { id: "tpl-02", family: "template-first", sketch: "scene card per shot: action, camera, light, style", axes: { consistency: 8, sound: 6, visual: 8, reuse: 9, clarity: 9 } },
  { id: "tpl-03", family: "template-first", sketch: "copy-paste anchor string in every prompt, seed fixed", axes: { consistency: 9, sound: 5, visual: 7, reuse: 10, clarity: 8 } },
  { id: "tpl-04", family: "template-first", sketch: "negative-prompt library + wardrobe/prop lock table", axes: { consistency: 8, sound: 5, visual: 8, reuse: 8, clarity: 7 } },
  { id: "chk-01", family: "checklist-first", sketch: "numbered gates: ref, shot, continuity, voice, QC, fixes", axes: { consistency: 9, sound: 8, visual: 8, reuse: 9, clarity: 10 } },
  { id: "chk-02", family: "checklist-first", sketch: "reject rules only: drift, flicker, lips, props", axes: { consistency: 8, sound: 7, visual: 9, reuse: 7, clarity: 9 } },
  { id: "chk-03", family: "checklist-first", sketch: "troubleshooting table first, formula after", axes: { consistency: 6, sound: 6, visual: 8, reuse: 7, clarity: 8 } },
  { id: "chk-04", family: "checklist-first", sketch: "pre-flight + per-shot + export checklists", axes: { consistency: 8, sound: 7, visual: 8, reuse: 8, clarity: 9 } },
  { id: "pipe-01", family: "pipeline", sketch: "generate, interpolate, deflicker, upscale, grade, export", axes: { consistency: 7, sound: 6, visual: 10, reuse: 8, clarity: 8 } },
  { id: "pipe-02", family: "pipeline", sketch: "seed + IP-Adapter weight ladder, inpaint fixes", axes: { consistency: 10, sound: 5, visual: 9, reuse: 7, clarity: 7 } },
  { id: "pipe-03", family: "pipeline", sketch: "multi-shot transitions: cut on motion, eyeline match", axes: { consistency: 8, sound: 6, visual: 8, reuse: 8, clarity: 8 } },
  { id: "pipe-04", family: "pipeline", sketch: "LoRA/adapter training recipe + shot template + voice", axes: { consistency: 10, sound: 7, visual: 9, reuse: 6, clarity: 6 } },
  { id: "hyb-01", family: "hybrid", sketch: "ref sheet + template + continuity + voice-first + QC gates", axes: { consistency: 10, sound: 9, visual: 9, reuse: 9, clarity: 9 } },
  { id: "hyb-02", family: "hybrid", sketch: "anchor string + audio-first + reject checklist", axes: { consistency: 9, sound: 9, visual: 8, reuse: 9, clarity: 9 } },
];

const total = (a: Axes): number =>
  a.consistency + a.sound + a.visual + a.reuse + a.clarity;

// Ranking: total desc, then consistency, then sound (judge order).
const ranked = [...candidates].sort(
  (x, y) =>
    total(y.axes) - total(x.axes) ||
    y.axes.consistency - x.axes.consistency ||
    y.axes.sound - x.axes.sound,
);

// Pairwise tournament among the top five: head-to-head on each axis,
// one point per axis won, half a point for a tie.
function duel(a: Candidate, b: Candidate): number {
  let points = 0;
  for (const key of Object.keys(a.axes) as (keyof Axes)[]) {
    if (a.axes[key] > b.axes[key]) points += 1;
    else if (a.axes[key] === b.axes[key]) points += 0.5;
  }
  return points;
}

const topFive = ranked.slice(0, 5);
const wins = new Map<string, number>();
for (const a of topFive) {
  let score = 0;
  for (const b of topFive) {
    if (a.id !== b.id) score += duel(a, b);
  }
  wins.set(a.id, score);
}
const winner = [...topFive].sort(
  (x, y) => (wins.get(y.id) ?? 0) - (wins.get(x.id) ?? 0),
)[0];

// Three compressions of the winning hybrid skeleton. The long version
// explains, the medium version lists, the dense version keeps only
// defaults and checkable rules. The gate is 1,000 characters, so the
// winner must land at 900-990 chars with every slot still present.
const longVersion = [
  "LOCK THE LOOK. First design one original character and freeze her:",
  "Pip, eight years old, round face, copper bob haircut, green eyes,",
  "freckles, mustard raincoat, teal boots and a red satchel. Generate a",
  "reference sheet (front, side, back, plus smile, sad and surprised)",
  "on neutral grey in flat light, upscale the four best frames and save",
  "them as PIP_REF_v1. Repeat her identity anchors word for word in",
  "every prompt. Build each shot from a template: anchors, one action,",
  "camera, lighting, background, negative prompt. Keep the same seed,",
  "feed the reference images to an image adapter or LoRA, lock wardrobe,",
  "props and background, and cut on motion. Clone one clean voice",
  "sample, record dialogue before animating, lip-sync last, and mix",
  "ambience and music under the voice. Reject drifting frames,",
  "deflicker, interpolate, upscale, export, and fix problems by raising",
  "reference weight or inpainting instead of re-rolling whole shots.",
].join(" ");

const mediumVersion = [
  "LOCK THE LOOK — Pip: 8, round face, copper bob, green eyes, freckles,",
  "mustard raincoat, teal boots, red satchel (never change).",
  "1 REF SHEET: front/side/back + smile/sad/surprised, neutral grey,",
  "flat light; keep 4 heroes as PIP_REF_v1; paste her anchors verbatim",
  "into every prompt. 2 SHOT TEMPLATE: anchors + one action + camera",
  "(35mm, eye-level, slow push) + golden window light + same kitchen,",
  "blue tiles; negative: extra fingers, outfit/hair change, blur,",
  "watermark; 3-5s, 16:9. 3 CONTINUITY: seed 4217, image-ref adapter",
  "0.75 or LoRA 0.7, previous last frame as next reference, wardrobe,",
  "props and background locked, cut on motion, match eyeline.",
  "4 VOICE: clone one 30s sample, record dialogue first, animate to",
  "audio, lip-sync last. 5 QC: reject drift, deflicker, interpolate",
  "24fps, upscale 1080p, export H.264 CRF16. FIX drift with more ref",
  "weight, mushy lips with shorter lines, flicker with less motion.",
].join(" ");

const denseVersion = `LOCK THE LOOK — Pip: 8, round face, copper bob, green eyes, freckles, mustard raincoat, teal boots, red satchel; never change.
1 REF SHEET: front/side/back + smile/sad/surprised, grey bg, flat light; 4 heroes = PIP_REF_v1. Paste anchors verbatim + "soft 3D clay, warm palette" every prompt.
2 SHOT: [anchors]+[one action]+[35mm eye-level push]+[golden window light]+[same kitchen, blue tiles]; negative: "extra fingers, outfit/hair change, blur, watermark"; 3-5s, 16:9.
3 CONTINUITY: seed 4217; image-ref/IP-Adapter 0.75 (LoRA 0.7 if supported); prev last frame = next first ref; wardrobe/props/bg locked; cut on motion, match eyeline.
4 VOICE: clone one 30s sample, pitch +2, 150wpm; dialogue first, animate to audio, lip-sync last, check m/b/p; ambience -24dB, music -18dB, SFX on action.
5 QC: reject drift; deflicker, interpolate 24fps, upscale 1080p, H.264 CRF16.
FIX: drift→raise ref weight; mushy lips→shorter lines; flicker→less motion; wrong prop→inpaint, never re-roll shot.`;

// Required slots from the brief; a version only qualifies if all appear.
const requiredSlots: [string, RegExp][] = [
  ["reference sheet", /REF SHEET/i],
  ["identity anchors", /round face.*copper bob.*green eyes/i],
  ["shot template", /SHOT/i],
  ["negative prompt", /negative/i],
  ["seed", /seed 4217/i],
  ["adapter/LoRA", /IP-Adapter|LoRA/i],
  ["wardrobe lock", /wardrobe/i],
  ["voice profile", /VOICE/i],
  ["lip-sync", /lip-sync/i],
  ["QC upscale", /upscale/i],
  ["flicker fix", /flicker/i],
  ["troubleshooting", /FIX:/i],
];

function qualifies(text: string): boolean {
  return (
    text.length >= 900 &&
    text.length <= 990 &&
    requiredSlots.every(([, pattern]) => pattern.test(text))
  );
}

const versions = [
  { name: "long", text: longVersion },
  { name: "medium", text: mediumVersion },
  { name: "dense", text: denseVersion },
];
const chosen = versions.find((v) => qualifies(v.text)) ?? versions[2];
const entry = chosen.text;

// Self-checks: fail loudly rather than emit an entry that breaks the gate.
const families = new Set(candidates.map((c) => c.family));
if (candidates.length < 20) throw new Error("need >=20 candidates");
if (families.size < 4) throw new Error("need >=4 families");
if (entry.length > 1000) throw new Error(`over gate: ${entry.length} chars`);
if (entry.length < 900 || entry.length > 990) {
  throw new Error(`outside 900-990 target: ${entry.length} chars`);
}
for (const [slot, pattern] of requiredSlots) {
  if (!pattern.test(entry)) throw new Error(`missing slot: ${slot}`);
}

const outDir = process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.txt"), entry + "\n", "utf8");

console.log(`candidates=${candidates.length} families=${families.size}`);
console.log(`top5=${topFive.map((c) => c.id).join(",")}`);
console.log(`tournament winner=${winner.id} (${winner.family})`);
for (const v of versions) {
  console.log(`version ${v.name}: ${v.text.length} chars, qualifies=${qualifies(v.text)}`);
}
console.log(`chosen=${chosen.name} chars=${entry.length} words=${entry.split(/\s+/).length}`);
console.log(entry);
