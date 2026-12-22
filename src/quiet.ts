// Where in a game is there nothing to do? Told of a play that meets the scene's goals (its input file): the times of three
// seconds and more in which nothing happens and no key changes anything but where the hero is. It says nothing of fun: such a
// time may be meant. What is counted is ticks, never a clock, so the same game gives the same answer on every machine.
//
// One key held for half a second does not come to a pit three steps off, nor does it say that a crate can be pushed. So such
// a time is played through again, leaving the way at any half second, before it is told. Of 93 scenes of the repository and
// of tests/corpusgen.ts 8 such times are told, and in none did a player of another kind (bench/quiet.ts) make something else
// happen in four plays of forty (2026-12-22). They are scenes this was made on: what it does on others is not known.
// In the 27 scenes that agents made as games it tells none; of times of one second it would tell 5, none of them wrong.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { keysOf, pointed, stream } from './fuzz.ts';
import { ONE, fmtFx } from './fx.ts';
import { restore, save } from './net.ts';
import { freeLink } from './physics.ts';
import { run, splitInput } from './run.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { INPUTS, parseInput, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import type { World } from './world.ts';

/** A play shorter than this is a title, an end screen or a test of a part. */
export const SHORT = 300;
/** What only shows, or moves all the time: no news when it changes. */
const QUIET = new Set(['pos', 'vel', 'box', 'rot', 'quat', 'spin', 'sprite', 'anim', 'camera', 'eye', 'body', 'rigid', 'label', 'pin', 'sound', 'timer', 'ctrl', 'pace', 'drive', 'nav', 'light', 'mesh', 'trail', 'burst', 'overlay', 'look', 'walk']);
type P = [number, number, number];

export interface Way {
  input: string; ticks: number;
  /** the ticks something happened at */
  news: number[];
  /** the events of its last ticks, and the scene it opens */
  ends: string[]; load?: string;
}
export interface Scene {
  text: string; file: string; mods: Mods; moves: string[][]; hero: string; start: number; hz: number;
  /** the state fields that change now and then: what one of them says is news */
  rare: [comp: string, field: string][];
  way?: Way;
}

const at = (w: World, name: string): P | undefined => {
  const id = w.ids.get(name), p = id === undefined ? undefined : w.get(id, 'pos');
  if (!p) return undefined;
  const b = w.get(id!, 'box');
  return [(p.x as number) + ((b?.w as number) ?? 0) / 2, (p.y as number) + ((b?.h as number) ?? 0) / 2, (p.z as number) + ((b?.d as number) ?? 0) / 2];
};
const mix = (h: number, v: number): number => Math.imul(h ^ (v | 0), 0x01000193);
/** Where everything is, as one number; `but`: but this, what looks at it and what it carries. */
export function places(w: World, but?: string): number {
  let h = 0x811c9dc5;
  for (const id of w.query('pos')) {
    if (but !== undefined && (w.names[id] === but || w.has(id, 'camera') || w.has(id, 'eye') || w.has(id, 'parent') || w.has(id, 'pin'))) continue;
    const p = w.get(id, 'pos')!; h = mix(mix(mix(h, p.x as number), p.y as number), p.z as number);
  }
  return h;
}
const begin = (s: Pick<Scene, 'text' | 'file' | 'mods'>): World => {
  const w = parseScene(s.text, s.file).world;
  w.pre = s.mods.pre; w.post = s.mods.post;
  return w;
};
/** Takes the keys held to `want`, for the tick to come. */
function hold(w: World, want: string[]): InputScript | undefined {
  const now: [string, boolean][] = [];
  for (const k of INPUTS) if (w.pressed.has(k) !== want.includes(k)) now.push([k, want.includes(k)]);
  return now.length ? new Map([[w.tick, now]]) : undefined;
}

/** The state that is news when it changes, as text. */
const stateOf = (s: Pick<Scene, 'rare'>, w: World): string => {
  let out = '';
  for (const [c, f] of s.rare) for (const id of w.query(c)) out += `${w.get(id, c)![f]},`;
  return out;
};

