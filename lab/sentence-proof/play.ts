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
export interface Trace { name: string; frames: Frame[]; keys: KeyAct[]; errors: string[]; hash: string; end?: string; endMs?: number }

/** As src/screen.ts numbers a picture file. */
const pictureOf = (p: string): number => { let h = 0x811c9dc5; for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p.charCodeAt(i), 0x01000193); return h >>> 0; };
const pattern = (s: string): RegExp => new RegExp(s.split('{n}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(-?\\d+(?:\\.\\d+)?)'));

export class Reader {
  private byPicture: Map<number, string>;
  private byColour: Handed['look'];
  private counts: [string, RegExp][];
  private ends: [string, string][];
  constructor(h: Handed) {
    this.byPicture = new Map(h.look.filter((l) => l.image).map((l) => [pictureOf(l.image!), l.id]));
    this.byColour = h.look.filter((l) => !l.image && l.color);
    this.counts = Object.entries(h.says.counts).map(([k, s]) => [k, pattern(s)]);
    this.ends = Object.entries(h.says.ends);
  }
  /** Which thing an item is, by its look alone. */
  name(i: Item): string | undefined {
    return i.picture !== undefined ? this.byPicture.get(i.picture) : this.byColour.find((l) => css(l.color!) === i.color && (!l.kind || l.kind === i.kind))?.id;
  }
  frame(ms: number, s: Screen): Frame {
    const f: Frame = { ms, things: new Map(), n: {} };
    for (const it of s.items) {
      if (it.x >= s.width || it.y >= s.height || it.x + it.w <= 0 || it.y + it.h <= 0) continue;
      if (it.kind === 'text') {
        for (const [k, re] of this.counts) { const m = re.exec(it.text!); if (m) f.n[k] = +m[1]; }
        for (const [k, t] of this.ends) if (it.text!.includes(t)) f.end = k;
        continue;
      }
      const n = this.name(it);
      if (n === undefined) continue;
      const spot = { id: it.id, x: it.x, y: it.y, w: it.w, h: it.h }, l = f.things.get(n);
      if (l) l.push(spot); else f.things.set(n, [spot]);
    }
    return f;
  }
}

/** Plays the keys and keeps what was on the screen, to the end shown or `most` seconds. */
export function play(game: Game, h: Handed, name: string, keys: KeyAct[], most: number): Trace {
  const p = Player.open(game, VIEW), r = new Reader(h), out: Trace = { name, frames: [], keys, errors: [], hash: '' };
  let n = 0;
  try {
    while (p.ms < most * 1000) {
      while (n < keys.length && keys[n].ms <= p.ms + 1e-6) { const k = keys[n++]; if (k.down) p.keyDown(k.key); else p.keyUp(k.key); }
      p.frame();
      const f = r.frame(p.ms, p.screen().raw);
      out.frames.push(f);
      if (f.end && !out.end) { out.end = f.end; out.endMs = p.ms; most = Math.min(most, p.ms / 1000 + 0.6); }
    }
  } catch (e) { out.errors.push((e as Error).message.split('\n')[0]); }
  out.errors.push(...p.errors);
  out.hash = p.evidence().end.hash;
  p.dispose();
  return out;
}
