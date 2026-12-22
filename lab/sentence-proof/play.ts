// A play as a person has it: keys in, the screen out (src/prove.ts Player), kept as a trace of where
// each named thing was on each frame, what the numbers read, and which end was shown.
import { Player } from '../../src/prove.ts';
import type { Game } from '../../src/prove.ts';
import { css } from '../../src/screen.ts';
import type { Item, Screen } from '../../src/screen.ts';
import type { Handed, KeyAct } from './table.ts';

export const VIEW = { width: 960, height: 540 };
export interface Spot { id: number; x: number; y: number; w: number; h: number }
export interface Frame { ms: number; things: Map<string, Spot[]>; n: Record<string, number>; end?: string }
export interface Trace { name: string; frames: Frame[]; keys: KeyAct[]; errors: string[]; hash: string; copies: number; field: Spot; end?: string; endMs?: number }

/** As src/screen.ts numbers a picture file. */
const pictureOf = (p: string): number => { let h = 0x811c9dc5; for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p.charCodeAt(i), 0x01000193); return h >>> 0; };
const pattern = (s: string): RegExp => new RegExp(s.split('{n}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(-?\\d+(?:\\.\\d+)?)'));

/** The row that shows each picture with its name: copies of the things, not the things. An item with the word right under or beside it. */
function legend(h: Handed, s: Screen): Set<number> {
  const out = new Set<number>(), words = new Map(h.look.filter((l) => l.word).map((l) => [l.word!, l]));
  for (const t of s.items) if (t.kind === 'text' && words.has(t.text!.trim())) {
    let best: Item | undefined, d = Infinity;
    for (const i of s.items) if (i.kind !== 'text' && i.w < 80) { const x = Math.hypot(i.x + i.w / 2 - t.x - t.w / 2, i.y + i.h / 2 - t.y - t.h / 2); if (x < d && x < 60) { d = x; best = i; } }
    if (best) out.add(best.id);
  }
  return out;
}
export class Reader {
  copies: Set<number> | undefined;
  private h: Handed;
  private byPicture: Map<number, string>;
  private byColour: Handed['look'];
  private counts: [string, RegExp][];
  private ends: [string, string][];
  constructor(h: Handed) {
    this.h = h;
    this.byPicture = new Map(h.look.filter((l) => l.image).map((l) => [pictureOf(l.image!), l.id]));
    this.byColour = h.look.filter((l) => !l.image && l.color);
    this.counts = Object.entries(h.says.counts).map(([k, s]) => [k, pattern(s)]);
    this.ends = Object.entries(h.says.ends);
  }
  /** Where the game goes on: the one large plain area drawn under the things when there is one (numbers and help beside it), else the whole screen. */
  field(s: Screen): Spot {
    const big = s.items.filter((i) => i.kind !== 'text' && i.depth === undefined && !i.pinned && this.name(i) === undefined && i.w * i.h > 0.3 * s.width * s.height && i.w <= s.width && i.h <= s.height).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    return big ? { id: big.id, x: big.x, y: big.y, w: big.w, h: big.h } : { id: 0, x: 0, y: 0, w: s.width, h: s.height };
  }
  /** Which thing an item is, by its look alone. */
  name(i: Item): string | undefined {
    return i.picture !== undefined ? this.byPicture.get(i.picture) : this.byColour.find((l) => css(l.color!) === i.color && (!l.kind || l.kind === i.kind))?.id;
  }
  /** Which end the words on the screen say, if any. */
  ended(s: Screen): string | undefined {
    let end: string | undefined;
    for (const it of s.items) if (it.kind === 'text' && it.x < s.width && it.y < s.height && it.x + it.w > 0 && it.y + it.h > 0) for (const [k, t] of this.ends) { const m = t.includes('{n}') ? pattern(t).exec(it.text!) : it.text!.includes(t); if (m) end = Array.isArray(m) ? `${k} ${m[1]}` : k; }
    return end;
  }
  frame(ms: number, s: Screen): Frame {
    const f: Frame = { ms, things: new Map(), n: {}, end: this.ended(s) };
    this.copies ??= legend(this.h, s);
    for (const it of s.items) {
      if (it.x >= s.width || it.y >= s.height || it.x + it.w <= 0 || it.y + it.h <= 0) continue;
      if (it.kind === 'text') {
        for (const [k, re] of this.counts) { const m = re.exec(it.text!); if (m) f.n[k] = +m[1]; }
        continue;
      }
      const n = this.copies.has(it.id) ? undefined : this.name(it);
      if (n === undefined) continue;
      const spot = { id: it.id, x: it.x, y: it.y, w: it.w, h: it.h }, l = f.things.get(n);
      if (l) l.push(spot); else f.things.set(n, [spot]);
    }
    return f;
  }
}

/** One play as it was drawn, before anyone has named what is in it. */
export interface Film { name: string; shots: { ms: number; s: Screen }[]; keys: KeyAct[]; errors: string[]; hash: string }

/** Plays the keys and keeps every screen, to the end shown (as `h` says it reads) or `most` seconds. */
export function film(game: Game, h: Handed, name: string, keys: KeyAct[], most: number): Film {
  const p = Player.open(game, VIEW), r = new Reader(h), out: Film = { name, shots: [], keys, errors: [], hash: '' };
  let n = 0, ended = false;
  try {
    while (p.ms < most * 1000) {
      while (n < keys.length && keys[n].ms <= p.ms + 1e-6) { const k = keys[n++]; if (k.down) p.keyDown(k.key); else p.keyUp(k.key); }
      p.frame();
      const s = p.screen().raw;
      out.shots.push({ ms: p.ms, s });
      if (!ended && r.ended(s)) { ended = true; most = Math.min(most, p.ms / 1000 + 0.6); }
    }
  } catch (e) { out.errors.push((e as Error).message.split('\n')[0]); }
  out.errors.push(...p.errors);
  out.hash = p.evidence().end.hash;
  p.dispose();
  return out;
}
/** What a table's own names make of a film: two tables can read one play. */
export function trace(f: Film, h: Handed): Trace {
  const r = new Reader(h), out: Trace = { name: f.name, frames: [], keys: f.keys, errors: f.errors, hash: f.hash, copies: 0, field: { id: 0, x: 0, y: 0, w: VIEW.width, h: VIEW.height } };
  for (const { ms, s } of f.shots) {
    const x = r.frame(ms, s);
    if (!out.frames.length) out.field = r.field(s);
    out.frames.push(x);
    if (x.end && !out.end) { out.end = x.end; out.endMs = ms; }
  }
  out.copies = r.copies?.size ?? 0;
  return out;
}
export const play = (game: Game, h: Handed, name: string, keys: KeyAct[], most: number): Trace => trace(film(game, h, name, keys, most), h);
