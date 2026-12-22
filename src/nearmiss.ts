// A small miss said as one: which expect failed by little, by how much, and at which tick, so
// that one number can be changed (a deadline, a size, a speed). The tools only: what a run
// decides, and its hash, are not touched. The failed run is played again, with a few ticks more,
// and looked at tick by tick; a run that passes pays nothing.
//
// What counts as small (fixed; tests/nearmiss.test.ts holds both sides of each):
//   lengths  a pos field, the gap of a reach, or of the trigger behind an event or a gone: a
//            quarter of a unit, or 5% of the farthest it was from the goal in this run, up to 1 unit.
//            A quarter of a unit is a quarter of a tile: what one number of a scene moves.
//   numbers  any other field, and a count: 5% of the farthest it was, or of the value asked for.
//            So 99 of 100 is near, and lap 1 of 2 or 9 coins of 10 are not: there a thing is missing.
//   ticks    5% of the deadline, up to half a second; 3 ticks at least (less when it is due before tick 12).
//   never    a graze: at most a quarter of a unit deep across the way they move against each other.
//   opening  one between two solids, on the way to the goal, up to a quarter of a unit too small.
// Not compared: != by amount, text fields, and an event no trigger's box is behind (its tick is).

import { evalTick, gap, heard } from './expect.ts';
import type { Expect } from './expect.ts';
import { ONE, fmtFx } from './fx.ts';
import { freeLink } from './physics.ts';
import { run } from './run.ts';
import { blockers, buildIndex, hash } from './sim.ts';
import { registry } from './world.ts';
import type { World } from './world.ts';

export interface Near {
  /** the expect's line, in the file its run took expects from, and its text */
  line: number; expect: string;
  kind: 'late' | 'early' | 'amount' | 'gap' | 'graze' | 'opening';
  /** how much is missing: ticks (late, early), units (gap, graze, opening), or in the field's own numbers */
  miss: number;
  /** the tick it was nearest at, or met at */
  tick: number;
  text: string;
}

export const QUARTER = ONE / 4;
/** How far off is small, for a length: `span` is the farthest it was. */
export const smallLength = (span: number): number => Math.max(QUARTER, Math.min(ONE, span * 0.05));
/** The same for any other number, `want` what was asked for. */
export const smallNumber = (span: number, want: number): number => Math.max(span, Math.abs(want)) * 0.05;
/** How many ticks past a deadline are few. */
export const smallTicks = (by: number, hz: number): number => Math.floor(Math.max(Math.min(3, by / 4), Math.min(by * 0.05, hz / 2)));

const POS = ['x', 'y', 'z'], SIZE = ['w', 'h', 'd'], WORD = ['wide', 'high', 'deep'];
/** Fixed point as the number the text says. */
const units = (v: number): number => Number(fmtFx(v));
const plural = (n: number): string => `${n} tick${n === 1 ? '' : 's'}`;
type V3 = [number, number, number];
const at3 = (w: World, id: number): V3 => { const p = w.get(id, 'pos')!; return [p.x as number, p.y as number, p.z as number]; };
const size3 = (w: World, id: number): V3 => { const b = w.get(id, 'box')!; return [b.w as number, b.h as number, b.d as number]; };

/** Who has to touch what for a goal: the two of a reach, or a trigger that emits the event (removes the thing) and what it waits for. */
function pairs(w: World, e: Expect): [who: number, what: number][] {
  const out: [number, number][] = [];
  const cross = (as: number[], bs: number[]): void => { for (const a of as) for (const b of bs) if (a !== b) out.push([a, b]); };
  if (e.kind === 'reach' || e.kind === 'never') cross(w.match(e.a), w.match(e.b));
  else if (e.kind === 'event' || e.kind === 'gone') {
    const lost = e.kind === 'gone' ? w.match(e.a) : [];
    for (const t of w.query('trigger', 'pos', 'box')) {
      const c = w.get(t, 'trigger')!, does = (c.action as string).split('+');
      if (e.kind === 'event') {
        if (c.event === e.a || does.includes(`emit:${e.a}`) || (e.a === 'load' && does.some((d) => d.startsWith('load:')))) cross(w.match(c.target as string), [t]);
      } else if ((does.includes('despawn-self') && lost.includes(t)) || does.some((d) => d.startsWith('despawn:') && w.match(d.slice(8)).some((id) => lost.includes(id)))) cross(w.match(c.target as string), [t]);
      else if (does.includes('despawn-other')) cross(w.match(c.target as string).filter((id) => lost.includes(id)), [t]);
    }
  }
  // Whose event it must be (`of WHO`): only what that one touches, or gives.
  return e.kind === 'event' && e.b ? out.filter((p) => p.some((id) => w.names[id] === e.b)) : out;
}