/** What the keys move, when no part says so: what is elsewhere for one key than for another. */
function moved(s: Pick<Scene, 'text' | 'file' | 'mods' | 'moves'>, input: string): string | undefined {
  const w = begin(s), script = parseInput(splitInput(input).input), apart = new Map<string, number>();
  try {
    // From the start, and from a little into the play: a game may begin with a title.
    for (const until of [2, 60, 240]) {
      while (w.tick < until) step(w, script);
      const was = save(w), seen = new Map<string, Set<string>>();
      for (const m of s.moves) {
        if (m.includes('enter') || m.includes('escape')) continue;
        for (let i = 0; i < 20; i++) step(w, hold(w, m));
        for (const id of w.query('pos')) { const p = w.get(id, 'pos')!, n = w.names[id]!; if (!w.has(id, 'camera')) (seen.get(n) ?? seen.set(n, new Set()).get(n)!).add(`${p.x} ${p.y} ${p.z}`); }
        restore(w, was);
      }
      for (const [n, v] of seen) if (v.size > 1) apart.set(n, (apart.get(n) ?? 0) + v.size);
    }
  } finally { if (w.physics) freeLink(w); }
  return [...apart].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The scene with the play it is looked at by. `input`: one that meets its goals. Nothing when no key moves anything. */
export function sceneOf(text: string, file: string, mods: Mods, scripts: string, input: string): Scene | undefined {
  const { moves } = keysOf(text, file, scripts);
  if (!moves.length) return undefined;
  const w = begin({ text, file, mods }), one = (c: string, ok: (id: number) => boolean = () => true): string | undefined => { const id = w.query(c).find(ok); return id === undefined ? undefined : w.names[id]!; };
  const s: Scene = { text, file, mods, moves, hero: '', start: w.tick, hz: w.hz, rare: [] };
  s.moves = moves.filter((m) => !halts(s, m, input));
  const hero = one('ctrl', (id) => ((w.get(id, 'ctrl')!.player as number) || 1) === 1) ?? one('drive') ?? one('car', (id) => !w.get(id, 'car')!.path) ?? moved(s, input);
  if (w.physics) freeLink(w);
  if (hero === undefined) return undefined;
  s.hero = hero;
  s.rare = rareOf(s, input);
  const way = wayOf(s, input);
  if (!idle(s, way)) s.way = way;
  return s;
}

/** Does this key stop the game (a pause)? Then no player presses it in passing. */
function halts(s: Scene, m: string[], input: string): boolean {
  if (!m.length) return false;
  const w = begin(s), script = parseInput(splitInput(input).input);
  try {
    for (const until of [30, 120]) {
      while (w.tick - s.start < until) step(w, script);
      const was = save(w), goes = (keys: string[]): boolean => { for (let i = 0; i < 20; i++) step(w, hold(w, keys)); const p = places(w); for (let i = 0; i < 10; i++) step(w, hold(w, [])); const ran = places(w) !== p; restore(w, was); return ran; };
      step(w, hold(w, m)); const paused = w.paused; restore(w, was);
      if (paused || (goes([]) && !goes(m) && !goes(m))) return true;
    }
    return false;
  } finally { if (w.physics) freeLink(w); }
}

/** The fields that change, but in no more than one tick of fifty, in the play that meets the goals and in one of random keys. */
function rareOf(s: Scene, input: string): Scene['rare'] {
  const count = new Map<string, number>(), last = new Map<string, string | number>(), r = stream(1, 0);
  let ticks = 0;
  for (const own of [true, false]) {
    const w = begin(s), script = own ? parseInput(splitInput(input).input) : undefined;
    let keys: string[] = [];
    last.clear();
    for (let i = 0; i < 1200; i++, ticks++) {
      if (!own && i % 15 === 0) keys = i === 15 ? ['enter'] : s.moves[r() % s.moves.length];
      step(w, own ? script : hold(w, keys));
      for (const [c, t] of w.comps) if (!QUIET.has(c)) for (const id of w.query(c)) {
        const v = t.get(id)!;
        for (const f in v) { const k = `${c} ${f}`, one = `${k} ${id}`, was = last.get(one); if (was !== undefined && was !== v[f]) count.set(k, (count.get(k) ?? 0) + 1); last.set(one, v[f]); }
      }
      if (w.events.some((e) => e.tick === w.tick && e.name === 'load')) break;
    }
    if (w.physics) freeLink(w);
  }
  return [...count].filter(([, n]) => n * 50 <= ticks).map(([k]) => k.split(' ') as [string, string]).sort((a, b) => (a.join(' ') < b.join(' ') ? -1 : 1));
}

/** The play of `input`, as a way to follow. It goes on until its goals are met or a scene opens, as `kiln test` plays it. */
function wayOf(s: Scene, input: string): Way {
  const own: Way = { input: splitInput(input).input, ticks: 0, news: [], ends: [] };
  let names = '', was = '', heard = 0;
  const each = (w: World): void => {
    const t = w.tick - s.start, now = [...w.ids.keys()].join(), state = stateOf(s, w);
    if (t > 0 && (state !== was || w.events.length > heard || now !== names)) own.news.push(t);
    for (; heard < w.events.length; heard++) if (w.events[heard].name === 'load') own.load ??= w.events[heard].a;
    names = now; was = state; own.ticks = t;
  };
  const r = run(s.text, { input, file: s.file, mods: s.mods, each }), tail = own.news.at(-1) ?? own.ticks;
  // Expects that read a later tick than the last thing that happens leave a tail in which nothing is left to play.
  const end = own.load === undefined && tail > SHORT / 2 && own.ticks - tail > 60 ? tail : own.ticks;
  own.ends = [...new Set(r.world.events.filter((e) => e.tick - s.start > end - 10 && e.tick - s.start <= end).map((e) => e.name))];
  if (end < own.ticks) own.ticks = end + 1;
  if (r.world.physics) freeLink(r.world);
  return own;
}

/** Does it end as the way does with nothing pressed (after the start)? Then to end so is no feat: what counts is to last. */
function idle(s: Scene, way: Way): boolean {
  const w = begin(s), heard = new Set<string>();
  let load: string | undefined;
  while (w.tick - s.start < way.ticks * 2 && load === undefined && !(way.load === undefined && way.ends.every((e) => heard.has(e)))) {
    const n = w.events.length;
    step(w, w.tick - s.start === 10 && s.moves.some((m) => m.includes('enter')) ? hold(w, ['enter']) : hold(w, []));
    for (let i = n; i < w.events.length; i++) { heard.add(w.events[i].name); if (w.events[i].name === 'load') load ??= w.events[i].a; }
  }
  if (w.physics) freeLink(w);
  return way.load !== undefined ? load === way.load : way.ends.length > 0 && way.ends.every((e) => heard.has(e));
}

/** `then`: what happens at the end of it, and the tick. */
export interface Empty { from: number; to: number; where: P; until: P; then?: string }
/**
 * Of the way: when is there nothing a key would change but where the hero is, for three seconds, and nothing happens?
 * Left out are the wait before the keys move the hero for the first time (a count to the
 * start) and what comes after the last thing that happens (the game is over, or the play waits for an expect).
 */
export function empties(s: Scene, way = s.way!, seconds = 3): Empty[] {
  const w = begin(s), script = parseInput(way.input), EVERY = 15, LOOK = 180, open: boolean[] = [], where: P[] = [], last = way.news.at(-1) ?? 0;
  let k = 0, begun = Infinity;
  for (let t = 0; t < way.ticks; t++) {
    if (t % EVERY === 0) {
      const here = at(w, s.hero);
      where.push(here ?? [0, 0, 0]);
      while (k < way.news.length && way.news[k] < t - 30) k++;
      let busy = k < way.news.length && way.news[k] <= t + 30, first: string | undefined;
      const goes = new Set<string>(), new_ = begun === Infinity;
      if (!busy || new_) {
        const was = save(w);
        for (const m of [[], ...s.moves.filter((x) => x.length)]) {
          let tale = '', state = stateOf(s, w), names = w.ids.size, heard = w.events.length;
          for (let i = 0; i < LOOK; i++) {
            step(w, hold(w, i < 30 ? m : []));
            if (i === 20) goes.add(`${at(w, s.hero)}`);
            const st = stateOf(s, w);
            if (st !== state || w.ids.size !== names) tale += `${st} ${w.ids.size};`;
            for (; heard < w.events.length; heard++) tale += `${w.events[heard].name} ${w.events[heard].a} ${w.events[heard].b};`;
            state = st; names = w.ids.size;
            // What it pushes, or what comes after it: a key that changes that is something to do.
            if (i === 29 || i === LOOK - 1) tale += `@${places(w, s.hero)};`;
            if (i >= 20 && (busy || (first !== undefined && !first.startsWith(tale)))) break;
          }
          restore(w, was);
          if (first === undefined) first = tale; else if (tale !== first) busy = true;
          if (busy && (!new_ || goes.size > 1)) break;
        }
      }
      if (new_ && goes.size > 1) begun = t;
      open.push(!busy);
    }
    step(w, script);
  }
  const spans: Empty[] = [];
  for (let i = 0; i < open.length; i++) if (open[i]) {
    let j = i;
    while (open[j + 1]) j++;
    const from = Math.max(i * EVERY, begun), to = Math.min((j + 1) * EVERY, last), next = way.news.find((n) => n >= to);
    if (to - from >= seconds * s.hz) {
      const e = w.events.filter((x) => x.tick - s.start === (next ?? 0) - 1 || x.tick - s.start === next)[0];
      spans.push({ from: from + s.start, to: to + s.start, where: where[Math.round(from / EVERY)], until: where[Math.min(Math.round(to / EVERY), where.length - 1)], ...(e ? { then: [e.name, e.a, e.b].filter(Boolean).join(' ') } : {}) });
    }
    i = j;
  }
  if (w.physics) freeLink(w);
  return spans.filter((e) => still(s, way, e));
}

/**
 * Does the same happen as when the way's own keys are pressed, when it is left at any half second with one key held from
 * there on, and in twenty plays of random keys? One key for half a second does not come to a pit three steps off.
 */
function still(s: Scene, way: Way, e: Empty): boolean {
  const w = begin(s), script = parseInput(way.input);
  while (w.tick < e.from) step(w, script);
  const was = save(w), n = w.events.length, end = e.to - 30, tale = (): string => `${w.events.slice(n).map((x) => `${x.name} ${x.a} ${x.b}`).sort().join()} ${w.ids.size} ${places(w, s.hero)}`;
  while (w.tick < end) step(w, script);
  const own = tale();
  let same = true;
  restore(w, was);
  for (let on = was; same && w.tick < end;) {
    for (const m of s.moves) {
      while (w.tick < end) step(w, hold(w, m));
      same &&= tale() === own;
      restore(w, on);
    }
    for (let i = 0; i < 30 && w.tick < end; i++) step(w, script);
    on = save(w);
  }
  for (let i = 0; i < 20 && same; i++) {
    restore(w, was);
    const r = stream(3, i);
    for (let keys: string[] = [], next = w.tick; w.tick < end;) { if (w.tick >= next) { keys = s.moves[r() % s.moves.length]; next += 5 + (r() % 56); } step(w, hold(w, keys)); }
    same = tale() === own;
  }
  if (w.physics) freeLink(w);
  return same;
}

/** Of a scene's input files the longest whose expects hold and which meets a goal; `short`: there are some, but none lasts. */
export function playOf(file: string, text: string, mods: Mods): { best?: { input: string; ticks: number; from: string }; short: boolean } {
  const dir = dirname(resolve(file)), stem = basename(file, '.kiln');
  let best: { input: string; ticks: number; from: string } | undefined, short = false;
  for (const f of readdirSync(dir).filter((x) => x === `${stem}.input` || (x.startsWith(`${stem}.`) && x.endsWith('.input') && !existsSync(join(dir, x.replace(/\.input$/, '.kiln'))))).sort()) {
    const input = readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    try {
      const r = run(text, { input, file, mods, inputFile: f }), ticks = r.world.tick, goal = r.expects.some((e) => ['event', 'reach', 'gone'].includes(e.kind));
      if (r.world.physics) freeLink(r.world);
      if (r.ok && ticks < SHORT) short = true;
      if (r.ok && goal && ticks >= SHORT && (!best || ticks > best.ticks)) best = { input, ticks, from: f };
    } catch { /* not a play of it */ }
  }
  return { best, short };
}

/** What `playtest` says of the time with nothing to do, a line each, and how many such times there are. */
export function quietLines(file: string, text: string, mods: Mods, scripts: string): { lines: string[]; n: number; spans: Empty[] } {
  const { best, short } = playOf(file, text, mods), name = basename(file), keys = keysOf(text, file, scripts), first = parseScene(text, file).world;
  // What a mouse or another player does is not tried, so nothing can be said of a game that has them.
  const besides = pointed(scripts) ? 'a script reads the mouse' : first.query('button').some((id) => !first.get(id, 'button')!.key) ? 'a button is pressed with the mouse' : keys.players > 1 ? 'more than one plays' : '';
  if (besides) return { n: 0, spans: [], lines: [`quiet: not looked at: ${besides}`] };
  if (!best) return { n: 0, spans: [], lines: short ? [] : [`quiet: not looked at, for it needs a play to follow: an input file of ${name} whose expects hold (solve writes one)`] };
  const s = sceneOf(text, file, mods, scripts, best.input);
  if (!s?.way) return { n: 0, spans: [], lines: [] };
  const spans = empties(s), rows = text.split('\n'), spot = (p: P): string => (first.query('eye').length ? p : p.slice(0, 2)).map((v) => fmtFx(Math.round(v / 6554) * 6554).replace(/(\.\d).*/, '$1')).join(',');
  const lineOf = (n: string): number => rows.findIndex((l) => new RegExp(`^(entity|prefab) ${n.replace(/[^\w-]/g, '')}(\\s|$)`).test(l)) + 1;
  return {
    n: spans.length, spans,
    lines: spans.map((e) => {
      // What it comes to at last, and where that is written: the thing to bring nearer.
      const thing = e.then?.split(' ').slice(1).find((n) => n !== s.hero && lineOf(n) > 0), at = thing ? `${name}:${lineOf(thing)}` : `${name}:${lineOf(s.hero)}`;
      return `quiet ${((e.to - e.from) / s.hz).toFixed(1)} s, ticks ${e.from}-${e.to} of ${best.from}: ${s.hero} goes from ${spot(e.where)} to ${spot(e.until)}, nothing happens and no key changes anything but where it is${e.then ? `, until '${e.then}'` : ''}. If that is not meant: put something on that way, or shorten it (${at}${thing ? ` ${thing}` : ''})`;
    }),
  };
}
