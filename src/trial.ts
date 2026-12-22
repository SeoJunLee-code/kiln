// kiln trial: a tester's own fast plays. The same plan a tester writes for the TTVG play box
// (scripts/ttvg/playbox.ts: keys and clicks at times, pictures at times), played without a
// clock: the engine plays it the way the player page does (src/prove.ts Player, the page model
// `kiln prove` uses, held to the page by tests/prove.test.ts and tests/screen.test.ts), as fast as
// the machine goes, and the pictures are drawn by the player page itself at the same ticks.
//
// What it adds to the play box, for a tester who did not build the game:
// - time: a 3-minute plan takes a few seconds, so plays cost little;
// - text: each shot also comes as a line (the text on the screen, the colour that covers most of
//   it, the state hash), and `every` gives such a line every N ms without a picture;
// - seek: an event that asks the engine to find a play, from that moment, after which a text
//   shows (and, if asked, during which another never shows): `{"t": 1200, "seek": {"see": "1000 m",
//   "avoid": "Run over", "keys": ["Space"]}}`. The engine tries plays made of steps (`step` ms,
//   default 250), each holding one of `keys` or none (`choices`: the keys held together in each
//   step instead, e.g. [["ArrowUp"], ["ArrowUp", "ArrowLeft"]]), keeping `width` plays a step (24)
//   and trying at most `tries` plays (10000) up to `within` ms (120000); the count ends it, so the
//   same seek finds the same play on any machine. In a race it keeps the plays furthest on; in any
//   other game it has no idea of progress, so NOT SEEN is about the plays tried, not about the
//   game. A search that gets nowhere new stops early and says so, unless `tries` is given. The plan goes on from the moment it found (later times count from there);
// - replay: OUT/plan.json is the play with every key spelled out, for the play box as it is
//   (real time, a real browser), and OUT/evidence.json is the play as `kiln prove --replay` and
//   `kiln run --input` play it again, with the state hash of each scene's part.
//
// The tester still decides: it writes the plans and the goals from the spec, it reads the
// pictures and the lines, and nothing here says whether a check holds. The page's picture and
// the engine's model are compared at every shot (state hash): a difference is printed.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ONE } from './fx.ts';
import { ordered, ours, progress, raceOf } from './car.ts';
import { Game, Player } from './prove.ts';
import { hash } from './sim.ts';
import type { Evidence, Seen } from './prove.ts';
import type { World } from './world.ts';
import type { Browser } from './chrome.ts';
import { writeSheets } from './sheet.ts';

export const WIDTH = 960, HEIGHT = 540;
/** Game time a plan may cover (the play box allows 180000: a person's three minutes). */
export const MAX_END = 600000;
export const MAX_SHOTS = 40;
export const MAX_LINES = 600;
/** The developer page's side panel (web/index.html): the game's view is the page less this. */
const PANEL = 340;

