// What a play of a game is like, as far as it can be counted: where there is nothing to do, and where players lose.
// It says nothing of fun. A scene is played by three hands: an exact one, an ordinary one and a clumsy one, which
// see the same (each key a little way ahead, the Time Machine's own move) and differ in how late and how wrongly they
// press. They follow the way a play that meets the scene's goals went (its input file, or solve's answer); where there is
// none they only try to stay in the game. docs/PLAYFEEL-2026-12-22.ko.md has what is measured, and what was dropped.
//
// Everything is counted in ticks and plays, never by a clock, so the same game gives the same answer on every machine.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { keysOf, stream } from './fuzz.ts';
import { ONE, fmtFx } from './fx.ts';
import { restore, save } from './net.ts';
import { freeLink } from './physics.ts';
import { run, splitInput } from './run.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { INPUTS, parseInput, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import type { World } from './world.ts';

/** Ticks between two choices of keys, and how far each is looked ahead. */
const HOLD = 6, AHEAD = 45;
/** Ticks between two points of the way, and how many points on one may come at once. */
const GRID = 5, ONWARD = 18;
/** A play shorter than this is a title, an end screen or a test of a part. */
export const SHORT = 300;
export const PARTS = 12;
export interface Hand { name: string; late: number; slip: number }
export const HANDS: Hand[] = [{ name: 'exact', late: 0, slip: 0 }, { name: 'ordinary', late: 8, slip: 5 }, { name: 'clumsy', late: 15, slip: 15 }];

/** What only shows, or moves all the time: no news when it changes. */
const QUIET = new Set(['pos', 'vel', 'box', 'rot', 'quat', 'spin', 'sprite', 'anim', 'camera', 'eye', 'body', 'rigid', 'label', 'pin', 'sound', 'timer', 'ctrl', 'pace', 'drive', 'nav', 'light', 'mesh', 'trail', 'burst', 'overlay', 'look', 'walk']);
type P = [number, number, number];