const HOLDS: Record<string, (d: number) => boolean> = { '<': (d) => d < 0, '<=': (d) => d <= 0, '>': (d) => d > 0, '>=': (d) => d >= 0, '==': (d) => d === 0, '!=': (d) => d !== 0 };

/** What an at or count line reads now; undefined: nothing, or text. */
function value(w: World, e: Expect): number | undefined {
  if (e.kind === 'count') return w.events.filter((x) => heard(e, x)).length;
  const id = w.match(e.path[0])[0], v = id === undefined ? undefined : w.get(id, e.path[1])?.[e.path[2]];
  return typeof v === 'number' ? v : undefined;
}
const isFx = (e: Expect): boolean => e.kind === 'at' && registry.get(e.path[1])?.fields.find((f) => f.name === e.path[2])?.type === 'fx';

/**
 * An opening between two solids that `who` stands at, on the way to `what`, and is a little too
 * big for: looked for just past each side of `who` that faces `what`.
 */
function opening(w: World, who: number, what: number): { text: string; miss: number } | null {
  if (!w.has(who, 'vel') || w.has(who, 'solid')) return null;
  const p = at3(w, who), s = size3(w, who), q = at3(w, what), r = size3(w, what), name = w.names[who]!;
  const index = buildIndex(w, w.query('solid', 'pos', 'box')), maps = w.query('tiles', 'pos');
  for (let v = 0; v < 3; v++) {
    // The other side is ahead along v, past the face of `who`.
    const way = q[v] >= p[v] + s[v] ? 1 : q[v] + r[v] <= p[v] ? -1 : 0;
    if (!way) continue;
    for (let u = 0; u < 3; u++) {
      if (u === v) continue;
      const lo = [...p], hi = p.map((x, i) => x + s[i]);
      if (way > 0) { lo[v] = p[v] + s[v]; hi[v] = lo[v] + ONE / 16; } else { hi[v] = p[v]; lo[v] = hi[v] - ONE / 16; }
      lo[u] = p[u] - s[u]; hi[u] = p[u] + 2 * s[u];
      const ahead = blockers(w, who, index, maps, lo, hi).filter((b) => b[6] !== -2 && b[6] !== what).map((b) => ({ from: b[u], to: b[u] + b[u + 3], id: b[6] })).sort((a, b) => a.from - b.from);
      let end = ahead[0]?.to ?? 0, last = ahead[0]?.id;
      for (const b of ahead.slice(1)) {
        const free = b.from - end, miss = s[u] - free;
        // It stands before the opening, not beside it: most of the opening is in front of it.
        const facing = Math.min(b.from, p[u] + s[u]) - Math.max(end, p[u]);
        if (free * 2 >= s[u] && miss > 0 && miss <= QUARTER && facing * 2 >= free) {
          const say = (id: number | undefined): string => id === undefined || id < 0 ? 'a wall tile' : w.names[id]!;
          return { miss, text: `${name} is ${fmtFx(s[u])} ${WORD[u]} and the opening between ${say(last)} and ${say(b.id)} is ${fmtFx(free)}: ${fmtFx(miss)} too big for it` };
        }
        if (b.to > end) { end = b.to; last = b.id; }
      }
    }
  }
  return null;
}

/** What is kept of one failed expect while the run is played again. */
interface Watch {
  e: Expect; few: number;
  /** at, count: the value at its tick, the farthest it was, and the ticks nearest its own at which the line held */
  v?: number; span: number; before: number; after: number;
  /** contact: the nearest gap, its tick, how it lies along each axis, and whose it is */
  best: number; tick: number; axes: V3; who: string; what: string; solid: boolean; tight: { text: string; miss: number; tick: number } | null;
  /** the same expect with a later deadline, judged as the run judges it */
  later?: Expect; met: number;
  /** never: how deep they were at most, along which axis, and where each pair was the tick before */
  deep: number; axis: number; was: Map<string, V3>;
}