/** Plan key names (the play box's) to the browser's KeyboardEvent.key. */
const KEY: Record<string, string> = { Space: ' ', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Shift: 'Shift', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', Minus: '-', Equal: '=', Plus: '+' };
for (let c = 65; c <= 90; c++) KEY[String.fromCharCode(c)] = String.fromCharCode(c + 32);
for (let d = 0; d <= 9; d++) KEY[String(d)] = String(d);
const NAME = Object.fromEntries(Object.entries(KEY).map(([n, k]) => [k, n]));

export interface Seek {
  /** Text that must show (a regular expression, matched against each line of text on the screen). */
  see: string;
  /** With a group in `see` that catches a number: it holds once that number is at least this. */
  least?: number;
  /** Text that must never show on the way (a play where it shows is dropped). */
  avoid?: string;
  /** Keys a play may hold: each choice holds one of them, or none (plan key names). Keys held before the seek that no choice names stay held. */
  keys: string[];
  /** Or the choices in full: each the keys held together for one step ([] is none). */
  choices?: string[][];
  /** ms a choice is held (default 250). */
  step?: number;
  /** Game ms from the seek's start the search looks (default 120000). */
  within?: number;
  /** Plays kept each step (default 24). */
  width?: number;
  /** Plays tried at most (default SEEK_TRIES, 10000): what ends a search, the same on any machine. Given, it also turns off the early stop (SEEK_STALL). */
  tries?: number;
}
export type PlanEvent =
  | { t: number; press: string; ms?: number }
  | { t: number; down: string }
  | { t: number; up: string }
  | { t: number; click: [number, number] }
  | { t: number; move: [number, number] }
  | { t: number; mousedown: [number, number] }
  | { t: number; mouseup: [number, number] }
  | { t: number; seek: Seek };
export interface Plan { end: number; shots: number[]; every?: number; events: PlanEvent[] }

type Step = { t: number; o: number } & ({ kind: 'down' | 'up'; key: string } | { kind: 'click' | 'move' | 'mousedown' | 'mouseup'; x: number; y: number } | { kind: 'seek'; seek: Seek } | { kind: 'shot' } | { kind: 'line' });

/** The plan checked and flattened into one timeline. Throws with a message a tester can act on. */
export function timeline(plan: Plan): Step[] {
  if (!plan || typeof plan.end !== 'number' || plan.end <= 0 || plan.end > MAX_END) throw new Error(`plan.end: milliseconds, 1 to ${MAX_END}`);
  if (!Array.isArray(plan.shots) || plan.shots.length > MAX_SHOTS) throw new Error(`plan.shots: 0 to ${MAX_SHOTS} times`);
  const key = (k: string): string => { if (!KEY[k]) throw new Error(`key ${k}: one of ${Object.keys(KEY).join(' ')}`); return k; };
  const point = (p: unknown): [number, number] => {
    if (!Array.isArray(p) || p.length !== 2 || p.some((v) => typeof v !== 'number' || v < 0) || p[0] >= WIDTH || p[1] >= HEIGHT) throw new Error(`point ${JSON.stringify(p)}: [x, y] inside ${WIDTH}x${HEIGHT}`);
    return p as [number, number];
  };
  const out: Step[] = [];
  let o = 0;
  const at = (_t: number): number => o++; // order of writing, to keep ties stable
  for (const s of plan.shots) { if (typeof s !== 'number' || s < 0 || s > plan.end) throw new Error(`shot ${s}: not within 0..end`); out.push({ t: s, o: 1e9 + at(s), kind: 'shot' }); }
  if (plan.every !== undefined) {
    if (typeof plan.every !== 'number' || plan.every < 50) throw new Error('plan.every: milliseconds, at least 50');
    if (plan.end / plan.every > MAX_LINES) throw new Error(`plan.every: at most ${MAX_LINES} lines (end / every)`);
    const shot = new Set(plan.shots);
    for (let t = 0; t <= plan.end; t += plan.every) if (!shot.has(t)) out.push({ t, o: 2e9 + at(t), kind: 'line' });
  }
  for (const e of plan.events ?? []) {
    if (typeof e.t !== 'number' || e.t < 0 || e.t > plan.end) throw new Error(`event at ${(e as PlanEvent).t}: not within 0..end`);
    const n = at(e.t);
    if ('press' in e) { out.push({ t: e.t, o: n, kind: 'down', key: key(e.press) }, { t: e.t + Math.max(16, e.ms ?? 100), o: n, kind: 'up', key: e.press }); }
    else if ('down' in e) out.push({ t: e.t, o: n, kind: 'down', key: key(e.down) });
    else if ('up' in e) out.push({ t: e.t, o: n, kind: 'up', key: key(e.up) });
    else if ('click' in e) { const [x, y] = point(e.click); out.push({ t: e.t, o: n, kind: 'click', x, y }); }
    else if ('move' in e) { const [x, y] = point(e.move); out.push({ t: e.t, o: n, kind: 'move', x, y }); }
    else if ('mousedown' in e) { const [x, y] = point(e.mousedown); out.push({ t: e.t, o: n, kind: 'mousedown', x, y }); }
    else if ('mouseup' in e) { const [x, y] = point(e.mouseup); out.push({ t: e.t, o: n, kind: 'mouseup', x, y }); }
    else if ('seek' in e) {
      const s = e.seek;
      if (!s || typeof s.see !== 'string' || !s.see) throw new Error('seek.see: the text to reach (a regular expression)');
      for (const r of [s.see, s.avoid]) if (r !== undefined) try { new RegExp(r); } catch { throw new Error(`seek: ${r} is not a regular expression`); }
      if (s.least !== undefined && (typeof s.least !== 'number' || !/\((?!\?)/.test(s.see))) throw new Error('seek.least: a number, with a group in see that catches it, e.g. "Distance (\\d+) m"');
      if (s.choices) { if (!Array.isArray(s.choices) || !s.choices.length) throw new Error('seek.choices: a list of key lists'); s.choices.forEach((c) => c.forEach(key)); }
      else if (!Array.isArray(s.keys) || !s.keys.length) throw new Error('seek.keys: the keys a play may hold, e.g. ["Space"]');
      else s.keys.forEach(key);
      out.push({ t: e.t, o: n, kind: 'seek', seek: s });
    } else throw new Error(`event ${JSON.stringify(e)}: press, down, up, click, move, mousedown, mouseup or seek`);
  }
  // A shot or a line at the same time as an event comes after it; a seek comes after the other events of its moment.
  const rank = (s: Step): number => (s.kind === 'shot' || s.kind === 'line' ? 2 : s.kind === 'seek' ? 1 : 0);
  return out.sort((a, b) => a.t - b.t || rank(a) - rank(b) || a.o - b.o);
}

/** One line of what the screen shows. */
export function lineOf(s: Seen): string {
  const texts = s.read().split('\n').filter(Boolean).map((t) => t.replace(/\s+/g, ' ').trim());
  return `${texts.length ? texts.map((t) => JSON.stringify(t)).join(' ') : '(no text)'} | most ${s.dominant()} | ${s.shapes().length} shapes`;
}

interface SeekOut { player: Player; found: boolean; tried: number; why: string }

/** Plays tried at most when a seek does not say (`tries`): the count, not the clock, ends a search. */
export const SEEK_TRIES = 10000;
/** The early stop: a search whose last SEEK_STALL plays reached fewer new places than one in a
 *  hundred ends there (counts again, so it ends at the same play on any machine). It holds only once
 *  SEEK_PLACES places were reached (a game where the player hardly moves may be one of waiting) or
 *  when the keys move nothing at the seek's start. Set from the seeks of the 2026-12-19 judge logs
 *  (docs/EXP-JUDGEBATCH-2026-12-19.ko.md): those that found their text by moving about reached about
 *  200 new places in as many plays. */
export const SEEK_STALL = 2000;
const SEEK_PLACES = 64;

/** `see` with its digits loosened ("Lap 2/3" also matches "Lap 1/3"), so a count on its way to the
 *  text sought shows as progress; undefined when that is no longer a regular expression. */
function onTheWay(see: string): RegExp | undefined {
  try { return new RegExp(see.replace(/\\.|\[[^\]]*\]|\{[\d,]*\}|\d+/g, (m) => (/^\d/.test(m) ? '\\d+' : m))); } catch { return undefined; }
}

/** Of the plays kept each step in a race, the share kept for being furthest on (the rest spread over places). */
const AHEAD = 3 / 4;

/** The player's car and how far it is in the race (src/car.ts progress, what places use), or undefined
 *  without a race or a player's car. */
function playerProgress(w: World): { key: number[]; lap: number; gate: number } | undefined {
  const race = raceOf(w), id = race ? ours(w).find((c) => { const v = w.get(c, 'car')!; return v.player === 1 && !v.path; }) : undefined;
  if (!race || id === undefined) return undefined;
  const c = w.get(id, 'car')!;
  return { key: progress(w, ordered(w, race.gates as string), id), lap: c.lap as number, gate: c.gate as number };
}

/** a before b, item by item (race progress keys: smaller is further on). */
const before = (a: number[], b: number[]): number => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

/**
 * A beam over plays: each step every kept play tries each choice for `step` ms; a play where
 * `avoid` shows is dropped, one where `see` shows is the answer. A choice holds one key of `keys`
 * or none (`choices` gives the keys held together instead); keys held before the seek that no
 * choice names stay held. Plays are told apart by where the keys move things (read from the
 * state: it only steers which plays are kept, the answer is read from the screen). When there are
 * more than `width`, the kept ones are spread over those places; in a game with a `race` and a
 * player's car, three quarters of them are instead the plays furthest on in the race (lap, gate,
 * how near the next gate: the key places use, src/car.ts progress), and a play that is not
 * found reports the furthest one. Without a race the search has no idea of progress: NOT SEEN says
 * which plays were tried, nothing about the game. Bounded by counts (`tries`, default SEEK_TRIES,
 * and `within`), so the same seek gives the same play anywhere; the wall-clock cap (`cap` s) is a
 * safety stop only, and a result it ends says it depends on this machine. A search that stops
 * getting anywhere new (no new place, no new text like `see` but for its digits, no gain in a
 * race: SEEK_STALL) ends early and says so, unless `tries` is given.
 */
export function seek(from: Player, s: Seek, cap = 120): SeekOut {
  const t0 = performance.now(), see = new RegExp(s.see), avoid = s.avoid ? new RegExp(s.avoid) : undefined;
  const choices = (s.choices ?? [[], ...s.keys.map((k) => [k])]).map((c) => c.map((k) => KEY[k]));
  const named = [...new Set(choices.flat())];
  const stepMs = s.step ?? 250, horizon = from.ms + (s.within ?? 120000), width = s.width ?? 24, maxTries = s.tries ?? SEEK_TRIES;
  const lines = (x: Seen): string[] => x.read().split('\n');
  const sees = (x: Seen): boolean => lines(x).some((l) => { const m = see.exec(l); return !!m && (s.least === undefined || Number(m[1]) >= s.least); });
  const dies = (x: Seen): boolean => !!avoid && lines(x).some((l) => avoid.test(l));
  if (sees(from.screen())) return { player: from.fork(), found: true, tried: 0, why: 'shows already' };
  const moved = from.keyed(choices);
  const place = (p: Player): number[] => moved.flatMap((id) => { const q = p.world.get(id, 'pos'); return q ? [Math.round((q.y as number) * 4 / ONE), Math.round((q.x as number) * 4 / ONE), Math.round(((q.z as number) ?? 0) * 4 / ONE)] : [0, 0, 0]; });
  const race = !!playerProgress(from.world), ahead = (p: Player): number[] => playerProgress(p.world)!.key;
  type Kept = { p: Player; at: number[]; k: string; ahead?: number[] };
  let front: Kept[] = [{ p: from.fork(), at: [], k: '' }], tried = 0, late = false;
  // The answer when none is found: the play furthest on in the race, else the one that lasted longest.
  let best = from.fork(), bestMs = from.ms, bestKey = race ? ahead(from) : [];
  const better = (q: Player, key: number[]): boolean => { const d = race ? before(key, bestKey) : 0; return d < 0 || (d === 0 && q.ms > bestMs); };
  const keepBest = (q: Player, key: number[]): void => { best.dispose(); best = q.fork(); bestMs = q.ms; bestKey = key; };
  const done = (r: SeekOut): SeekOut => { for (const f of front) f.p.dispose(); if (r.player !== best) best.dispose(); return r; };
  const furthest = (): string => {
    if (!race) return `the longest play lasted to ${Math.round(bestMs)} ms`;
    const pr = playerProgress(best.world)!;
    return `the furthest play: lap ${pr.lap}, gate ${pr.gate}, at ${Math.round(bestMs)} ms, ${lineOf(best.screen())}`;
  };
  // What the early stop reads: places reached (one unit), texts on the way to `see`, and after each step the count of both.
  const near = onTheWay(s.see), reached = new Set<string>(), texts = new Set<string>();
  let marks: { tried: number; places: number }[] = [{ tried: 0, places: 0 }], stalled = 0;
  while (front.length) {
    let gain = false;
    const next: Kept[] = [], keys = new Set<string>();
    for (const f of front) {
      for (let ci = 0; ci < choices.length; ci++) {
        if (tried >= maxTries) break;
        if (performance.now() - t0 > cap * 1000) { for (const x of next) x.p.dispose(); return done({ player: best, found: false, tried, why: `stopped by the safety clock (${cap} s) after ${tried} plays, before the ${maxTries} plays it may try: the result depends on this machine; ${furthest()}` }); }
        const q = f.p.fork(); tried++;
        for (const k of named) if (!choices[ci].includes(k)) q.keyUp(k);
        for (const k of choices[ci]) q.keyDown(k);
        const end = q.ms + stepMs - 1e-6;
        let hit = false, dead = false;
        while (q.ms < end) { q.frame(); const x = q.screen(); if (sees(x)) { hit = true; break; } if (dies(x)) { dead = true; break; } }
        if (hit) { for (const x of next) x.p.dispose(); return done({ player: q, found: true, tried, why: `found after ${tried} plays` }); }
        if (dead) { q.dispose(); continue; }
        const key = race ? ahead(q) : [];
        if (q.ms >= horizon) { late = true; if (better(q, key)) keepBest(q, key); q.dispose(); continue; }
        const at = place(q), k = `${at.join(',')}|${ci}`;
        if (keys.has(k)) { q.dispose(); continue; }
        keys.add(k);
        reached.add(at.map((v) => Math.floor(v / 4)).join());
        if (near) for (const l of lines(q.screen())) if (!texts.has(l) && near.test(l)) { texts.add(l); gain = true; }
        if (race && before(key, bestKey) < 0) gain = true;
        if (race && better(q, key)) keepBest(q, key);
        next.push({ p: q, at, k, ahead: race ? key : undefined });
        q.layBy();
      }
    }
    for (const f of front) f.p.dispose();
    if (!race && next.length && next[0].p.ms > bestMs) keepBest(next[0].p, []);
    let keep = next;
    if (next.length > width) {
      // In a race the furthest on first, then (and without a race, all) spread over places in place order.
      const chosen = new Set<Kept>(race ? [...next].sort((a, b) => before(a.ahead!, b.ahead!) || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0)).slice(0, Math.round(width * AHEAD)) : []);
      const rest = next.filter((x) => !chosen.has(x)), room = width - chosen.size;
      rest.sort((a, b) => { for (let i = 0; i < a.at.length; i++) if (a.at[i] !== b.at[i]) return a.at[i] - b.at[i]; return a.k < b.k ? -1 : 1; });
      for (let i = 0; i < room; i++) chosen.add(rest[room === 1 ? 0 : Math.round((i * (rest.length - 1)) / (room - 1))]);
      keep = [...chosen];
      next.forEach((x) => { if (!chosen.has(x)) x.p.dispose(); });
    }
    front = keep;
    if (tried >= maxTries) break;
    if (gain) marks = [];
    marks.push({ tried, places: reached.size });
    while (marks.length > 1 && tried - marks[1].tried >= SEEK_STALL) marks.shift();
    if (s.tries === undefined && front.length && tried - marks[0].tried >= SEEK_STALL && (reached.size - marks[0].places) * 100 < SEEK_STALL && (!moved.length || reached.size >= SEEK_PLACES)) { stalled = tried - marks[0].tried; break; }
  }
  const stuck = `stopped early after ${tried} plays: ${moved.length ? `the last ${stalled} reached almost no new place (${reached.size} in all)` : 'the keys move nothing at the moment this seek starts (a title, a countdown?), so every play looks the same'}; the same seek gives the same answer again, so change it (start it at another moment, "avoid" the text that shows when a play is stuck, other keys or step, a nearer text)`;
  const why = stalled ? stuck : tried >= maxTries ? `not found in ${tried} plays (the limit, "tries")` : late ? `not found within ${s.within ?? 120000} ms` : `not found: every play tried (${tried}) showed ${s.avoid} first`;
  return done({ player: best, found: false, tried, why: `${why}; ${furthest()}` });
}

