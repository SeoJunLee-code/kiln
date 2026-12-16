/**
 * Particles, in 2D and in a 3D view. They are a picture, not part of the game: nothing here is
 * read by the simulation, saved or hashed. Births come from the tick, the events and the
 * entity's name alone, so a replay or a rewind draws the same dots. Over its life a dot can
 * change colour (`to`), grow or shrink (`grow`), be drawn as an image (`image`, added light with
 * `add`), and bounce off solids and solid tiles (`hit`): such a dot is stepped tick by tick
 * from its birth, and its path is kept, so a rewind draws it where it was.
 *
 * What only those fields and the 3D view need is marked /*sparks*\/ ... /*\/sparks*\/: a built game
 * whose particles use none of them, in 2D, does not carry it (src/build.ts, the part `sparks`).
 * Without it a dot is drawn the same as with those fields at their defaults.
 */
import { ONE } from '../src/fx.ts';
/*sparks*/import { tileRows } from '../src/sim.ts';/*/sparks*/
import type { Vals, World } from '../src/world.ts';
import type { Box3 } from './mesh.ts';

const MOST = 2000;
interface Source { x: number; y: number; z?: number; c: Vals; image?: string }
interface Dot {
  x: number; y: number; vx: number; vy: number; g: number; born: number; life: number; size: number; color: string;
  z?: number; vz?: number; rgb?: number[]; to?: number[]; grow?: number; image?: string; add?: boolean;
  /** With `hit`: where it was at each tick of its life, worked out tick by tick, and what it keeps of its speed off a wall. */
  path?: number[]; keep?: number;
}
export interface Particles {
  reset(): void;
  /** Call once at the start and once after every step. */
  update(w: World): void;
  draw(g: CanvasRenderingContext2D, w: World, scale: number, ox: number, oy: number, image?: (path: string) => HTMLImageElement | null): void;
  /** The dots as small boxes for the 3D view, in its units (part `sparks`, which every 3D game with particles has). */
  boxes(w: World): Box3[];
}

/** 0..1 from a name and two numbers: the same dot every time. */
const noise = (name: string, a: number, b: number): number => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  h = Math.imul(h ^ a, 2246822519);
  h = Math.imul(h ^ b ^ (h >>> 15), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/*sparks*/
/** A CSS colour as 0..1 red, green and blue (what a canvas makes of it). */
const COLORS = new Map<string, number[]>();
const rgbOf = (css: string): number[] => {
  let c = COLORS.get(css);
  if (c) return c;
  c = [1, 1, 1];
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(css)?.[1];
  if (hex) c = (hex.length === 3 ? [...hex].map((h) => h + h) : [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4)]).map((h) => parseInt(h, 16) / 255);
  else try {
    const k = new OffscreenCanvas(1, 1).getContext('2d')!;
    k.fillStyle = css;
    k.fillRect(0, 0, 1, 1);
    const d = k.getImageData(0, 0, 1, 1).data;
    c = [d[0] / 255, d[1] / 255, d[2] / 255];
  } catch { /* no canvas: white */ }
  COLORS.set(css, c);
  return c;
};