function look(w: World, x: Watch, until: number): void {
  const e = x.e, t = w.tick;
  if (e.kind === 'at' || e.kind === 'count') {
    const v = value(w, e);
    if (v === undefined || typeof e.val !== 'number') return;
    const d = v - e.val;
    if (t <= e.by) x.span = Math.max(x.span, Math.abs(d));
    if (t === e.by) x.v = v;
    else if (HOLDS[e.op](d)) { if (t < e.by) x.before = t; else if (x.after < 0) x.after = t; }
    return;
  }
  if (e.kind === 'never') {
    for (const [a, b] of pairs(w, e)) {
      if (!w.has(a, 'pos') || !w.has(b, 'pos') || !w.has(a, 'box') || !w.has(b, 'box')) continue;
      const p = at3(w, a), q = at3(w, b), rel = p.map((n, i) => n - q[i]) as V3, key = `${a}:${b}`, was = x.was.get(key);
      x.was.set(key, rel);
      if (!((gap(w, a, b) ?? 0) < 0)) continue;
      const s = size3(w, a), r = size3(w, b), moved = rel.map((n, i) => was ? Math.abs(n - was[i]) : 0), most = Math.max(...moved);
      // How far one has to go to be clear of the other, across the way they came: along it, any touch begins shallow.
      let d = Infinity, axis = -1;
      for (let i = 0; i < 3; i++) {
        if (most > 0 && moved[i] * 2 > most) continue;
        const clear = Math.min(p[i] + s[i] - q[i], q[i] + r[i] - p[i]);
        if (clear < d) { d = clear; axis = i; }
      }
      if (d > x.deep || x.tick < 0) { x.deep = d; x.axis = axis; x.tick = t; x.who = w.names[a]!; x.what = w.names[b]!; }
    }
    return;
  }
  if (x.later && x.later.ok === undefined) { evalTick(w, [x.later]); if (x.later.ok && t > e.by) x.met = t; }
  if (t > e.by || t > until) return;
  let g = Infinity, a = -1, b = -1;
  for (const [i, o] of pairs(w, e)) { const d = gap(w, i, o); if (d !== null && d >= 0 && d < g) { g = d; a = i; b = o; } }
  if (a < 0) return;
  x.span = Math.max(x.span, g);
  const nearer = g < x.best;
  if (nearer) {
    const p = at3(w, a), s = size3(w, a), q = at3(w, b), r = size3(w, b);
    x.best = g; x.tick = t; x.who = w.names[a]!; x.what = w.names[b]!; x.solid = w.has(b, 'solid');
    x.axes = p.map((n, i) => Math.max(0, n - q[i] - r[i], q[i] - n - s[i])) as V3;
  }
  // Where it is nearest, and where the run (or the deadline) leaves it.
  if (nearer || t === Math.min(e.by, until)) { const o = opening(w, a, b); if (nearer) x.tight = o && { ...o, tick: t }; else if (o) x.tight ??= { ...o, tick: t }; }
}

function said(x: Watch, hz: number): Near[] {
  const e = x.e, out: Near[] = [], num = (n: number): string => isFx(e) ? fmtFx(n) : `${n}`;
  const add = (kind: Near['kind'], miss: number, tick: number, text: string): void => { out.push({ line: e.line, expect: e.text, kind, miss, tick, text }); };
  if (e.kind === 'at' || e.kind === 'count') {
    if (x.v !== undefined && typeof e.val === 'number' && e.op !== '!=') {
      const d = x.v - e.val, strict = e.op === '<' || e.op === '>', miss = Math.abs(d) + (strict && !isFx(e) ? 1 : 0);
      const small = e.kind === 'at' && e.path[1] === 'pos' ? smallLength(x.span) : smallNumber(x.span, e.val);
      if (miss <= small) add('amount', isFx(e) ? units(miss) : miss, e.by, miss ? `${num(miss)} too ${d < 0 || (d === 0 && e.op === '>') ? 'low' : 'high'}` : `exactly ${num(e.val)}, and ${e.op} does not take it`);
    }
    if (x.v !== undefined) {
      const back = x.before < 0 ? Infinity : e.by - x.before, on = x.after < 0 ? Infinity : x.after - e.by;
      if (on <= x.few && on <= back) add('late', on, x.after, `true at tick ${x.after}, ${plural(on)} late`);
      else if (back <= x.few) add('early', back, x.before, `true until tick ${x.before}, ${plural(back)} before`);
    }
    return out;
  }
  if (e.kind === 'never') {
    if (x.tick >= 0 && x.deep <= QUARTER) add('graze', units(x.deep), x.tick, `${x.who} is only ${fmtFx(x.deep)} into ${x.what} along ${POS[x.axis]} (deepest, tick ${x.tick})`);
    return out;
  }
  // Met a few ticks late: how near it was at the deadline adds nothing to that.
  if (x.met >= 0) add('late', x.met - e.by, x.met, `met at tick ${x.met}, ${plural(x.met - e.by)} late`);
  else if (x.tight) add('opening', units(x.tight.miss), x.tight.tick, `${x.tight.text} (tick ${x.tight.tick})`);
  else if (x.best <= smallLength(x.span)) {
    const along = x.axes.flatMap((n, i) => n > 0 ? [`${fmtFx(n)} along ${POS[i]}`] : []).join(' and ');
    const it = `${x.what}${e.kind === 'reach' ? '' : ' (the trigger)'}`;
    add('gap', units(x.best), x.tick, along ? `${x.who} came within ${along} of ${it} at tick ${x.tick}` : `${x.who} came up to the edge of ${it} at tick ${x.tick}, and has to overlap it${x.solid ? `, but ${x.what} is solid` : ''}`);
  }
  return out;
}