export interface Shot { t: number; ms: number; tick: number; segment: number; hash: string; line: string; file?: string; page?: string; renderer?: string }
export interface TrialResult { lines: string[]; shots: Shot[]; evidence: Evidence; plan: { end: number; shots: number[]; events: object[] }; errors: string[]; ms: number }

/** The play as the play box takes it: every key and click spelled out, in whole ms. */
function explicit(ev: Evidence, shots: number[]): { end: number; shots: number[]; events: object[] } {
  const events = ev.acts.flatMap((a): object[] => {
    const t = Math.floor(a.t + 1e-6); // an act is at a frame; the frame before is 16 ms earlier, so the whole ms below it replays at the same frame
    if (a.e === 'down') return [{ t, down: NAME[a.key] ?? a.key }];
    if (a.e === 'up') return [{ t, up: NAME[a.key] ?? a.key }];
    if (a.e === 'click') return [{ t, click: [a.x, a.y] }];
    if (a.e === 'move') return [{ t, move: [a.x, a.y] }];
    if (a.e === 'press') return [{ t, mousedown: [a.x, a.y] }];
    if (a.e === 'release') return [{ t, mouseup: [a.x, a.y] }];
    return [];
  });
  return { end: Math.floor(ev.end.ms + 1e-6), shots, events };
}

