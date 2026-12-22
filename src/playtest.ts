// kiln playtest: players without an LLM (plan 2026-12-16 §8.1, §12.1).
//
// A policy is a few local rules that read the world and choose keys: no model is asked, so a
// thousand plays cost machine time only. Each policy has a bent: the explorer goes where it has
// not been, the survivor keeps away from what removes or hurts it, the exploit seeker walks
// onto triggers and steps off and on again, jitters, and leans on walls; random is fuzz's
// player, for comparison. A look ahead is the Time Machine's own move (src/net.ts save and
// restore): try each key for a few ticks, see where it leads, go back.
//
// While a policy plays, detectors watch for what a player should never manage: leaving the
// level (escape), a score past what the level holds (resource), the player removed with nothing
// ending or restarting the game (deadend), and goals no input can meet any more (softlock,
// proved by solve's search running out of states to try). The keys pressed are written as an
// input file, so every finding is played again through `run`, as `kiln test` plays an input,
// cut down to the fewest key lines that still show it, and played twice more: the same input
// must give the same hash and the same finding.
import { ONE, fmtFx } from './fx.ts';
import { quietLines } from './feel.ts';
import { bounds, keysOf, stream } from './fuzz.ts';
import { restore, save } from './net.ts';
import { freeLink } from './physics.ts';
import { run } from './run.ts';
import type { Mods } from './run.ts';
import { parseScene, serialize } from './scene.ts';
import { INPUTS, hash, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import { solve } from './solve.ts';
import type { World } from './world.ts';

export const POLICIES = ['random', 'explorer', 'survivor', 'exploit'];

/** What every play of one scene shares: worked out once. */
export interface Game {
  text: string; file: string; mods: Mods; uses: string[];
  start: number; hz: number;
  /** key combinations a player can hold (fuzz's keysOf) */
  moves: string[][];
  box: { lo: number[]; hi: number[] } | null;
  /** scores that count a trigger's event: past `cap` the level paid more than it holds */
  caps: { name: string; event: string; cap: number; sources: number }[];
  /** events that take something from the player (a tally counting down), for the survivor */
  hurts: Set<string>;
  /** the entity the keys move: the first ctrl of player 1, else the first drive */
  hero?: string;
  /** trigger entities at the start: where the exploit seeker goes */
  sources: string[];
  /** reach, gone, event and never lines, for the softlock check */
  goals: string[];
}

export interface Finding {
  kind: 'escape' | 'resource' | 'deadend' | 'softlock' | 'error';
  /** the same fault found in many plays has one key */
  key: string;
  /** the first tick it was seen at */
  tick: number;
  /** how long a play must last to show it (deadend: the player gone for two seconds) */
  until: number;
  line: string;
  /** an expect line that holds once the fault is fixed, for a regression input */
  expect?: string;
}

export interface Play {
  policy: string; seed: number;
  /** the keys pressed, as an input file */
  input: string;
  /** ticks played; steps = ticks, peeks = ticks stepped in look-aheads and put back */
  ticks: number; peeks: number;
  hash: string;
  findings: Finding[];
  /** the event that ended the play (win, load), if one did */
  ended?: string;
  /** distinct cells the hero stood in */
  cells: Set<string>;
  /** the world where the play stopped (the caller frees its physics) */
  world: World;
}

const cellOf = (w: World, id: number | undefined): string => {
  if (id === undefined || !w.has(id, 'pos')) return 'gone';
  const p = w.get(id, 'pos')!;
  return `${(p.x as number) >> 16},${(p.y as number) >> 16},${(p.z as number) >> 16}`;
};
const heroOf = (w: World, g: Game): number | undefined => (g.hero === undefined ? undefined : w.ids.get(g.hero));

export function gameOf(text: string, file: string, mods: Mods, scripts = '', ticks?: number): Game & { ticks: number } {
  const s = parseScene(text, file), w = s.world;
  const hero = w.query('ctrl').find((id) => ((w.get(id, 'ctrl')!.player as number) || 1) === 1) ?? w.query('drive')[0];
  const triggers = w.query('trigger').map((id) => ({ name: w.names[id]!, event: w.get(id, 'trigger')!.event as string }));
  const caps: Game['caps'] = [], hurts = new Set<string>();
  for (const id of w.query('tally')) {
    const t = w.get(id, 'tally')!, by = t.by as number, event = t.event as string;
    if (by < 0) { hurts.add(event); continue; }
    const sources = triggers.filter((x) => x.event === event).length;
    // A score a script counts up has no count of sources to hold it to.
    if (by > 0 && sources) caps.push({ name: w.names[id]!, event, cap: (t.n as number) + by * sources, sources });
  }
  const goals = s.expects.map((e) => e.text).filter((x) => /^(reach|gone|event|never) /.test(x));
  const { moves } = keysOf(text, file, scripts);
  const last = Math.max(0, ...s.expects.map((e) => +(/ (?:by|at) (\d+)$/.exec(e.text)?.[1] ?? 0)));
  return {
    text, file, mods, uses: s.uses, start: w.tick, hz: w.hz, moves: moves.length ? moves : [[]], box: bounds(w), caps, hurts,
    hero: hero === undefined ? undefined : w.names[hero]!, sources: triggers.map((x) => x.name), goals,
    ticks: ticks ?? (last > w.tick ? last - w.tick : 30 * w.hz),
  };
}

/** The watchers: `each` is given the world after every tick, as run's `each` is. */
export function detector(g: Game): { each: (w: World) => void; found: Finding[] } {
  const found: Finding[] = [], seen = new Set<string>();
  let goneAt = -1, ended = false;
  const add = (f: Finding): void => { if (!seen.has(f.key)) { seen.add(f.key); found.push(f); } };
  const each = (w: World): void => {
    for (let i = w.events.length - 1; i >= 0 && w.events[i].tick === w.tick; i--) if (w.events[i].name === 'win' || w.events[i].name === 'load') ended = true;
    if (g.box) {
      for (const id of w.query('pos', 'vel')) {
        const p = w.get(id, 'pos')!, xyz = [p.x as number, p.y as number, p.z as number];
        const k = xyz.findIndex((v, i) => v < g.box!.lo[i] || v > g.box!.hi[i]);
        if (k < 0) continue;
        const name = w.names[id]!, axis = 'xyz'[k], low = xyz[k] < g.box.lo[k], edge = low ? g.box.lo[k] : g.box.hi[k];
        add({ kind: 'escape', key: `escape ${name}`, tick: w.tick, until: w.tick, line: `${name} left the level at tick ${w.tick} (pos ${xyz.slice(0, xyz[2] ? 3 : 2).map(fmtFx).join(',')}): a wall it went through, or a floor missing under it`, expect: `at ${w.tick} ${name}.pos.${axis} ${low ? '>=' : '<='} ${fmtFx(edge)}` });
      }
    }
    for (const c of g.caps) {
      const id = w.ids.get(c.name), n = id === undefined ? undefined : (w.get(id, 'tally')?.n as number | undefined);
      if (n !== undefined && n > c.cap) add({ kind: 'resource', key: `resource ${c.name}`, tick: w.tick, until: w.tick, line: `${c.name}.tally.n is ${n} at tick ${w.tick}, more than the ${c.sources} ${c.event} trigger${c.sources === 1 ? '' : 's'} of the level can pay (${c.cap}): one pays again`, expect: `at ${w.tick} ${c.name}.tally.n <= ${c.cap}` });
    }
    if (g.hero !== undefined) {
      if (w.ids.has(g.hero)) goneAt = -1;
      else if (goneAt < 0) goneAt = w.tick;
      else if (!ended && w.tick - goneAt >= 2 * w.hz) add({ kind: 'deadend', key: `deadend ${g.hero}`, tick: goneAt, until: w.tick, line: `${g.hero} is gone from tick ${goneAt} and two seconds later nothing has ended or restarted the game: the player can only stop` });
    }
  };
  return { each, found };
}

/** The goals made to wait a minute from `tick`, so a softlock is about the way, not the clock. */
const goalsFrom = (g: Game, tick: number): { line: number; text: string }[] =>
  g.goals.map((text, i) => ({ line: i + 1, text: text.replace(/ by \d+$/, ` by ${tick + 60 * g.hz}`) }));

/**
 * Can the goals still be met from this world? true, false (solve tried every input it could
 * and none met them) or undefined (it ran out of states first: not known).
 */
export function solvable(g: Game, w: World, maxStates = 4000): boolean | undefined {
  // A `gone` goal whose entities are all gone is met already; the world no longer names them.
  const goals = goalsFrom(g, w.tick).filter((e) => { const m = /^gone (\S+) /.exec(e.text); return !m || w.match(m[1]).length > 0; });
  if (!goals.some((e) => !e.text.startsWith('never '))) return true;
  try {
    const r = solve(serialize(w, goals, g.uses, true), { file: g.file, mods: g.mods, maxStates });
    return r.ok ? true : r.end === 'none' ? false : undefined;
  } catch { return undefined; }
}

interface Ctx {
  w: World; g: Game; r: () => number; held: Set<string>; visits: Map<string, number>;
  /** step `n` ticks holding `keys` (and looking at each), then put the world back */
  peek: (keys: string[], n: number, look?: (w: World) => void) => void;
  mode: { name: string; until: number; a: number; b: number; target: string; flip: boolean };
}

const dist = (w: World, a: number | undefined, b: number | undefined): number => {
  if (a === undefined || b === undefined || !w.has(a, 'pos') || !w.has(b, 'pos')) return Infinity;
  const p = w.get(a, 'pos')!, q = w.get(b, 'pos')!;
  return Math.abs((p.x as number) - (q.x as number)) + Math.abs((p.y as number) - (q.y as number)) + Math.abs((p.z as number) - (q.z as number));
};

/** Where each move leads in `n` ticks: the hero's cell, whether it is gone, whether it was hurt, its distance to `to`. */
function ahead(c: Ctx, n: number, to?: number): { cell: string; gone: boolean; hurt: boolean; d: number }[] {
  return c.g.moves.map((m) => {
    let hurt = false, seen = c.w.events.length, k = 0, out = { cell: '', gone: false, hurt: false, d: Infinity };
    c.peek(m, n, (w) => {
      for (; seen < w.events.length; seen++) hurt ||= c.g.hurts.has(w.events[seen].name) || w.events[seen].name === 'lose';
      if (++k < n) return;
      const h = heroOf(w, c.g);
      out = { cell: cellOf(w, h), gone: h === undefined, hurt, d: dist(w, h, to) };
    });
    return out;
  });
}

/** A policy's choice: the keys to hold and for how many ticks. */
type Choice = { keys: string[]; hold: number };
const pick = <T>(r: () => number, xs: T[]): T => xs[r() % xs.length];

const DECIDE: Record<string, (c: Ctx) => Choice> = {
  // fuzz's player: any combination, held 5 to 40 ticks.
  random: (c) => ({ keys: pick(c.r, c.g.moves), hold: 5 + (c.r() % 36) }),
  // Where it has stood least, ten ticks on; never into what removes it.
  explorer: (c) => {
    const next = ahead(c, 10), here = cellOf(c.w, heroOf(c.w, c.g));
    let best = 0, score = Infinity;
    next.forEach((o, i) => {
      const s = (o.gone ? 1 << 20 : 0) + (c.visits.get(o.cell) ?? 0) * 16 + (o.cell === here ? 8 : 0) + (c.r() % 8);
      if (s < score) { score = s; best = i; }
    });
    return { keys: c.g.moves[best], hold: 10 };
  },
  // Thirty ticks on, safe first (not removed, not hurt), then somewhere new.
  survivor: (c) => {
    const next = ahead(c, 30);
    let best = 0, score = Infinity;
    next.forEach((o, i) => {
      const s = (o.gone ? 1 << 22 : 0) + (o.hurt ? 1 << 20 : 0) + (c.visits.get(o.cell) ?? 0) * 4 + (c.r() % 16);
      if (s < score) { score = s; best = i; }
    });
    return { keys: c.g.moves[best], hold: 10 };
  },
  // Two to four seconds at a time: go to a trigger and step off and on it; jitter between two
  // keys a tick or two each; or lean on one key for half a second at a time.
  exploit: (c) => {
    const m = c.mode, w = c.w;
    if (w.tick >= m.until) {
      const kinds = c.g.sources.length ? ['farm', 'farm', 'jitter', 'lean'] : ['jitter', 'lean'];
      m.name = pick(c.r, kinds); m.until = w.tick + 2 * c.g.hz + (c.r() % (2 * c.g.hz));
      m.a = c.r() % c.g.moves.length; m.b = c.r() % c.g.moves.length;
      const alive = c.g.sources.filter((s) => w.ids.has(s));
      m.target = alive.length ? pick(c.r, alive) : '';
    }
    if (m.name === 'jitter') { m.flip = !m.flip; return { keys: c.g.moves[m.flip ? m.a : m.b], hold: 1 + (c.r() % 2) }; }
    if (m.name === 'lean' || !w.ids.has(m.target)) return { keys: c.g.moves[m.a], hold: 30 };
    const to = w.ids.get(m.target), h = heroOf(w, c.g), next = ahead(c, 6, to);
    // Far: toward it (and somewhere new, to get round a wall). Near: toward and away in turn.
    m.flip = dist(w, h, to) < 2 * ONE ? !m.flip : false;
    let best = 0, score = Infinity;
    next.forEach((o, i) => {
      const d = o.d === Infinity ? 1 << 30 : Math.floor(o.d / 4096);
      const s = (o.gone ? 1 << 30 : 0) + (m.flip ? -d : d + (c.visits.get(o.cell) ?? 0) * 8) + (c.r() % 4);
      if (s < score) { score = s; best = i; }
    });
    return { keys: c.g.moves[best], hold: 6 };
  },
};

/** The lines that take `held` to `want` at tick `t`, and the same as script entries. */
function press(held: Set<string>, want: string[], t: number, script: InputScript, lines: string[]): void {
  const now: [string, boolean][] = [];
  for (const k of INPUTS) {
    const on = want.includes(k);
    if (held.has(k) === on) continue;
    if (on) held.add(k); else held.delete(k);
    now.push([k, on]);
    lines.push(`${t} ${k} ${on ? 'down' : 'up'}`);
  }
  if (now.length) script.set(t, [...(script.get(t) ?? []), ...now]);
}

/**
 * One play of `policy` from the scene's start (or from `from`: a world and the input lines that
 * led to it, for kiln branch). Stops at a win or a load, or once the player has been gone two
 * seconds.
 */
export function play(g: Game, policy: string, seed: number, ticks: number, from?: { world: World; lines: string[] }): Play {
  const decide = DECIDE[policy];
  if (!decide) throw new Error(`unknown policy '${policy}' (valid: ${POLICIES.join(' ')})`);
  let w: World;
  if (from) w = from.world;
  else {
    w = parseScene(g.text, g.file).world;
    w.pre = g.mods.pre; w.post = g.mods.post;
  }
  const r = stream(seed, POLICIES.indexOf(policy)), script: InputScript = new Map(), lines = [...(from?.lines ?? [])];
  const held = new Set([...w.pressed].filter((k) => INPUTS.includes(k)));
  const visits = new Map<string, number>(), cells = new Set<string>(), det = detector(g);
  let peeks = 0;
  const peek = (keys: string[], n: number, look?: (x: World) => void): void => {
    const s = save(w), tmp: InputScript = new Map(), h = new Set(held);
    press(h, keys, w.tick, tmp, []);
    for (let i = 0; i < n; i++) { step(w, tmp); peeks++; look?.(w); }
    restore(w, s);
  };
  const c: Ctx = { w, g, r, held, visits, peek, mode: { name: '', until: -1, a: 0, b: 0, target: '', flip: false } };
  const t0 = w.tick, end = t0 + ticks;
  let next = t0, ended: string | undefined;
  det.each(w);
  while (w.tick < end && ended === undefined) {
    if (w.tick >= next) {
      const { keys, hold } = decide(c);
      press(held, keys, w.tick, script, lines);
      next = w.tick + hold;
    }
    const heard = w.events.length;
    step(w, script);
    const cell = cellOf(w, heroOf(w, g));
    visits.set(cell, (visits.get(cell) ?? 0) + 1);
    cells.add(cell);
    det.each(w);
    for (let i = heard; i < w.events.length; i++) if (w.events[i].name === 'win' || w.events[i].name === 'load') ended = w.events[i].name;
    if (det.found.some((f) => f.kind === 'deadend')) break;
  }
  return { policy, seed, input: lines.join('\n') + (lines.length ? '\n' : ''), ticks: w.tick - t0, peeks, hash: hash(w), findings: det.found, ended, cells, world: w };
}

/** Play an input through `run`, as kiln test does, with the detectors watching. */
export function replay(g: Game, input: string, ticks: number): { hash: string; found: Finding[]; world: World } {
  const det = detector(g);
  const r = run(g.text, { input, file: g.file, mods: g.mods, ticks, each: det.each });
  return { hash: r.hash, found: det.found, world: r.world };
}

const joined = (lines: string[]): string => (lines.length ? lines.join('\n') + '\n' : '');

/**
 * The fewest lines of `input` that still show the finding (delta debugging, ddmin), trying at
 * most `tries` cuts. Lines after the tick it is seen at are dropped first: they cannot matter.
 */
export function minimize(g: Game, input: string, f: Finding, tries = 400): { input: string; from: number; tries: number; done: boolean } {
  const all = input.split('\n').filter((l) => l && +l.split(' ')[0] < f.until);
  const ticks = f.until - g.start + 1;
  let n = 0;
  const shows = (text: string): boolean => {
    n++;
    try {
      if (f.kind === 'softlock') {
        const r = run(g.text, { input: text, file: g.file, mods: g.mods, ticks: f.tick - g.start });
        try { return solvable(g, r.world) === false; } finally { if (r.world.physics) freeLink(r.world); }
      }
      const r = replay(g, text, ticks);
      if (r.world.physics) freeLink(r.world);
      return r.found.some((x) => x.key === f.key);
    } catch { return false; }
  };
  let lines = all, parts = 2;
  while (lines.length >= 2 && n < tries) {
    const size = Math.ceil(lines.length / parts);
    let cut = false;
    for (let i = 0; i < parts && n < tries; i++) {
      const drop = new Set(Array.from({ length: size }, (_, k) => i * size + k));
      const rest = lines.filter((_, k) => !drop.has(k));
      if (shows(joined(rest))) { lines = rest; parts = Math.max(parts - 1, 2); cut = true; break; }
    }
    if (!cut) {
      if (parts >= lines.length) break;
      parts = Math.min(parts * 2, lines.length);
    }
  }
  // One line alone, or none at all (a fault that needs no key).
  if (lines.length === 1 && n < tries && shows('')) lines = [];
  return { input: joined(lines), from: all.length, tries: n, done: n < tries };
}

/** The first tick from which the goals cannot be met, between the play's start and `last` (a bisection over replays). */
export function softlockTick(g: Game, input: string, last: number): number {
  let lo = g.start, hi = last;
  const lost = (t: number): boolean => {
    const r = run(g.text, { input, file: g.file, mods: g.mods, ticks: t - g.start });
    try { return solvable(g, r.world) === false; } finally { if (r.world.physics) freeLink(r.world); }
  };
  if (lost(lo)) return lo;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lost(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

export interface Report {
  plays: number; ticks: number; peeks: number; ms: number;
  /** each finding once: who found it first, how often, its cut-down input, and whether it played again the same */
  findings: { f: Finding; policy: string; seed: number; times: number; alike: number; input: string; from: number; tries: number; done: boolean; repro: boolean; why?: string }[];
  /**
   * per policy: plays, plays that found something, cells and end states seen; ms includes the
   * softlock searches (searches, searchMs). alike: plays that ended with the same entities as a
   * play proved softlocked, not searched again (not counted in found)
   */
  policies: { name: string; plays: number; found: number; alike: number; cells: number; ends: number; ticks: number; peeks: number; ms: number; searches: number; searchMs: number }[];
  /** plays with a finding played again whole through run, and those that ended with another hash */
  replays: number; unequal: number;
}

/** Play every policy `runs` times from seed `seed` on, then cut down and replay what they found. */
export function playtest(g: Game & { ticks: number }, o: { policies?: string[]; runs?: number; seed?: number; ticks?: number; softlock?: boolean; now?: () => number } = {}): Report {
  const now = o.now ?? (() => 0), policies = o.policies ?? POLICIES, runs = o.runs ?? 25, seed = o.seed ?? 1, ticks = o.ticks ?? g.ticks;
  const firsts = new Map<string, { f: Finding; policy: string; seed: number; input: string; times: number; alike: number }>();
  const rep: Report = { plays: 0, ticks: 0, peeks: 0, ms: 0, findings: [], policies: [], replays: 0, unequal: 0 };
  const t0 = now(), checked = new Map<string, boolean | undefined>();
  let solveMs = 0;
  const timed = <T>(f: () => T): T => { const a = now(); try { return f(); } finally { solveMs += now() - a; row.searches++; } };
  let row = { name: '', plays: 0, found: 0, alike: 0, cells: 0, ends: 0, ticks: 0, peeks: 0, ms: 0, searches: 0, searchMs: 0 };
  for (const name of policies) {
    const p0 = now(), cells = new Set<string>(), ends = new Set<string>();
    row = { name, plays: 0, found: 0, alike: 0, cells: 0, ends: 0, ticks: 0, peeks: 0, ms: 0, searches: 0, searchMs: 0 };
    const s0 = solveMs;
    for (let i = 0; i < runs; i++) {
      let p: Play;
      try { p = play(g, name, seed + i, ticks); }
      catch (e) {
        const line = `the play threw: ${(e as Error).message.split('\n')[0]}`, key = `error ${line}`;
        const had = firsts.get(key);
        if (had) had.times++;
        else firsts.set(key, { f: { kind: 'error', key, tick: -1, until: -1, line }, policy: name, seed: seed + i, input: '', times: 1, alike: 0 });
        row.plays++; row.found++;
        continue;
      }
      // A play that has not won and still has its player: are the goals still within reach?
      // (Not after another finding: a player outside the level cannot win either.) A search
      // costs a few hundred milliseconds, so it is made once for each set of entities a play
      // ends with: the first play that ends with that set stands for the others. A softlock that
      // depends only on where the player stands (a pit) is missed when it does not stand there.
      const alive = p.world.names.filter((x) => x != null).join(' '), key = `softlock ${g.hero ?? ''}`.trim();
      if (o.softlock !== false && p.ended === undefined && !p.findings.length && (g.hero === undefined || p.world.ids.has(g.hero))) {
        if (!checked.has(alive)) {
          const can = timed(() => solvable(g, p.world));
          checked.set(alive, can);
          if (can === false) p.findings.push({ kind: 'softlock', key, tick: p.world.tick, until: p.world.tick, line: '' });
        } else if (checked.get(alive) === false) { firsts.get(key)!.alike++; row.alike++; }
      }
      ends.add(serialize(p.world));
      // A play that found something is played again whole through run: the look-aheads it put
      // back must have left no trace, or its input would not be the play.
      if (p.findings.length) {
        rep.replays++;
        try {
          const again = replay(g, p.input, p.ticks);
          if (again.hash !== p.hash) rep.unequal++;
          if (again.world.physics) freeLink(again.world);
        } catch { rep.unequal++; }
      }
      if (p.world.physics) freeLink(p.world);
      for (const x of p.cells) cells.add(x);
      row.plays++; row.ticks += p.ticks; row.peeks += p.peeks;
      if (p.findings.length) row.found++;
      for (const f of p.findings) {
        const had = firsts.get(f.key);
        if (had) had.times++;
        else firsts.set(f.key, { f, policy: name, seed: seed + i, input: p.input, times: 1, alike: 0 });
      }
    }
    row.cells = cells.size; row.ends = ends.size; row.ms = now() - p0; row.searchMs = solveMs - s0;
    rep.plays += row.plays; rep.ticks += row.ticks; rep.peeks += row.peeks;
    rep.policies.push(row);
  }
  rep.ms = now() - t0;
  for (const { f, policy, seed: s, input, times, alike } of firsts.values()) {
    if (f.kind === 'error') { rep.findings.push({ f, policy, seed: s, times, alike, input, from: 0, tries: 0, done: true, repro: false, why: 'not replayed' }); continue; }
    // The whole input first: it must give the play's finding through run, as test plays it.
    if (f.kind === 'softlock') {
      f.tick = softlockTick(g, input, f.tick);
      f.until = f.tick;
      f.line = `from tick ${f.tick} no input meets the goals (${g.goals.filter((x) => !x.startsWith('never ')).join('; ')}): solve tried every one it could`;
    }
    const m = minimize(g, input, f);
    // The cut-down input, twice: the same hash and the same finding both times.
    const ticksTo = f.until - g.start + 1;
    let repro = false, why = '';
    try {
      if (f.kind === 'softlock') {
        const a = run(g.text, { input: m.input, file: g.file, mods: g.mods, ticks: f.tick - g.start }), b = run(g.text, { input: m.input, file: g.file, mods: g.mods, ticks: f.tick - g.start });
        repro = a.hash === b.hash && solvable(g, a.world) === false;
        why = repro ? '' : a.hash !== b.hash ? `hashes ${a.hash} ${b.hash}` : 'solvable when played again';
        for (const x of [a, b]) if (x.world.physics) freeLink(x.world);
      } else {
        const a = replay(g, m.input, ticksTo), b = replay(g, m.input, ticksTo);
        repro = a.hash === b.hash && a.found.some((x) => x.key === f.key) && b.found.some((x) => x.key === f.key);
        why = repro ? '' : a.hash !== b.hash ? `hashes ${a.hash} ${b.hash}` : 'not seen when played again';
        for (const x of [a, b]) if (x.world.physics) freeLink(x.world);
      }
    } catch (e) { why = (e as Error).message.split('\n')[0]; }
    rep.findings.push({ f, policy, seed: s, times, alike, input: m.input, from: m.from, tries: m.tries, done: m.done, repro, why: why || undefined });
  }
  return rep;
}

/** A regression input: the cut-down keys, with an expect line that holds once the fault is fixed. */
export function regression(x: Report['findings'][number]): string {
  const head = `# kiln playtest: ${x.f.kind} found by ${x.policy} seed ${x.seed}; ${x.f.line}\n`;
  return head + (x.f.expect ? `expect ${x.f.expect}\n` : '# (no expect line says this fault; play it with kiln test and look)\n') + x.input;
}

/** `kiln playtest SCENE [--policies a,b] [--runs N] [--seed S] [--ticks N] [--out DIR] [--json FILE]` */
export async function playtestCommand(args: string[]): Promise<{ text: string; code: number }> {
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { basename, dirname, join } = await import('node:path');
  const { loadMods } = await import('./load.ts');
  const { loadBackend, physicsOf } = await import('./physics.ts');
  const file = args[0], o: { policies?: string[]; runs?: number; seed?: number; ticks?: number } = {};
  let out: string | undefined, json: string | undefined;
  const usage = `playtest takes --policies ${POLICIES.join(',')}, --runs N (plays a policy, default 25), --seed S, --ticks N, --out DIR, --json FILE`;
  for (let i = 1; i < args.length; i++) {
    const k = args[i], v = args[++i] ?? '';
    if (k === '--policies' && v.split(',').every((p) => POLICIES.includes(p))) o.policies = v.split(',');
    else if ((k === '--runs' || k === '--ticks') && /^[1-9]\d*$/.test(v)) o[k.slice(2) as 'runs' | 'ticks'] = +v;
    else if (k === '--seed' && /^\d+$/.test(v)) o.seed = +v;
    else if (k === '--out' && v) out = v;
    else if (k === '--json' && v) json = v;
    else return { text: `E K002 ${usage} ('${k}' ${v})\n`, code: 2 };
  }
  if (!file || file.startsWith('--')) return { text: `E K002 ${usage}\n`, code: 2 };
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch (e) { return { text: `E K001 cannot read file: ${(e as Error).message}\n`, code: 2 }; }
  try {
    const mods = await loadMods(text, file);
    await loadBackend(physicsOf(text), file);
    const uses = parseScene(text, file).uses;
    const scripts = uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n'), g = gameOf(text, file, mods, scripts, o.ticks);
    if (!g.moves.some((m) => m.length)) return { text: 'fail nothing to play: no ctrl, drive or script reads a key\n', code: 1 };
    const t0 = performance.now(), r = playtest(g, { ...o, now: () => performance.now() }), ms = performance.now() - t0;
    const runs = o.runs ?? 25, name = basename(file);
    const lines = [`playtest ${name}: ${r.policies.length} policies x ${runs} plays of up to ${o.ticks ?? g.ticks} ticks, seed ${o.seed ?? 1}, no model asked`];
    for (const p of r.policies) {
      const rate = p.ms - p.searchMs > 0 ? Math.round(((p.ticks + p.peeks) * 1000) / (p.ms - p.searchMs)) : 0;
      lines.push(`${p.name.padEnd(9)} plays=${p.plays} found=${p.found}${p.alike ? `+${p.alike} alike` : ''} ticks=${p.ticks} lookahead=${p.peeks} cells=${p.cells} ends=${p.ends} steps/s=${rate} softlock_searches=${p.searches} (${Math.round(p.searchMs)} ms)`);
    }
    for (const x of r.findings) {
      lines.push(`W ${x.f.kind} ${x.f.line} -- ${x.policy} seed ${x.seed} first, ${x.times} play${x.times === 1 ? '' : 's'}${x.alike ? ` (+${x.alike} that ended with the same entities, not searched)` : ''}; cut ${x.from} -> ${x.input ? x.input.trimEnd().split('\n').length : 0} key lines (${x.tries} tries${x.done ? '' : ', stopped'}); ${x.repro ? 'played twice more: same hash, same finding' : `NOT reproduced: ${x.why}`}`);
      if (x.input) lines.push(x.input.replace(/^/gm, '  ').trimEnd());
    }
    // Not a fault: what a play that meets the goals has nothing to do in (src/feel.ts).
    const quiet = quietLines(file, text, mods, scripts);
    lines.push(...quiet.lines);
    if (out && r.findings.length) {
      mkdirSync(out, { recursive: true });
      for (const x of r.findings) {
        if (x.f.kind === 'error') continue;
        const to = join(out, `${name.replace(/\.kiln$/, '')}.${x.f.key.replace(/\s+/g, '-').replace(/[^\w.-]/g, '')}.input`);
        writeFileSync(to, regression(x));
        lines.push(`wrote ${to}`);
      }
    }
    const steps = r.ticks + r.peeks, repro = r.findings.filter((x) => x.repro).length;
    if (json) writeFileSync(json, JSON.stringify({ scene: name, ...o, runs, quiet: quiet.spans, report: { ...r, findings: r.findings.map((x) => ({ ...x, f: { ...x.f } })) }, ms: Math.round(ms) }, null, 1) + '\n');
    lines.push(`${r.findings.length ? 'fail' : 'ok'} playtest plays=${r.plays} findings=${r.findings.length} quiet=${quiet.n} repro=${repro}/${r.findings.length} replayed=${r.replays - r.unequal}/${r.replays} steps=${steps} play_ms=${Math.round(r.ms)} steps/s=${r.ms > 0 ? Math.round((steps * 1000) / r.ms) : 0} total_ms=${Math.round(ms)}`);
    return { text: lines.join('\n') + '\n', code: r.findings.length ? 1 : 0 };
  } catch (e) {
    const m = (e as Error).message;
    return { text: `${m.startsWith('E ') ? m : `E K125 ${m.split('\n')[0]}`}\nfail errors=1\n`, code: 2 };
  }
}
