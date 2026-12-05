// Random scenes for the property tests (tests/props.test.ts): a seeded generator, so that a
// failure is a seed and a seed is the whole scene. No library: a small xorshift and a
// shrinker that drops entities and input lines while the property still fails.
import { parseScene } from '../src/scene.ts';
import type { World } from '../src/world.ts';

/** xorshift32; `int(n)` is 0..n-1, `pick` one of the list. */
export class Rng {
  s: number;
  constructor(seed: number) { this.s = (seed * 0x9e3779b1) >>> 0 || 1; }
  next(): number { let s = this.s; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.s = s >>> 0; return this.s; }
  int(n: number): number { return this.next() % n; }
  pick<T>(xs: readonly T[]): T { return xs[this.int(xs.length)]; }
  chance(p: number): boolean { return this.next() / 4294967296 < p; }
  /** A multiple of `q` from lo to hi. */
  step(lo: number, hi: number, q = 0.5): number { return lo + q * this.int(Math.round((hi - lo) / q) + 1); }
}

/** One entity as written: its name and its component lines. */
export interface Ent { name: string; lines: string[] }
export interface Gen { head: string; ents: Ent[]; input: string[]; ticks: number }

export interface GenOptions {
  /** What may appear. Each off by default only when said. */
  round?: boolean; poly?: boolean; bounce?: boolean; friction?: boolean; pace?: boolean;
  push?: boolean; trigger?: boolean; ctrl?: boolean; step?: boolean; d3?: boolean;
  /** Movers may not start overlapping a solid or each other. */
  apart?: boolean;
  ticks?: number;
}

type Box = [number, number, number, number];
const overlap = (a: Box, b: Box): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** A room with a floor, walls, some solids and some movers. */
export function gen(seed: number, o: GenOptions = {}): Gen {
  const r = new Rng(seed), on = (k: keyof GenOptions): boolean => o[k] !== false;
  const W = r.step(10, 24, 1), H = r.step(8, 16, 1), g = r.pick([0, 10, 30]);
  const hz = r.pick([60, 60, 30, 50]);
  const head = `world hz=${hz} gravity=0,${g}${o.d3 ? ',0' : ''}${r.chance(0.3) ? ` seed=${1 + r.int(1000)}` : ''}`;
  const ents: Ent[] = [], taken: Box[] = [];
  const add = (name: string, b: Box, more: string[]): void => {
    ents.push({ name, lines: [`pos ${b[0]} ${b[1]}`, `box ${b[2]} ${b[3]}`, ...more] });
    taken.push(b);
  };
  add('floor', [0, H, W, 1], ['solid']);
  add('left', [-1, -4, 1, H + 5], ['solid']);
  add('right', [W, -4, 1, H + 5], ['solid']);
  if (g === 0 || r.chance(0.3)) add('top', [0, -1, W, 1], ['solid']);
  const free = (b: Box): boolean => !o.apart || taken.every((t) => !overlap(t, b));
  const tries = (f: () => Box | undefined): Box | undefined => { for (let i = 0; i < 30; i++) { const b = f(); if (b && free(b)) return b; } return undefined; };
  // Static solids.
  for (let i = 0, n = r.int(5); i < n; i++) {
    const kind = r.pick(['box', 'box', ...(on('poly') ? ['ramp', 'ramp'] : []), ...(on('round') ? ['round'] : [])]);
    const w = r.step(1, 5, 0.5), h = kind === 'round' ? w : r.step(0.5, 3, 0.5);
    const b = tries(() => [r.step(0, W - w, 0.5), r.step(1, H - h, 0.5), w, h]);
    if (!b) continue;
    const more = ['solid'];
    if (kind === 'round') more.push('round');
    if (kind === 'ramp') more.push(r.chance(0.5) ? `poly 0,${h},${w},0,${w},${h}` : `poly 0,0,${w},${h},0,${h}`);
    add(`s${i}`, b, more);
  }
  // A moving platform.
  if (on('pace') && r.chance(0.4)) {
    const w = r.step(2, 4, 1), y = r.step(3, H - 2, 0.5), x = r.step(0, W - w - 2, 0.5);
    const b = tries(() => [x, y, w, 0.5]);
    const ax = r.pick(['x', 'y']), lo = ax === 'x' ? x : y - 2;
    if (b) add('lift', b, ['solid', 'vel', `pace ${ax} ${lo} ${lo + 2} ${r.step(1, 4, 1)}`]);
  }
  if (on('push') && r.chance(0.4)) {
    const b = tries(() => [r.step(0, W - 1, 0.5), r.step(0, H - 1, 0.5), 1, 1]);
    if (b) add('crate', b, ['solid', 'push', ...(g ? ['vel', 'body'] : [])]);
  }
  // Movers.
  const movers: string[] = [];
  for (let i = 0, n = 1 + r.int(5); i < n; i++) {
    const roundOne = on('round') && r.chance(0.35);
    const w = r.pick([0.5, 1, 1, 1.5]), h = roundOne ? w : r.pick([0.5, 1, 1, 2]);
    const b = tries(() => [r.step(0, W - w, 0.5), r.step(0, H - h, 0.5), w, h]);
    if (!b) continue;
    const more = [`vel ${r.step(-8, 8, 0.5)} ${r.step(-8, 8, 0.5)}`];
    if (g) more.push(on('step') && r.chance(0.3) ? `body step=${r.pick([0.25, 0.5])}` : 'body');
    if (roundOne) more.push('round');
    if (on('bounce') && r.chance(0.4)) more.push(`bounce ${r.pick([0, 0.3, 0.7, 1])}`);
    if (on('friction') && r.chance(0.4)) more.push(`friction ${r.pick([1, 3, 6])}`);
    add(`m${i}`, b, more);
    movers.push(`m${i}`);
  }
  const input: string[] = [];
  if (on('ctrl') && r.chance(0.5)) {
    const b = tries(() => [r.step(0, W - 1, 0.5), r.step(0, H - 1, 0.5), 1, 1]);
    if (b) {
      add('hero', b, ['vel', ...(g ? ['body'] : []), `ctrl ${r.step(2, 8, 1)}${g ? ` jump=${r.step(6, 14, 1)}` : ''}`]);
      const ticks = o.ticks ?? 120;
      for (let t = 0, held = new Set<string>(); t < ticks; t += 1 + r.int(15)) {
        const a = r.pick(['left', 'right', 'up', 'down']);
        input.push(`${t} ${a} ${held.has(a) ? 'up' : 'down'}`);
        if (held.has(a)) held.delete(a); else held.add(a);
      }
    }
  }
  if (on('trigger') && movers.length && r.chance(0.4)) {
    const b = tries(() => [r.step(0, W - 2, 0.5), r.step(0, H - 2, 0.5), 2, 2]);
    if (b) ents.push({ name: 'zone', lines: [`pos ${b[0]} ${b[1]}`, `box 2 2`, `trigger ${r.pick(movers)} hit${r.chance(0.3) ? ' action=despawn-other' : ''}`] });
  }
  return { head, ents, input, ticks: o.ticks ?? 120 };
}