/** The solid boxes of a world as [x0, y0, z0, x1, y1, z1] in units, solid tiles among them. */
function solidsOf(w: World): number[][] {
  const out: number[][] = [];
  for (const id of w.query('solid', 'pos', 'box')) {
    const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!;
    out.push([p.x / ONE, p.y / ONE, p.z / ONE, (p.x + b.w) / ONE, (p.y + b.h) / ONE, (p.z + b.d) / ONE]);
  }
  for (const id of w.query('tiles', 'pos')) {
    const t: Vals = w.get(id, 'tiles')!, p: Vals = w.get(id, 'pos')!, s = t.size / ONE, d = t.depth / ONE, xz = t.plane === 'xz';
    tileRows(t).forEach((row, r) => {
      for (let c = 0; c < row.length; c++) if ((t.solid as string).includes(row[c])) {
        const x = p.x / ONE + c * s, y = p.y / ONE + (xz ? 0 : r * s), z = p.z / ONE + (xz ? r * s : 0);
        out.push([x, y, z, x + s, y + (xz ? d : s), z + (xz ? s : d)]);
      }
    });
  }
  return out;
}
/*/sparks*/
export function makeParticles(): Particles {
  let dots: Dot[] = [], heard = 0/*sparks*/, solids: number[][] = [], flat = true/*/sparks*/;
  // Where each emitter was a tick ago: one that is gone this tick still bursts where it was.
  let before = new Map<string, Source>();
  /*sparks*/
  const inside = (x: number, y: number, z: number): boolean => {
    for (const s of solids) if (x > s[0] && x < s[3] && y > s[1] && y < s[4] && (flat || (z > s[2] && z < s[5]))) return true;
    return false;
  };
  /** Step a dot that bounces one tick on from the end of its path: each axis alone, turned back by a solid it would enter. */
  const stepDot = (d: Dot, hz: number): void => {
    const p = d.path!, i = p.length - 3, dt = 1 / hz, keep = d.keep!;
    let x = p[i], y = p[i + 1], z = p[i + 2];
    d.vy += d.g * dt;
    if (inside(x + d.vx * dt, y, z)) d.vx = -d.vx * keep; else x += d.vx * dt;
    if (inside(x, y + d.vy * dt, z)) { d.vy = -d.vy * keep; d.vx *= keep; d.vz! *= keep; } else y += d.vy * dt;
    if (!flat) { if (inside(x, y, z + d.vz! * dt)) d.vz = -d.vz! * keep; else z += d.vz! * dt; }
    p.push(x, y, z);
  };
  const mix = (d: Dot, f: number): number[] => d.rgb!.map((c, i) => c + (d.to![i] - c) * f);
  const css = (c: number[]): string => `rgb(${c.map((v) => Math.round(v * 255)).join(',')})`;
  /*/sparks*/

  const born = (w: World, name: string, s: Source, count: number, from: number): void => {
    const n = (f: string): number => s.c[f] / ONE;
    /*sparks*/const rgb = rgbOf(s.c.color), to = s.c.to ? rgbOf(s.c.to) : rgb;/*/sparks*/
    for (let k = from; k < from + count; k++) {
      const turn = (n('angle') + (noise(name, w.tick, k * 3) - 0.5) * n('spread')) * (Math.PI / 180);
      const v = n('speed') * (0.5 + noise(name, w.tick, k * 3 + 1) / 2);
      const life = n('life') * (0.7 + noise(name, w.tick, k * 3 + 2) * 0.3);
      const d: Dot = { x: s.x, y: s.y, vx: Math.cos(turn) * v, vy: Math.sin(turn) * v, g: n('gravity'), born: w.tick, life, size: n('size'), color: s.c.color };
      /*sparks*/
      // In a 3D view the spread also leans out of the x-y plane, by as much again.
      const lean = flat ? 0 : (noise(name, w.tick, k * 3 + 1000003) - 0.5) * n('spread') * (Math.PI / 180);
      Object.assign(d, { z: s.z, vx: Math.cos(turn) * Math.cos(lean) * v, vy: Math.sin(turn) * Math.cos(lean) * v, vz: Math.sin(lean) * v, rgb, to, grow: n('grow'), image: s.image, add: !!s.c.add, keep: n('hit') });
      if (d.keep! > 0) d.path = [d.x, d.y, d.z!];
      /*/sparks*/
      dots.push(d);
    }
  };

  const AT = [0, 0, 0];
  /** Where a dot is `t` seconds into its life, into AT. */
  const where = (d: Dot, w: World, t: number): void => {
    AT[0] = d.x + d.vx * t; AT[1] = d.y + d.vy * t + (d.g * t * t) / 2;
    /*sparks*/
    AT[2] = d.z! + d.vz! * t;
    if (d.path) {
      const i = 3 * Math.min(w.tick - d.born, d.path.length / 3 - 1);
      AT[0] = d.path[i]; AT[1] = d.path[i + 1]; AT[2] = d.path[i + 2];
    }
    /*/sparks*/
  };
  /** How far through its life a dot is (0..1), or -1 when it is not alive at the world's tick. */
  const age = (d: Dot, w: World): number => {
    const t = (w.tick - d.born) / w.hz;
    return t < 0 || t >= d.life ? -1 : t / d.life;
  };

  return {
    reset(): void {
      dots = [];
      heard = 0;
      before = new Map();
    },
    update(w: World): void {
      /*sparks*/flat = !w.query('eye').length;/*/sparks*/
      const now = new Map<string, Source>();
      for (const id of w.query('particles', 'pos')) {
        const p = w.get(id, 'pos')!, b = w.get(id, 'box'), c = w.get(id, 'particles')!;
        const mid = (a: string, s: string): number => (p[a] + (b?.[s] ?? 0) / 2) / ONE;
        // image=sprite: the emitter's own picture, as it is at the dot's birth.
        now.set(w.names[id]!, { x: mid('x', 'w'), y: mid('y', 'h'), c/*sparks*/, z: mid('z', 'd'), image: c.image === 'sprite' ? w.get(id, 'sprite')?.image : c.image/*/sparks*/ });
      }
      dots = dots.filter((d) => w.tick - d.born < d.life * w.hz);
      /*sparks*/if (dots.some((d) => d.path) || [...now.values()].some((s) => s.c.hit > 0)) solids = solidsOf(w);/*/sparks*/
      for (const [name, s] of w.tick > 0 ? now : []) {
        const rate = Math.max(0, s.c.rate);
        born(w, name, s, Math.floor((w.tick * rate) / w.hz) - Math.floor(((w.tick - 1) * rate) / w.hz), 0);
      }
      // A rewind or a network rollback takes events back.
      heard = Math.min(heard, w.events.length);
      const all = heard < w.events.length ? new Map([...before, ...now]) : null;
      for (; heard < w.events.length; heard++) {
        const ev = w.events[heard];
        for (const [name, s] of all!) {
          // An event that names nobody (a script's) is for every emitter that listens.
          if (s.c.on === ev.name && ((!ev.a && !ev.b) || ev.a === name || ev.b === name)) born(w, name, s, s.c.count, 1000 + heard * 1000);
        }
      }
      // A dot that bounces is stepped up to the world's tick (a rewind leaves its path as it is).
      /*sparks*/for (const d of dots) if (d.path) while (d.path.length / 3 <= w.tick - d.born) stepDot(d, w.hz);/*/sparks*/
      before = now;
      if (dots.length > MOST) dots.splice(0, dots.length - MOST);
    },
    draw(g, w, scale, ox, oy, image): void {
      for (const d of dots) {
        const f = age(d, w);
        if (f < 0) continue;
        where(d, w, f * d.life);
        const side = Math.max(1, d.size * scale/*sparks*/ * (1 + (d.grow! - 1) * f)/*/sparks*/), x = AT[0] * scale + ox, y = AT[1] * scale + oy;
        g.globalAlpha = 1 - f;
        /*sparks*/
        if (d.add) g.globalCompositeOperation = 'lighter';
        const im = d.image && image ? image(d.image) : null;
        if (im) {
          const tall = side * (im.naturalWidth ? im.naturalHeight / im.naturalWidth : 1);
          g.drawImage(im, x - side / 2, y - tall / 2, side, tall);
        } else /*/sparks*/{
          g.fillStyle = /*sparks*/css(mix(d, f)) || /*/sparks*/d.color;
          g.fillRect(x - side / 2, y - side / 2, side, side);
        }
        /*sparks*/if (d.add) g.globalCompositeOperation = 'source-over';/*/sparks*/
      }
      g.globalAlpha = 1;
    },
    /*sparks*/
    boxes(w): Box3[] {
      // A 3D renderer draws opaque boxes: a dot fades by shrinking as it goes, and takes its colour along the ramp.
      const out: Box3[] = [];
      for (const d of dots) {
        const f = age(d, w);
        if (f < 0) continue;
        where(d, w, f * d.life);
        const s = d.size * (1 + (d.grow! - 1) * f) * (1 - f);
        if (s <= 0) continue;
        out.push({ p: [AT[0] - s / 2, AT[1] - s / 2, AT[2] - s / 2], s: [s, s, s], color: mix(d, f) });
      }
      return out;
    },
    /*/sparks*/
  };
}
