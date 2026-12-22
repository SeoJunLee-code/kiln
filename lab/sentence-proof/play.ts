// A play as a person has it: keys in, the screen out (src/prove.ts Player), kept as a trace of where
// each named thing was on each frame, what the numbers read, and which end was shown.
import { Player } from '../../src/prove.ts';
import type { Game } from '../../src/prove.ts';
import { css } from '../../src/screen.ts';
import type { Item, Screen } from '../../src/screen.ts';
import type { Handed, KeyAct } from './table.ts';

export const VIEW = { width: 960, height: 540 };
export interface Spot { id: number; x: number; y: number; w: number; h: number }
export interface Frame { ms: number; things: Map<string, Spot[]>; score?: number; lives?: number; time?: number; end?: 'win' | 'lose' }
export interface Trace { frames: Frame[]; errors: string[]; hash: string; ended?: 'win' | 'lose'; endMs?: number }

/** As src/screen.ts numbers a picture file. */
const pictureOf = (p: string): number => { let h = 0x811c9dc5; for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p.charCodeAt(i), 0x01000193); return h >>> 0; };

/** Which thing an item is, by its look alone. */
export function namer(h: Handed): (i: Item) => string | undefined {
  const byPicture = new Map(h.look.filter((l) => l.image).map((l) => [pictureOf(l.image!), l.thing])), byColour = h.look.filter((l) => !l.image && l.color);
  return (i) => (i.kind === 'text' ? undefined : i.picture !== undefined ? byPicture.get(i.picture) : byColour.find((l) => css(l.color!) === i.color && (!l.kind || l.kind === i.kind))?.thing);
}
const pattern = (s: string): RegExp => new RegExp(s.split('{n}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(-?\\d+(?:\\.\\d+)?)'));

export class Reader {
  name: (i: Item) => string | undefined;
  private score?: RegExp; private lives?: RegExp; private time?: RegExp;
  private says: Handed['says'];
  constructor(h: Handed) {
    this.name = namer(h); this.says = h.says;
    if (h.says.score) this.score = pattern(h.says.score);
    if (h.says.lives) this.lives = pattern(h.says.lives);
    if (h.says.time) this.time = pattern(h.says.time);
  }
  frame(ms: number, s: Screen): Frame {
    const f: Frame = { ms, things: new Map() };
    for (const it of s.items) {
      if (it.x >= s.width || it.y >= s.height || it.x + it.w <= 0 || it.y + it.h <= 0) continue;
      if (it.kind === 'text') {
        const t = it.text!;
        let m: RegExpExecArray | null;
        if (this.score && (m = this.score.exec(t))) f.score = +m[1];
        if (this.lives && (m = this.lives.exec(t))) f.lives = +m[1];
        if (this.time && (m = this.time.exec(t))) f.time = +m[1];
        if (t.includes(this.says.win)) f.end = 'win';
        else if (this.says.lose && t.includes(this.says.lose)) f.end = 'lose';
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
export function play(game: Game, h: Handed, keys: KeyAct[], most: number, r = new Reader(h)): Trace {
  const p = Player.open(game, VIEW), out: Trace = { frames: [], errors: [], hash: '' };
  let n = 0;
  try {
    while (p.ms < most * 1000) {
      while (n < keys.length && keys[n].ms <= p.ms + 1e-6) { const k = keys[n++]; if (k.down) p.keyDown(k.key); else p.keyUp(k.key); }
      p.frame();
      const f = r.frame(p.ms, p.screen().raw);
      out.frames.push(f);
      if (f.end && !out.ended) { out.ended = f.end; out.endMs = p.ms; most = Math.min(most, p.ms / 1000 + 0.6); }
    }
  } catch (e) { out.errors.push((e as Error).message.split('\n')[0]); }
  out.errors.push(...p.errors);
  out.hash = p.evidence().end.hash;
  p.dispose();
  return out;
}