export const text = (g: Gen): string => [g.head, ...g.ents.flatMap((e) => [`entity ${e.name}`, ...e.lines.map((l) => `  ${l}`)]), ''].join('\n');
export const inputText = (g: Gen): string => g.input.map((l) => `${l}\n`).join('');

/** Parse a generated scene; a generator that writes what the parser refuses is itself a failure. */
export function world(g: Gen): World {
  return parseScene(text(g), 'gen.kiln').world;
}

/**
 * Smallest scene (by entities, then input lines) for which `fails` still holds: drop one at a
 * time, keeping each drop that still fails. Entities others name (a trigger's target) may go:
 * a scene that no longer parses counts as not failing.
 */
export function shrink(g: Gen, fails: (g: Gen) => boolean): Gen {
  const holds = (c: Gen): boolean => { try { return fails(c); } catch { return false; } };
  let cur = g, again = true;
  while (again) {
    again = false;
    for (let i = cur.ents.length - 1; i >= 0; i--) {
      const c = { ...cur, ents: cur.ents.filter((_, j) => j !== i) };
      if (holds(c)) { cur = c; again = true; }
    }
    for (let i = cur.input.length - 1; i >= 0; i--) {
      const c = { ...cur, input: cur.input.filter((_, j) => j !== i) };
      if (holds(c)) { cur = c; again = true; }
    }
    for (const t of [cur.ticks >> 1, cur.ticks - 10]) {
      if (t > 0 && t < cur.ticks && holds({ ...cur, ticks: t })) { cur = { ...cur, ticks: t }; again = true; break; }
    }
  }
  return cur;
}

/** The report of a failing seed: the property, the seed, the smallest scene and its input. */
export const report = (what: string, seed: number, g: Gen, detail: string): string =>
  `${what}: seed ${seed}, ${g.ticks} ticks\n${detail}\n--- scene ---\n${text(g)}${g.input.length ? `--- input ---\n${inputText(g)}` : ''}`;
