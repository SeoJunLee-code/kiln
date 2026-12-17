// The timing of a devlog video: when each scene and each spoken sentence starts, worked
// out from the length of the narration, and the subtitle and chapter files made from it.
// Pure functions, no browser or TTS: tests/video.test.ts checks them.

export type Lang = 'en' | 'ko';

export interface Scene {
  /** What is drawn: { kind: 'title' | 'stat' | 'bars' | ..., ...fields } (see stage.js). */
  visual: Record<string, unknown> & { kind: string };
  /** The narration, one sentence per entry, in each language. Lists must be the same length. */
  say: Partial<Record<Lang, string[]>>;
  /** A YouTube chapter title starting at this scene. */
  chapter?: string;
  /** Seconds of quiet after the last sentence (default 0.5). */
  pad?: number;
  /** Shortest the scene may be, in seconds (default 2). */
  min?: number;
}

export interface Footage {
  scene: string;
  input?: string;
  from?: number;
  ticks: number;
  /** Ticks per video frame (default 2: a 60 Hz game at 30 fps). */
  every?: number;
  width?: number;
  height?: number;
}

export interface Episode {
  id: string;
  title: Partial<Record<Lang, string>>;
  /** wide 1920x1080 (YouTube), tall 1080x1920 (Shorts), square 1080x1080 (X clip), card 1600x900 (one picture). */
  size: Size;
  fps?: number;
  /** The language spoken; the others are subtitles only. */
  lang: Lang;
  voice: { engine: string; voice?: string; speed?: number };
  /** Captions drawn into the picture, in this language (Shorts); null: subtitle files only. */
  burn?: Lang | null;
  tag?: string;
  corner?: string;
  footage?: Record<string, Footage>;
  /** The voice for each language the episode can be spoken in (make.ts --lang). */
  voices?: Partial<Record<Lang, { engine: string; voice?: string; speed?: number }>>;
  /** Text the TTS reads differently from how it is written, per spoken language, e.g. { "ko": { "Kiln": "킬른" } }. */
  respell?: Partial<Record<Lang, Record<string, string>>>;
  /** Text of a post to go with the video or picture, per language (X: 280 characters). */
  post?: Partial<Record<Lang, string>>;
  scenes: Scene[];
}

export type Size = 'wide' | 'tall' | 'square' | 'card';
export const SIZES: Record<Size, [number, number]> = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080], card: [1600, 900] };

/**
 * The length X counts for a post (limit 280): a link is 23 whatever its length, and a character
 * outside Latin and common punctuation (Hangul, CJK, emoji) counts 2, as twitter-text weighs them.
 */
export function postLength(text: string): number {
  const light = (c: number): boolean => c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247);
  return [...text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).normalize('NFC')].reduce((n, ch) => n + (light(ch.codePointAt(0)!) ? 1 : 2), 0);
}

export interface Cue { start: number; end: number; text: Partial<Record<Lang, string>> }
export interface Placed { index: number; start: number; end: number; cues: Cue[] }
export interface Timeline { scenes: Placed[]; length: number; lines: { id: string; text: string }[] }

/** Silence between two sentences of one scene, in seconds. */
export const GAP = 0.25;
/** Silence before the first sentence of a scene, so a cut does not clip the first word. */
export const LEAD = 0.3;

export const lineId = (scene: number, sentence: number): string => `s${String(scene).padStart(2, '0')}-${sentence}`;

/** The sentences the TTS must speak, with the respellings applied. */
export function narration(ep: Episode): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  ep.scenes.forEach((s, i) => {
    const said = s.say[ep.lang] ?? [];
    for (const [lang, list] of Object.entries(s.say)) {
      if (list && list.length !== said.length) throw new Error(`scene ${i}: ${lang} has ${list.length} sentences, ${ep.lang} has ${said.length}`);
    }
    said.forEach((text, j) => out.push({ id: lineId(i, j), text: respell(text, ep.respell?.[ep.lang]) }));
  });
  return out;
}

export function respell(text: string, map: Record<string, string> = {}): string {
  let t = text;
  // Edges are checked against Latin letters and digits only, so a Korean particle may follow
  // ('Kiln은') and a key may end in Hangul ('5분 18초,').
  for (const [from, to] of Object.entries(map)) t = t.replace(new RegExp(`(?<![A-Za-z0-9_])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'g'), to);
  return t;
}

/** Place every scene and sentence, given how long each spoken line is (seconds, by line id). */
export function place(ep: Episode, durations: Record<string, number>): Timeline {
  const scenes: Placed[] = [];
  let t = 0;
  ep.scenes.forEach((s, i) => {
    const said = s.say[ep.lang] ?? [];
    const cues: Cue[] = [];
    let at = t + (said.length ? LEAD : 0);
    said.forEach((_, j) => {
      const d = durations[lineId(i, j)];
      if (d === undefined) throw new Error(`no audio for ${lineId(i, j)}`);
      const text: Partial<Record<Lang, string>> = {};
      for (const [lang, list] of Object.entries(s.say)) if (list) text[lang as Lang] = list[j];
      cues.push({ start: at, end: at + d, text });
      at += d + GAP;
    });
    const spoken = said.length ? at - GAP : t;
    const end = Math.max(t + (s.min ?? 2), spoken + (s.pad ?? 0.5));
    scenes.push({ index: i, start: round(t), end: round(end), cues: cues.map((c) => ({ ...c, start: round(c.start), end: round(c.end) })) });
    t = end;
  });
  return { scenes, length: round(t), lines: narration(ep) };
}

const round = (x: number): number => Math.round(x * 1000) / 1000;

function stamp(sec: number, sep: string): string {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(ms % 1000).padStart(3, '0')}`;
}

/** SubRip subtitles in one language: a cue per sentence, at the time it is spoken. */
export function srt(tl: Timeline, lang: Lang): string {
  const cues = tl.scenes.flatMap((s) => s.cues).filter((c) => c.text[lang]);
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text[lang]}\n`).join('\n');
}

/** YouTube chapters (the first must be at 0:00, and YouTube wants three or more). */
export function chapters(ep: Episode, tl: Timeline): string {
  const lines: string[] = [];
  for (const p of tl.scenes) {
    const name = ep.scenes[p.index].chapter;
    if (!name) continue;
    const s = lines.length === 0 ? 0 : Math.floor(p.start);
    lines.push(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${name}`);
  }
  return lines.join('\n');
}

/** The scene showing at time t, and how far into it (seconds). */
export function at(tl: Timeline, t: number): { scene: Placed; local: number } {
  const scene = tl.scenes.find((s) => t < s.end) ?? tl.scenes[tl.scenes.length - 1];
  return { scene, local: t - scene.start };
}