export type NearOptions = Omit<NonNullable<Parameters<typeof run>[1]>, 'each' | 'onTick'> & {
  /** contact goals: gaps are looked at up to this tick (solve: where its furthest attempt ends); no deadline is looked past */
  until?: number;
  /** what is done to the world after each tick (run, test: --set) */
  each?: (w: World) => void;
  /** the failed run's last tick and hash: when the run played again is not the same there, nothing is said */
  same?: { tick: number; hash: string };
};

/**
 * The small misses among `failed`, the expects a run of `text` with `opts` left false. The run
 * is played again: scripts that keep something of their own between runs may play it another way,
 * and then (see `same`) there is no answer. What scripts print is not printed twice.
 */
export function nearMisses(text: string, opts: NearOptions, failed: Expect[]): Near[] {
  const { until = Infinity, each, same, ...plain } = opts;
  const xs: Watch[] = [];
  let hz = 60, start = -1, held = same === undefined;
  const was = { log: console.log, info: console.info, debug: console.debug, warn: console.warn, error: console.error };
  console.log = console.info = console.debug = console.warn = console.error = () => {};
  const begin = (w: World): void => {
    hz = w.hz; start = w.tick;
    for (const e of failed) {
      const few = smallTicks(e.by, hz), goal = e.kind === 'reach' || e.kind === 'gone' || e.kind === 'event';
      xs.push({ e, few, span: 0, before: -1, after: -1, best: Infinity, tick: -1, axes: [0, 0, 0], who: '', what: '', solid: false, tight: null, met: -1, deep: 0, axis: 0, was: new Map(),
        ...(goal && until === Infinity ? { later: { ...e, ok: undefined, note: '', best: Infinity, nt: -1, by: e.by + few } } : {}) });
    }
  };
  try {
    const from = run(text, { ...plain, ticks: 0 }).world, at0 = from.tick;
    if (from.physics) freeLink(from);
    // As far as the run went, and on to the last tick that would be a few late.
    const last = until !== Infinity ? until : Math.max(same?.tick ?? 0, ...failed.map((e) => Number.isFinite(e.by) ? e.by + smallTicks(e.by, from.hz) : 0));
    const r = run(text, { ...plain, ticks: Math.max(0, last - at0), each: (w) => {
      if (start < 0) begin(w);
      for (const x of xs) look(w, x, until);
      each?.(w);
      if (same && w.tick === same.tick) held = hash(w) === same.hash;
    } });
    if (r.world.physics) freeLink(r.world);
  } catch { /* a script that fails past the end of the run: what was seen before it stands */ }
  finally { Object.assign(console, was); }
  return held ? xs.flatMap((x) => said(x, hz)) : [];
}

/** The small misses of one expect, as one note: `near: 3 ticks late; or ...`. '' for none. */
export function nearNote(near: Near[], e: { line: number; text: string }): string {
  const own = near.filter((n) => n.line === e.line && n.expect === e.text);
  return own.length ? `near: ${own.map((n) => n.text).join('; or ')}` : '';
}