export interface Way {
  input: string; ticks: number;
  /** where the hero was each GRID ticks */
  at: P[];
  /** by which point of the way the hero had taken which thing that stands still, and where it stood then */
  taken: [point: number, name: string, where: P][];
  /** the ticks something happened at */
  news: number[];
  ends: string[]; load?: string;
}
export interface Scene {
  text: string; file: string; mods: Mods; moves: string[][]; hero: string; start: number; hz: number;
  /** of them, those that each take the hero another way */
  steer: string[][];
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
const far = (a: P, b: P): number => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / ONE;
const mix = (h: number, v: number): number => Math.imul(h ^ (v | 0), 0x01000193);
/** Where everything is, as one number. */
function places(w: World): number {
  let h = 0x811c9dc5;
  for (const id of w.query('pos')) { const p = w.get(id, 'pos')!; h = mix(mix(mix(h, p.x as number), p.y as number), p.z as number); }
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

/** The scene as the hands need it. `input`: a play that meets its goals. Nothing when no key moves anything. */
export function sceneOf(text: string, file: string, mods: Mods, scripts: string, input?: string): Scene | undefined {
  const { moves } = keysOf(text, file, scripts);
  if (!moves.length) return undefined;
  const w = begin({ text, file, mods }), one = (c: string, ok: (id: number) => boolean = () => true): string | undefined => { const id = w.query(c).find(ok); return id === undefined ? undefined : w.names[id]!; };
  const s: Scene = { text, file, mods, moves, hero: '', start: w.tick, hz: w.hz, steer: [], rare: [] };
  // Without a play to look at, one that gets past a title: on the title a key that pauses the game does nothing yet.
  const play = input ?? '10 enter down\n12 enter up\n';
  s.moves = moves.filter((m) => !halts(s, m, play));
  const hero = one('ctrl', (id) => ((w.get(id, 'ctrl')!.player as number) || 1) === 1) ?? one('drive') ?? one('car', (id) => !w.get(id, 'car')!.path) ?? moved(s, play);
  if (w.physics) freeLink(w);
  if (hero === undefined) return undefined;
  s.hero = hero;
  s.steer = steers(s, play);
  s.rare = rareOf(s, input);
  if (input !== undefined) { const way = wayOf(s, input); if (!idle(s, way)) s.way = way; }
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

/** One of the moves for each way they take the hero, looked at in three places of the play. */
function steers(s: Scene, input: string): string[][] {
  const w = begin(s), script = parseInput(splitInput(input).input), way = s.moves.map(() => '');
  try {
    for (const until of [5, 60, 200]) {
      while (w.tick - s.start < until) step(w, script);
      const was = save(w);
      s.moves.forEach((m, i) => { for (let k = 0; k < 30; k++) { step(w, hold(w, m)); if (k % 6 === 5) way[i] += `${at(w, s.hero)} `; } restore(w, was); });
    }
  } finally { if (w.physics) freeLink(w); }
  return s.moves.filter((_, i) => way.indexOf(way[i]) === i).slice(0, 9);
}

/** The fields that change, but in no more than one tick of fifty, in the play that meets the goals and in one of random keys. */
function rareOf(s: Scene, input?: string): Scene['rare'] {
  const count = new Map<string, number>(), last = new Map<string, string | number>(), r = stream(1, 0);
  let ticks = 0;
  for (const own of [true, false]) {
    if (own && input === undefined) continue;
    const w = begin(s), script = own ? parseInput(splitInput(input!).input) : undefined;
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
function wayOf(s: Scene, input: string, ticks?: number): Way {
  const own: Way = { input: splitInput(input).input, ticks: 0, at: [], taken: [], news: [], ends: [] };
  let names = new Set<string>(), still = new Map<string, string>(), was = '', heard = 0, end: P | undefined;
  const each = (w: World): void => {
    const t = w.tick - s.start, h = at(w, s.hero), now = new Set(w.ids.keys()), state = stateOf(s, w);
    if (t % GRID === 0) own.at.push(h ?? own.at.at(-1) ?? [0, 0, 0]);
    if (t > 0) {
      let fresh = state !== was || w.events.length > heard;
      for (const n of names) if (!now.has(n)) { fresh = true; if (still.has(n)) own.taken.push([own.at.length - 1, n, h ?? own.at.at(-1)!]); }
      for (const n of now) if (!names.has(n)) fresh = true;
      if (fresh) own.news.push(t);
    } else for (const id of w.query('pos')) if (!w.has(id, 'vel') && !w.has(id, 'rigid')) still.set(w.names[id]!, '');
    for (; heard < w.events.length; heard++) if (w.events[heard].name === 'load') own.load ??= w.events[heard].a;
    names = now; was = state; own.ticks = t; if (h) end = h;
  };
  const r = run(s.text, { input, file: s.file, mods: s.mods, each, ticks });
  own.ends = [...new Set(r.world.events.filter((e) => e.tick > r.world.tick - 10).map((e) => e.name))];
  // Expects that read a later tick than the last thing that happens leave a tail in which nothing is left to play.
  if (ticks !== undefined) { if (r.world.physics) freeLink(r.world); return own; }
  const tail = own.news.at(-1) ?? own.ticks;
  if (own.load === undefined && tail > SHORT / 2 && own.ticks - tail > 60) {
    own.ticks = tail + 1; own.at.length = Math.min(own.at.length, Math.ceil(own.ticks / GRID) + 1);
    own.ends = [...new Set(r.world.events.filter((e) => e.tick - s.start > tail - 10 && e.tick - s.start <= tail).map((e) => e.name))];
  }
  // The end of it, which may be a few ticks past the last point.
  else if (end) own.at.push(end);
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

/** How far along the way the hero is, from point `i` on, now that it is at `h`. */
function along(way: Way, w: World, h: P | undefined, i: number, near: number): number {
  if (!h) return i;
  // What the way took and is still there holds it back.
  let most = Math.min(way.at.length - 1, i + ONWARD);
  for (const [p, n] of way.taken) if (p > i && p <= most && w.ids.has(n)) { most = p - 1; break; }
  for (let j = most; j > i; j--) if (far(h, way.at[j]) <= near) return j;
  return i;
}

/** What to press: `k` (keys, or the way's own from that tick of it on) for `on` ticks, then `then`. */
interface Plan { k: string[] | number; on: number; then: string[] }
export interface Lost { tick: number; point: number; how: 'gone' | 'moved' | 'opened' | 'stopped'; what: string[]; where: P }
export interface Played { hand: string; seed: number; ticks: number; point: number; won: boolean; /** it got no further for ten seconds */ stuck?: boolean; lost: Lost[]; keys: string }

/** One play. `cap`: the ticks it lasts at most where there is no way. */
export function playOnce(s: Scene, hand: Hand, seed: number, cap = 3600): Played {
  const w = begin(s), r = stream(seed, 77), way = s.way, me = w.ids.get(s.hero), b = me === undefined ? undefined : w.get(me, 'box');
  const size = b ? Math.max(b.w as number, b.h as number, b.d as number) / ONE : 1, near = Math.max(0.6, size * 0.75);
  const end = way ? way.ticks * 2 + 600 : cap, out: Played = { hand: hand.name, seed, ticks: 0, point: 0, won: false, lost: [], keys: '' };
  const guide = way && parseInput(way.input), held: string[][] = [];
  if (guide) { const h = new Set<string>(); for (let t = 0; t <= way.ticks; t++) { for (const [k, d] of guide.get(t + s.start) ?? []) { if (d) h.add(k); else h.delete(k); } held.push([...h].filter((k) => INPUTS.includes(k))); } }
  let point = 0, plan: Plan = { k: way ? 0 : [], on: AHEAD, then: [] }, since = 0, until = 0, again = 0, live = false, ended = false, on = 0, quiet = 0, before = places(w), last = at(w, s.hero), pace = 0.5;
  const waits: { t: number; plan: Plan }[] = [], told: string[] = [], ends = new Set<string>(), visits = new Map<string, number>();
  const steer = s.steer;
  const cell = (h?: P): string => (h ? h.map((v) => Math.floor(v / ONE)).join() : '');
  const keysAt = (p: Plan, i: number): string[] => (i >= p.on ? (p.then === p.k && i < p.on + 2 ? [] : p.then) : typeof p.k === 'number' ? held[Math.min(p.k + i, held.length - 1)] ?? [] : p.k);
  /** Is this step one no player makes: the hero gone, elsewhere at once, or another scene open than the way ends in? */
  const fell = (was: P | undefined, from: number, fast: number): Lost['how'] | undefined => {
    const h = at(w, s.hero);
    for (let i = from; i < w.events.length; i++) if (w.events[i].name === 'load') return way && w.events[i].a === way.load ? undefined : 'opened';
    if (!h) return was && !(way && point >= way.at.length - 2) ? 'gone' : undefined;
    if (was && far(was, h) > Math.max(1.5, fast * 4) && !(way && along(way, w, h, point, near) > point)) return 'moved';
    return undefined;
  };
  /** Does nothing move whatever is pressed? */
  const stands = (): boolean => {
    const was = save(w), p = places(w);
    try { return s.moves.every((m) => { if (m.includes('enter') || m.includes('escape')) return true; for (let i = 0; i < 12; i++) step(w, hold(w, m)); const same = places(w) === p; restore(w, was); return same; }); } finally { restore(w, was); }
  };
  /** The point of the way next to where it was. */
  const here = (h?: P): number => { let to = point, d = Infinity; if (way && h) for (let j = Math.max(0, point - 3); j < way.at.length && j <= point + ONWARD; j++) { const x = far(h, way.at[j]); if (x < d) { d = x; to = j; } } return to; };
  const choose = (): Plan => {
    const was = save(w), h0 = last, gate = way?.taken.find(([q, n]) => q > point && w.ids.has(n));
    let best: Plan = { k: [], on: AHEAD, then: [] }, score = -Infinity, came = point, safe = false;
    /** Tries it. Of the way's own keys: do they still take it along the way? */
    const look = (plan: Plan): boolean => {
      let prev = h0, p = point, bad = AHEAD, still = false, still0 = 0, x = 0, close = 7;
      for (let i = 0; i < AHEAD; i++) {
        const heard = w.events.length;
        step(w, hold(w, keysAt(plan, i)));
        const how = fell(prev, heard, pace);
        if (how) { bad = i; break; }
        prev = at(w, s.hero);
        if (way) {
          if (i % GRID === GRID - 1) { const q = along(way, w, prev, p, near); if (q > p) { p = q; close = 7; } }
          if (prev && i % 2) close = Math.min(close, far(prev, gate && p + 2 >= gate[0] ? gate[2] : way.at[Math.min(p + 2, way.at.length - 1)]));
        }
        if (w.events.length > heard && w.events[w.events.length - 1].name === 'load') { p = way ? way.at.length : p; break; }
        if (i === AHEAD - 12) still0 = places(w);
        if (i === AHEAD - 1) still = places(w) === still0;
      }
      if (way) x = p * 8 - close; else x = -(visits.get(cell(prev)) ?? 0) / 16 + (r() % 64) / 64;
      const v = bad * 1e5 - (live && still && !way ? 2e6 : !live && still ? 1e3 : 0) + x + (typeof plan.k === 'number' ? 0.01 : 0);
      restore(w, was);
      const to = way && typeof plan.k === 'number' ? way.at[Math.min(Math.round((plan.k + AHEAD) / GRID), way.at.length - 1)] : undefined, keeps = !!to && bad === AHEAD && (p >= way!.at.length || (!!prev && far(prev, to) < near));
      if (v > score) { score = v; best = plan; came = p; safe = bad === AHEAD; }
      return keeps;
    };
    // The way's own keys, from where it was next to here: the last time, and each time before.
    // What it does goes on as long as it keeps to the way: a play in step with the way stays in step.
    if (way) {
      const go: Plan = { k: typeof plan.k === 'number' ? plan.k + w.tick - s.start - since : point * GRID, on: AHEAD, then: [] };
      if (look(go) && typeof plan.k === 'number') return go;
      const next: Plan = { k: point * GRID, on: AHEAD, then: [] };
      if (look(next) && came > point) return next;
      if (h0) for (let j = Math.min(point + ONWARD, way.at.length - 1), n = 0; j >= 0 && n < 6; j--) if (j !== point && far(h0, way.at[j]) < near) { look({ k: j * GRID, on: AHEAD, then: [] }); n++; j--; }
    }
    // Each key held all the time, and let go of after a third of it: to stop short of a thing is a choice, too.
    for (const k of s.moves) { look({ k, on: AHEAD, then: [] }); if (k.length && steer.includes(k)) look({ k, on: AHEAD / 3, then: [] }); }
    // Where no one key gets it on, or out of trouble: one and then another.
    if ((way ? came <= point : !safe) && w.tick >= again) {
      again = w.tick + AHEAD / 3;
      for (const k of steer) for (const then of steer) if (then.length && !(way && came > point && safe)) look({ k, on: AHEAD / 3, then });
    }
    return best;
  };
  while (w.tick - s.start < end && !ended) {
    const t = w.tick - s.start;
    if (t >= until && t % HOLD === 0) {
      const slip = hand.slip > 0 && r() % 100 < hand.slip;
      waits.push({ t: t + (hand.late ? r() % (hand.late + 1) : 0), plan: slip ? { k: s.moves[r() % s.moves.length], on: AHEAD, then: [] } : choose() });
      // The first of two is carried through.
      const p = waits[waits.length - 1].plan;
      if (p.then.length) until = t + p.on;
    }
    while (waits.length && waits[0].t <= t) { plan = waits.shift()!.plan; since = t; }
    const now = hold(w, keysAt(plan, t - since)), heard = w.events.length;
    for (const [k, d] of now?.get(w.tick) ?? []) told.push(`${w.tick} ${k} ${d ? 'down' : 'up'}`);
    step(w, now);
    const how = fell(last, heard, pace), h = at(w, s.hero), p = places(w);
    if (!how && last && h) pace = Math.max(pace, Math.min(far(last, h), 1.5));
    for (let i = heard; i < w.events.length; i++) { ends.add(w.events[i].name); if (w.events[i].name === 'load') ended = true; }
    const lose = (x: Lost['how']): void => { const near2 = w.events.slice(heard); out.lost.push({ tick: w.tick, point: here(last), how: x, what: [...new Set(near2.map((e) => `${e.name} ${e.a} ${e.b}`))].slice(0, 6), where: last ?? [0, 0, 0] }); };
    if (how) {
      lose(how);
      if (how === 'gone') ended = true;
      // Back where it was: it goes on from the point of the way next to it.
      if (way && h) { let to = 0, d = Infinity; for (let j = 0; j <= point; j++) { const x = far(h, way.at[j]); if (x < d - 0.01) { d = x; to = j; } } point = to; }
    } else if (way && t % GRID === GRID - 1) point = along(way, w, h, point, near);
    if (point > out.point) { out.point = point; on = t; }
    // Ten seconds and no further: a player who does not find the way on.
    if (way && t - on > 10 * s.hz) { out.stuck = true; ended = true; }
    quiet = p === before ? quiet + 1 : 0;
    if (p !== before && t > 5) live = true;
    if (live && quiet === 10 && !ended && !(way && point >= way.at.length - 2) && stands()) { if (!way || way.load !== undefined || point < way.at.length / 2) { lose('stopped'); ended = true; } }
    before = p; last = h;
    if (!way) visits.set(cell(h), (visits.get(cell(h)) ?? 0) + 1);
    else if (way.load !== undefined ? w.events.some((e) => e.name === 'load' && e.a === way.load) : point >= way.at.length - 2 && way.ends.every((e) => ends.has(e))) { out.won = true; ended = true; }
  }
  out.ticks = w.tick - s.start; out.keys = told.join('\n') + '\n';
  if (w.physics) freeLink(w);
  return out;
}

/** `then`: what happens at the end of it, and the tick. */
export interface Empty { from: number; to: number; where: P; until: P; then?: string }
/**
 * Of the way: when is there nothing a key would change but where the hero is, for three seconds, and nothing happens?
 * `spans` holds only what may be told: neither the wait before the keys move the hero for the first time (a count to the
 * start), nor what comes after the last thing that happens (the game is over, or the play waits for an expect).
 */
export function empties(s: Scene, way = s.way!): { share: number; spans: Empty[]; ticks: number } {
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
    if (to - from >= 3 * s.hz) {
      const e = w.events.filter((x) => x.tick - s.start === (next ?? 0) - 1 || x.tick - s.start === next)[0];
      spans.push({ from: from + s.start, to: to + s.start, where: where[Math.round(from / EVERY)], until: where[Math.min(Math.round(to / EVERY), where.length - 1)], ...(e ? { then: [e.name, e.a, e.b].filter(Boolean).join(' ') } : {}) });
    }
    i = j;
  }
  if (w.physics) freeLink(w);
  spans.splice(0, spans.length, ...spans.filter((e) => still(s, way, e)));
  return { share: open.filter(Boolean).length / Math.max(1, open.length), spans, ticks: way.ticks };
}

/** Played all through with random keys, twenty times: does the same happen as when the way's own keys are pressed? One key for half a second does not come to a pit three steps off. */
function still(s: Scene, way: Way, e: Empty): boolean {
  const w = begin(s), script = parseInput(way.input);
  while (w.tick < e.from) step(w, script);
  const was = save(w), n = w.events.length, end = e.to - 30, tale = (): string => `${w.events.slice(n).map((x) => `${x.name} ${x.a} ${x.b}`).sort().join()} ${w.ids.size}`;
  while (w.tick < end) step(w, script);
  const own = tale();
  let same = true;
  for (let i = 0; i < 20 && same; i++) {
    restore(w, was);
    const r = stream(3, i);
    for (let keys: string[] = [], next = w.tick; w.tick < end;) { if (w.tick >= next) { keys = s.moves[r() % s.moves.length]; next += 5 + (r() % 56); } step(w, hold(w, keys)); }
    same = tale() === own;
  }
  if (w.physics) freeLink(w);
  return same;
}

export interface Feel {
  /** how far each hand came, 1 is to the end; how many of its plays came to the end */
  far: number[]; won: number[]; plays: number[];
  /** exact less clumsy */
  gap: number;
  /** the ordinary and the clumsy hand: of each part of the way, the plays that came into it and those that lost there */
  /** plays that ended because they got no further, with nothing lost: the hand may be what did not find the way */
  stuck: number;
  parts: { came: number; lost: number; of: Lost[] }[];
  /** the largest share of plays that lost in one part, and which */
  spot: number; spotAt: number;
  rise: number;
  empty: ReturnType<typeof empties>;
}
export function feel(s: Scene, plays = 40, seed = 1, hands = HANDS): Feel & { all: Played[] } {
  // A tick of a car or of rigid bodies costs a hundred times one without: ten plays say it there.
  if (/^\s+(car|rigid)\b/m.test(s.text)) plays = Math.min(plays, 10);
  const all: Played[] = [], total = s.way ? Math.max(1, s.way.at.length - 2) : 3600;
  // Where there is a way the exact hand has nothing to choose at random: one play of it is every play.
  for (const h of hands) for (let i = 0; i < (s.way && !h.late && !h.slip ? 1 : plays); i++) all.push(playOnce(s, h, seed + i));
  const of = (h: Hand): Played[] => all.filter((p) => p.hand === h.name), mean = (x: number[]): number => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length);
  // With no way, how far is how long.
  const how = (p: Played): number => (p.won ? 1 : Math.min(1, (s.way ? p.point : p.ticks) / total));
  const parts: Feel['parts'] = Array.from({ length: PARTS }, () => ({ came: 0, lost: 0, of: [] })), rest = all.filter((p) => p.hand !== hands[0].name);
  const partOf = (x: number): number => Math.min(PARTS - 1, Math.floor((x / total) * PARTS));
  for (const p of rest) {
    const top = p.won ? PARTS - 1 : partOf(s.way ? Math.max(p.point, ...p.lost.map((l) => l.point)) : p.ticks), lost = new Set<number>();
    for (const l of p.lost) { const i = partOf(s.way ? l.point : l.tick - s.start); lost.add(i); parts[i].of.push(l); }
    for (let i = 0; i <= top; i++) parts[i].came++;
    for (const i of lost) parts[i].lost++;
  }
  const rate = parts.map((p) => (p.came ? p.lost / p.came : NaN)), half = (a: number, b: number): number => mean(rate.slice(a, b).filter((x) => !Number.isNaN(x)));
  let spotAt = 0;
  parts.forEach((p, i) => { if (p.lost > parts[spotAt].lost) spotAt = i; });
  const f = hands.map((h) => mean(of(h).map(how)));
  // With no way: of the longest play of the exact hand.
  const longest = of(hands[0]).reduce((a, b) => (b.ticks > a.ticks ? b : a));
  return { far: f, won: hands.map((h) => of(h).filter((p) => p.won).length), plays: hands.map((h) => of(h).length), gap: f[0] - f[hands.length - 1], stuck: all.filter((p) => p.stuck).length, parts, spot: parts[spotAt].lost / Math.max(1, rest.length), spotAt, rise: half(PARTS / 2, PARTS) - half(0, PARTS / 2), empty: empties(s, s.way ?? wayOf(s, longest.keys, longest.ticks)), all };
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
  const { best, short } = playOf(file, text, mods), name = basename(file);
  if (!best) return { n: 0, spans: [], lines: short ? [] : [`quiet: not looked at, for it needs a play to follow: an input file of ${name} whose expects hold (solve writes one)`] };
  const s = sceneOf(text, file, mods, scripts, best.input);
  if (!s?.way) return { n: 0, spans: [], lines: [] };
  const { spans } = empties(s), rows = text.split('\n'), spot = (p: P): string => (p[2] ? p : p.slice(0, 2)).map((v) => fmtFx(Math.round(v / 6554) * 6554).replace(/(\.\d).*/, '$1')).join(',');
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