/** Where a trial's time went, in ms per stage, added up when `stages` is given (bench/judgestages.ts). */
export type Stages = Record<string, number>;

/** Play a plan; pictures from the player page unless `pictures` is false. */
export async function trial(dir: string, plan: Plan, out: string, o: { pictures?: boolean; scene?: string; stages?: Stages; browser?: () => Promise<Browser>; sheets?: boolean } = {}): Promise<TrialResult> {
  const t0 = performance.now();
  const st = o.stages, lap = (k: string, from: number): number => { const now = performance.now(); if (st) st[k] = (st[k] ?? 0) + now - from; return now; };
  const steps = timeline(plan);
  let at = performance.now();
  const game = await Game.open(dir, o.scene);
  at = lap('game.open', at);
  let p = Player.open(game);
  at = lap('player.open', at);
  const lines: string[] = [], shots: Shot[] = [];
  let shift = 0; // ms a seek moved the rest of the plan by
  const go = (t: number): void => { while (p.ms < t + shift - 1e-6) p.frame(); };
  const stamp = (t: number): string => `t=${t}${shift ? ` (${Math.round(t + shift)})` : ''}`;
  try {
    for (const s of steps) {
      at = performance.now();
      go(s.t);
      at = lap('sim', at);
      if (s.kind === 'down') p.keyDown(KEY[s.key]);
      else if (s.kind === 'up') p.keyUp(KEY[s.key]);
      else if (s.kind === 'click') p.click(s.x, s.y);
      else if (s.kind === 'move') p.move(s.x, s.y);
      else if (s.kind === 'mousedown') p.mouseDown(s.x, s.y);
      else if (s.kind === 'mouseup') p.mouseUp(s.x, s.y);
      else if (s.kind === 'seek') {
        const before = p.ms, from = stamp(s.t), r = seek(p, s.seek);
        p.dispose(); p = r.player;
        shift += p.ms - before;
        lines.push(`seek ${JSON.stringify(s.seek.see)}${s.seek.least !== undefined ? ` >= ${s.seek.least}` : ''} from ${from}: ${r.found ? `seen at ${Math.round(p.ms)} ms` : 'NOT SEEN'} (${r.why}); later times count from ${Math.round(p.ms)} ms`);
        at = lap('seek', at);
        if (!r.found) { lines.push(`plan stopped after the seek: ${lineOf(p.screen())}`); break; }
      } else {
        // The page draws after it steps, so a person never sees a scene's tick 0: shown is tick 1.
        const f = p.world.tick === 0 ? p.fork() : p;
        if (f !== p) f.frame();
        const seen = f.screen(), h = hash(f.world);
        const shot: Shot = { t: s.t, ms: Math.floor(p.ms + 1e-6), tick: f.world.tick, segment: f.segments.length, hash: h, line: lineOf(seen) };
        if (f !== p) f.dispose();
        if (s.kind === 'shot') { shot.file = `shot-${String(s.t).padStart(6, '0')}.png`; shots.push(shot); }
        lines.push(`${s.kind === 'shot' ? 'shot' : 'line'} ${stamp(s.t)} tick=${shot.tick} hash=${h} ${shot.line}${shot.file ? `  ${shot.file}` : ''}`);
        lap('screen', at);
      }
    }
    at = performance.now();
    if (!lines.at(-1)?.startsWith('plan stopped')) go(plan.end);
    lap('sim', at);
  } catch (e) { lines.push(`error: ${(e as Error).message.split('\n')[0]}`); }
  at = performance.now();
  const evidence = p.evidence(), errors = p.started();
  p.dispose();
  at = lap('evidence', at);
  mkdirSync(out, { recursive: true });
  const replayable = explicit(evidence, shots.map((s) => s.ms));
  writeFileSync(join(out, 'plan.json'), JSON.stringify(replayable) + '\n');
  if (replayable.end > 180000 || !replayable.shots.length) lines.push(`note: plan.json ${replayable.end > 180000 ? `runs ${replayable.end} ms, past the play box's 180000` : 'has no shot; the play box wants at least one'}`);
  writeFileSync(join(out, 'evidence.json'), JSON.stringify(evidence, null, 1) + '\n');
  lap('write', at);
  if (o.pictures !== false && shots.length) {
    await draw(dir, evidence, shots, out, lines, st, o.browser);
    // Several pictures also come as contact sheets (src/sheet.ts): one file to open instead of one per shot.
    const drawn = shots.filter((s) => s.page);
    if (o.sheets !== false && drawn.length > 1) {
      at = performance.now();
      lines.push(...writeSheets(out, drawn.map((s) => s.file!), (f) => `t=${drawn.find((s) => s.file === f)!.t}`));
      lap('sheets', at);
    }
  }
  writeFileSync(join(out, 'log.txt'), errors.join('\n') + (errors.length ? '\n' : ''));
  return { lines, shots, evidence, plan: replayable, errors, ms: performance.now() - t0 };
}

/** The pictures, drawn by the player page: one page per scene part, stepped to each shot's tick. */
async function draw(dir: string, ev: Evidence, shots: Shot[], out: string, lines: string[], st?: Stages, shared?: () => Promise<Browser>): Promise<void> {
  const lap = (k: string, from: number): number => { const now = performance.now(); if (st) st[k] = (st[k] ?? 0) + now - from; return now; };
  let at = performance.now();
  const { GPU_SWITCHES, openPlayer } = await import('./look.ts');
  const { launch } = await import('./chrome.ts');
  at = lap('draw.import', at);
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-trial-'));
  // A browser shared by the plays of one call (trialCommand) is closed by its owner.
  const browser = shared ? await shared() : await launch({ args: GPU_SWITCHES });
  at = lap('browser.launch', at);
  try {
    for (let i = 0; i < ev.segments.length; i++) {
      const mine = shots.filter((s) => s.segment === i);
      if (!mine.length) continue;
      const seg = ev.segments[i], input = join(tmp, `part-${i}.input`);
      writeFileSync(input, seg.input || '\n');
      at = performance.now();
      const pl = await openPlayer(join(resolve(dir), seg.scene), { inputFile: input, browser, closePage: true, width: WIDTH + PANEL, height: HEIGHT, ...(seg.keep ? { query: `keep=${encodeURIComponent(seg.keep)}` } : {}) });
      at = lap('page.open', at);
      try {
        for (const s of mine) {
          // The page's own clock splits stepping (runTo) from drawing and encoding (shot); the rest of the call is the DevTools trip.
          const r = await pl.page.eval<{ renderer: string; png: string; hash: string; ms: number[] }>(`(async () => { const a = performance.now(); const hash = kiln.runTo(${s.tick}); const b = performance.now(); const x = await kiln.shot(); return { ...x, hash, ms: [b - a, performance.now() - b] }; })()`);
          const now = performance.now();
          if (st) { st['page.runTo'] = (st['page.runTo'] ?? 0) + r.ms[0]; st['page.shot'] = (st['page.shot'] ?? 0) + r.ms[1]; st['page.trip'] = (st['page.trip'] ?? 0) + now - at - r.ms[0] - r.ms[1]; }
          at = now;
          writeFileSync(join(out, s.file!), Buffer.from(r.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
          s.page = r.hash; s.renderer = r.renderer;
          if (r.hash !== s.hash) lines.push(`warning: ${s.file}: the page's state at tick ${s.tick} (hash ${r.hash}) is not the engine's (${s.hash})`);
          at = lap('png.write', at);
        }
        for (const e of pl.page.errors()) lines.push(`page: ${e}`);
      } finally { at = performance.now(); await pl.close(); lap('page.close', at); }
    }
  } finally { at = performance.now(); if (!shared) await browser.close(); rmSync(tmp, { recursive: true, force: true }); lap('browser.close', at); }
}

/**
 * `kiln trial GAMEDIR --plan PLAN.json [--plan MORE.json ...] --out DIR [--no-pictures] [--no-sheets] [--scene NAME.kiln]`
 * A plan file may hold one plan or a list of plans. One plan plays into DIR; several play one
 * after another into DIR/1, DIR/2, ... with one browser for all their pictures, and each is
 * printed under its own "== play N" line, so a tester runs all its plays in one call. What a play
 * printed is also kept whole in its folder's lines.txt, to read again without playing again.
 */
export async function trialCommand(args: string[], say?: (text: string) => void): Promise<{ text: string; code: number }> {
  const valued = ['--plan', '--out', '--scene'];
  const flag = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const dir = args.find((a, i) => !a.startsWith('--') && !(i > 0 && valued.includes(args[i - 1])));
  const planFiles = args.flatMap((a, i) => (a === '--plan' && args[i + 1] !== undefined ? [args[i + 1]] : [])), out = flag('--out');
  const usage = 'E K001 trial GAMEDIR --plan PLAN.json [--plan MORE.json ...] --out DIR [--no-pictures] [--no-sheets] [--scene NAME.kiln]\n';
  const no = (text: string): { text: string; code: number } => { say?.(text); return { text, code: 2 }; };
  if (!dir || !planFiles.length || !out) return no(usage);
  const plans: { plan: Plan; from: string }[] = [];
  for (const f of planFiles) {
    if (!existsSync(f)) return no(`E K001 no plan file ${f}\n`);
    let read: Plan | Plan[];
    try { read = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return no(`E K002 plan ${f}: ${(e as Error).message}\n`); }
    const list = Array.isArray(read) ? read : [read];
    for (let i = 0; i < list.length; i++) {
      const from = Array.isArray(read) ? `${f}[${i}]` : f;
      try { timeline(list[i]); } catch (e) { return no(`E K002 plan ${from}: ${(e as Error).message}\n`); }
      plans.push({ plan: list[i], from });
    }
  }
  if (!plans.length) return no('E K002 plan: the file holds an empty list\n');
  // KILN_TRIAL_STAGES=FILE adds one JSON line to FILE per play: where its time went (bench/judgestages.ts).
  const timesTo = process.env.KILN_TRIAL_STAGES;
  const pictures = !args.includes('--no-pictures'), sheets = !args.includes('--no-sheets'), many = plans.length > 1;
  let opened: Promise<Browser> | undefined;
  const browser = many ? async (): Promise<Browser> => {
    if (!opened) { const { GPU_SWITCHES } = await import('./look.ts'); const { launch } = await import('./chrome.ts'); opened = launch({ args: GPU_SWITCHES }); }
    return opened;
  } : undefined;
  const said: string[] = [];
  let failed = false;
  try {
    for (let n = 0; n < plans.length; n++) {
      const to = many ? join(out, String(n + 1)) : out, stages: Stages | undefined = timesTo ? {} : undefined;
      const r = await trial(dir, plans[n].plan, to, { pictures, sheets, scene: flag('--scene'), stages, browser });
      if (timesTo && stages) appendFileSync(timesTo, JSON.stringify({ ms: r.ms, uptime: performance.now(), stages, hash: r.evidence.end.hash }) + '\n');
      failed ||= r.lines.some((l) => l.startsWith('error:'));
      const part = [
        ...(many ? [`== play ${n + 1} (${plans[n].from}) -> ${to}`] : []),
        ...r.lines,
        `errors and warnings: ${r.errors.length ? '' : 'none'}`, ...r.errors.map((e) => `  ${e}`),
        `ok trial game_ms=${Math.round(r.evidence.end.ms)} machine_ms=${Math.round(r.ms)} hash=${r.evidence.end.hash} pictures=${r.shots.filter((s) => s.page).length} -> ${join(to, 'plan.json')} (the play box replays it), ${join(to, 'evidence.json')} (kiln prove --replay)`,
      ];
      writeFileSync(join(to, 'lines.txt'), part.join('\n') + '\n');
      said.push(...part);
      say?.(part.join('\n') + '\n');
    }
  } finally { if (opened) await (await opened).close(); }
  return { text: said.join('\n') + '\n', code: failed ? 1 : 0 };
}
