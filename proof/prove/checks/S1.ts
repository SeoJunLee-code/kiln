// Screen checks for sealed spec S1 (a thrust runner, 2D side view). Written from the spec alone.
//
// Only keys go in and only the screen comes out. Things are found as a person finds them:
// - the distance: a number with "m" / "metres" or after "Distance", not on a "Best" line;
// - the coins: a number next to "coin(s)"; the best: a number after "Best" / "Record" / "High score";
// - the player: the drawn thing that keeps its horizontal place and moves up when Space is held
//   (two copies of the same moment, one holding Space, one not: the shape whose height differs);
// - the floor and ceiling: where the player comes to rest falling and rising;
// - world things: shapes that move left; a bar keeps its height, a sweeper moves up or down;
//   a coin is what vanishes as the player meets it while the coin count goes up.
// Plays that a person would try many times (survive past 1000 m, touch a coin, die on a
// sweeper) are found by a beam search over "hold Space or not" every 0.2 s, kept spread over the
// player's heights; the found play, replayed from the program's start, is the witness.
import type { Checks, Item, Player, Seen, Verdict } from '../../../src/prove.ts';
import { colorDistance, OutOfTime } from '../../../src/prove.ts';

const SP = ' ';
/** Wall-clock safety cap for one search, seconds: past it the row is 'unknown' (OutOfTime), never judged. */
const CAP_S = 60;
const RE_OVER = /run\s*over/i, RE_NEW = /new\s+best/i, RE_ENTER = /press\s+enter/i, RE_PAUSED = /\bpaused\b/i;
const BESTW = '(?:best|record|high\\s*-?\\s*score|hi-?\\s*score)';
const RE_BEST = new RegExp(`${BESTW}\\b\\D{0,16}?(\\d+(?:\\.\\d+)?)`, 'i');
const RE_BEST_STRIP = new RegExp(`${BESTW}\\b\\D{0,16}?\\d+(?:\\.\\d+)?\\s*(?:m\\b|meters?|metres?)?`, 'gi');

// ------------------------------------------------------------------ reading the screen

const lines = (s: Seen): string[] => s.texts().map((t) => t.text!);
const snip = (s: Seen, n = 160): string => JSON.stringify(s.read().replace(/\n/g, ' | ').slice(0, n));
const over = (s: Seen): boolean => s.has(RE_OVER);
function distOf(s: Seen): number | undefined {
  for (const t of lines(s)) {
    const x = t.replace(RE_BEST_STRIP, ' ');
    const m = /(\d+(?:\.\d+)?)\s*(?:m|meters?|metres?)(?![a-z])/i.exec(x) ?? /\b(?:dist(?:ance)?|metres?|meters?)\b\D{0,4}(\d+(?:\.\d+)?)/i.exec(x);
    if (m) return +m[1];
  }
  return undefined;
}
function coinsOf(s: Seen): number | undefined {
  for (const t of lines(s)) {
    const x = t.replace(RE_BEST_STRIP, ' ');
    const m = /coins?\b\D{0,4}(\d+)/i.exec(x) ?? /(\d+)\s*coins?\b/i.exec(x);
    if (m) return +m[1];
  }
  for (const t of lines(s)) { const m = /^\s*[x×]\s*(\d+)\s*$/i.exec(t); if (m) return +m[1]; }
  return undefined;
}
function bestOf(s: Seen): number | undefined {
  for (const t of lines(s)) { const m = RE_BEST.exec(t); if (m) return +m[1]; }
  return undefined;
}

interface Box { x: number; y: number; w: number; h: number }
/** The player as found on the screen: an id that is stable while it lasts, and its size. */
interface Fig { id: number; x: number; w: number; h: number }
const figIn = (s: Seen, f: Fig): Item | undefined => s.items.find((i) => i.id === f.id && i.kind !== 'text');
const overlap = (a: Box, b: Box, tol = 0): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + tol) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + tol);
/** What is drawn behind the world: large both ways (a game may draw it smaller than the view, with the rest of the page around it). */
const behind = (s: Seen, i: Item): boolean => i.w >= s.width * 0.25 && i.h >= s.height * 0.35;
/** Drawn things that belong to the world (not text, not the screen layer, not what is behind it, not as wide as the view). */
const worldShapes = (s: Seen, f?: Fig): Item[] => s.shapes().filter((i) => !i.pinned && i.w < s.width * 0.45 && !behind(s, i) && (!f || i.id !== f.id));
const median = (v: number[]): number => { if (!v.length) return 0; const a = v.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const r1 = (n: number): number => Math.round(n * 10) / 10;

// ------------------------------------------------------------------ playing

/** From the title: Enter, and wait for a run (a distance on the screen, no "Press Enter"). */
function startRun(p: Player): boolean {
  p.wait(0.5);
  for (let k = 0; k < 3; k++) {
    p.tap('Enter');
    if (p.until((s) => distOf(s) !== undefined && !over(s) && !s.has(RE_ENTER), 1)) return true;
  }
  return false;
}
/** Enter from the "Run over" panel, and wait for the new run: its first frame, which Enter is still held down in. */
function nextRun(p: Player): Seen | undefined {
  for (let k = 0; k < 3; k++) {
    let first: Seen | undefined;
    const see = (s: Seen): boolean => { if (!over(s) && distOf(s) !== undefined) first ??= s; return !first; };
    p.keyDown('Enter'); run(p, 0.08, see); p.keyUp('Enter');
    if (!first) run(p, 1, see);
    if (first) return first;
  }
  return undefined;
}
/** Steps p by `seconds`, showing each new frame. */
function run(p: Player, seconds: number, look?: (s: Seen) => boolean | void): boolean {
  const end = p.ms + seconds * 1000 - 1e-6;
  while (p.ms < end) { p.frame(); if (look && look(p.screen()) === false) return false; }
  return true;
}
/** The player: in two copies of this moment, one holding Space, the shape that ends up at another height but the same x. */
function findPlayer(p: Player): Fig | undefined {
  for (let k = 0; k < 6; k++) {
    const q = k ? p.fork() : p.fork();
    if (k) run(q, k * 0.3);
    const s0 = q.screen(), a = q.fork(), b = q.fork();
    run(a, 0.4); b.keyDown(SP); run(b, 0.4); b.keyUp(SP);
    const sa = a.screen(), sb = b.screen(), was = new Map(s0.shapes().map((i) => [i.id, i])), inA = new Map(sa.shapes().map((i) => [i.id, i]));
    let best: Item | undefined;
    for (const i of sb.shapes()) {
      const j = inA.get(i.id), o = was.get(i.id);
      if (!j || !o || i.pinned || Math.abs(i.x - j.x) > 0.5 || Math.abs(i.x - o.x) > 0.5 || Math.abs(i.y - j.y) < 2) continue;
      if (!best || i.w * i.h > best.w * best.h) best = i;
    }
    for (const x of [q, a, b]) x.dispose();
    if (best) return { id: best.id, x: best.x, w: best.w, h: best.h };
  }
  return undefined;
}
/** Where the player comes to rest: falling (no key) and rising (Space held). */
interface Band { floor: number; ceil: number; ph: number }
function bandOf(p: Player, f: Fig, s: Seen): Band {
  const rest = (hold: boolean): number | undefined => {
    // From several moments of the run (one may meet an obstacle on the way).
    for (const off of [0, 0.5, 1, 1.5, 2, 3]) {
      const q = p.fork(); run(q, off);
      if (over(q.screen())) { q.dispose(); break; }
      if (hold) q.keyDown(SP);
      let last = NaN, still = 0, at: number | undefined;
      run(q, 4, (s) => { const it = figIn(s, f); if (!it || over(s)) return false; const v = hold ? it.y : it.y + it.h; still = Math.abs(v - last) < 0.05 ? still + 1 : 0; last = v; if (still >= 20) { at = v; return false; } });
      q.dispose();
      if (at !== undefined) return at;
    }
    return undefined;
  };
  // Failing that, a drawn band as wide as the view: the floor's top in the lower part, the ceiling's bottom in the upper part.
  const wide = s.shapes().filter((i) => !i.pinned && i.w >= s.width * 0.6 && i.h < s.height * 0.4);
  const floorBand = wide.filter((i) => i.y > s.height * 0.6).map((i) => i.y).sort((x, y) => x - y)[0];
  const ceilBand = wide.filter((i) => i.y + i.h < s.height * 0.4).map((i) => i.y + i.h).sort((x, y) => y - x)[0];
  return { floor: rest(false) ?? floorBand ?? s.height, ceil: rest(true) ?? ceilBand ?? 0, ph: f.h };
}

/** How long after the touch a run's end may be seen: the page opens the next scene 0.6 s after a game asks for it. */
const LAG = 0.7;
/** Does the player's shape meet something of the world on this frame? */
function meets(s: Seen, f: Fig, id?: number): boolean {
  const me = figIn(s, f);
  return !!me && worldShapes(s, f).some((i) => (id === undefined || i.id === id) && Math.min(me.x + me.w, i.x + i.w) - Math.max(me.x, i.x) > 1 && Math.min(me.y + me.h, i.y + i.h) - Math.max(me.y, i.y) > 1);
}
interface Beam {
  /** Each choice is the keys held for one step. */
  choices: string[][]; step: number; seconds: number; width: number;
  /** Plays tried at most (a count: the verdict never depends on the machine's speed). */
  tries: number;
  goal: (s: Seen) => boolean; alive: (s: Seen) => boolean; fig?: Fig;
  /** Plays at one height with other speeds are kept apart. */
  speeds?: boolean;
}
interface BeamOut { found: boolean; path: number[]; why: string; tried: number }
function setKeys(q: Player, was: string[], now: string[]): void {
  for (const k of was) if (!now.includes(k)) q.keyUp(k);
  for (const k of now) if (!was.includes(k)) q.keyDown(k);
}
/**
 * A beam search over choices, spread over the player's heights (one play per height band and
 * held keys each round). Returns the path (choice indices) of the play that met the goal, or of
 * the one that lasted longest.
 */
function beam(start: Player, o: Beam): BeamOut {
  const t0 = performance.now();
  const cap = (): void => { if (performance.now() - t0 > CAP_S * 1000) throw new OutOfTime(`a search ran past its ${CAP_S} s safety cap after ${tried} plays`); };
  let front: { p: Player; path: number[]; held: string[]; met: number }[] = [{ p: start.fork(), path: [], held: [], met: 0 }];
  let tried = 0, rounds = 0, lastBest = front[0];
  const maxRounds = Math.ceil(o.seconds / o.step);
  while (front.length && rounds < maxRounds) {
    rounds++;
    const next: { p: Player; path: number[]; held: string[]; key: number; met: number }[] = [], keys = new Set<string>();
    for (const c of front) {
      for (let ci = 0; ci < o.choices.length; ci++) {
        if (tried >= o.tries) break;
        cap();
        const q = c.p.fork(); tried++;
        setKeys(q, c.held, o.choices[ci]);
        let hit = false, dead = false, met = c.met - o.step, y0 = 0, y1 = 0;
        run(q, o.step, (s) => { if (o.goal(s)) { hit = true; return false; } if (!o.alive(s)) { dead = true; return false; } if (o.fig && meets(s, o.fig)) met = LAG; if (o.speeds) { y0 = y1; y1 = figIn(s, o.fig!)?.y ?? y1; } });
        const path = [...c.path, ci];
        if (hit) { for (const x of front) x.p.dispose(); for (const x of next) x.p.dispose(); return { found: true, path, why: `found after ${tried} plays`, tried }; }
        if (dead) { q.dispose(); continue; }
        const it = o.fig ? figIn(q.screen(), o.fig) : undefined, y = it ? it.y : 0, bucket = o.fig ? Math.round(y / (o.fig.h / 4)) : 0;
        const k = `${bucket}|${ci}${o.speeds ? `|${Math.round((y1 - y0) / (o.fig!.h / 16))}` : ''}`;
        if (keys.has(k)) { q.dispose(); continue; }
        keys.add(k);
        next.push({ p: q, path, held: o.choices[ci], key: y + ci * 0.01, met });
      }
    }
    // A game that ends in another scene shows its panel only LAG after the touch. A play that met something is
    // let go while there are others, and kept when there are none: it may have been a coin.
    const well = next.filter((x) => x.met <= 0);
    if (well.length && well.length < next.length) { for (const x of next) if (x.met > 0) x.p.dispose(); next.length = 0; next.push(...well); }
    if (next.length) lastBest = next[0];
    let keep = next;
    if (next.length > o.width) {
      next.sort((a, b) => a.key - b.key);
      const pick = new Set<number>();
      for (let i = 0; i < o.width; i++) pick.add(Math.round((i * (next.length - 1)) / (o.width - 1)));
      keep = next.filter((_, i) => pick.has(i));
      next.forEach((x, i) => { if (!pick.has(i)) x.p.dispose(); });
    }
    for (const x of front) if (!keep.includes(x as never)) x.p.dispose();
    front = keep;
    if (tried >= o.tries) break;
  }
  const path = lastBest.path;
  for (const x of front) x.p.dispose();
  const why = tried >= o.tries ? `${tried} plays (the limit)` : front.length ? `every play up to ${o.seconds} s` : `all ${tried} plays (${o.width} kept a round, Space or not every ${o.step} s, spread over heights) ended by ${r1(path.length * o.step)} s`;
  return { found: false, path, why, tried };
}
/** Plays a path from a copy of `start` (deterministic: the same frames the search saw). */
function replayPath(start: Player, o: { choices: string[][]; step: number }, path: number[], look?: (s: Seen) => boolean | void): Player {
  const q = start.fork();
  let held: string[] = [];
  for (const ci of path) { setKeys(q, held, o.choices[ci]); held = o.choices[ci]; if (!run(q, o.step, look)) break; }
  return q;
}

/** The last LAG of a play's frames, the newest last. */
const keepLast = (seen: Seen[], s: Seen): void => { seen.push(s); if (seen.length > LAG * 60) seen.shift(); };
/**
 * The thing touching the player on this frame (the world shape that overlaps it most, with a little slack), or on
 * the one before; or, for a panel that is another scene, what it met 0.6 s before (the world goes on until the page opens it).
 */
function toucher(s: Seen, f: Fig, before: Seen[] = []): Item | undefined {
  const then = before.find((x, i) => { const ago = before.length - i; return ago >= 33 && ago <= 40 && meets(x, f); });
  for (const sc of [s, ...before.slice(-1), ...(then ? [then] : [])]) {
    const me = figIn(sc, f);
    if (!me) continue;
    const tol = Math.max(2, f.h * 0.25);
    let best: Item | undefined, bo = 0;
    for (const i of worldShapes(sc, f)) {
      const o = overlap({ x: me.x - tol / 2, y: me.y - tol / 2, w: me.w + tol, h: me.h + tol }, i);
      if (o > bo) { bo = o; best = i; }
    }
    if (best) return best;
  }
  return undefined;
}

// ------------------------------------------------------------------ the long run (shared)

interface Frame { ms: number; dist?: number; coins?: number; over: boolean; shapes: Item[]; colors?: Shares; me?: Item }
interface Long {
  ok: boolean; why: string; start?: Player; fig?: Fig; band?: Band; path: number[]; found: boolean;
  frames: Frame[]; reached: number; coinLooks: Set<string>; coinIds: Map<number, number[]>; width: number;
}
const CH = [[], [SP]], STEP = 0.2;
const look = (i: Item): string => `${i.kind}|${i.color}|${Math.round(i.w / 4)}|${Math.round(i.h / 4)}`;
/**
 * What the player picked up when the count rose at frame n: things drawn beside the player in one
 * of the 4 frames before, and 4 frames after no longer drawn, or drawn far off (a frame or two of lag is not seen;
 * a game may keep what was picked up somewhere at the side, to use it again).
 */
function pickedAt(fr: { shapes: Item[]; me?: Item }[], n: number, fig: Fig): Item[] {
  const after = fr[Math.min(fr.length - 1, n + 4)], still = new Map(after.shapes.map((i) => [i.id, i])), out = new Map<number, Item>();
  for (let k = Math.max(0, n - 4); k <= Math.min(fr.length - 1, n + 1); k++) {
    const me = fr[k].me;
    if (!me) continue;
    const near = { x: me.x - fig.h * 0.5, y: me.y - fig.h * 0.5, w: me.w + fig.h, h: me.h + fig.h };
    for (const i of fr[k].shapes) { const a = still.get(i.id); if ((!a || a.x > i.x + 1 || i.x - a.x > 4 * Math.max(40, fig.h) || Math.abs(a.y - i.y) > fig.h || Math.abs(a.w - i.w) > 1 || Math.abs(a.h - i.h) > 1) && i.id !== fig.id && overlap(i, near) > 0) out.set(i.id, i); }
  }
  return [...out.values()];
}
type Shares = [colour: string, share: number][];
/** The colours between floor and ceiling and how much each covers, over what is drawn behind the world, if that is not the whole view. */
function bandColors(s: Seen, b: Band): Shares {
  const n = new Map<string, number>(), top = Math.max(0, b.ceil), bot = Math.min(s.height, b.floor), back = s.shapes().filter((i) => !i.pinned && behind(s, i)).sort((x, y) => y.w * y.h - x.w * x.h)[0];
  const x0 = Math.max(0, back?.x ?? 0), x1 = Math.min(s.width, back ? back.x + back.w : s.width);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 16; i++) { const c = s.colorAt(x0 + ((i + 0.5) * (x1 - x0)) / 16, top + ((j + 0.5) * (bot - top)) / 8); n.set(c, (n.get(c) ?? 0) + 1 / 128); }
  return [...n].sort((x, y) => y[1] - x[1]);
}
/** What of the background is another colour: the one that lost most and the one that gained most, when a fifth of the space changed (what flies past covers less; a skyline that stays may cover most). */
function recoloured(a: Shares | undefined, b: Shares | undefined): { from: string; to: string; share: number } | undefined {
  if (!a || !b) return undefined;
  const of = (x: Shares, c: string): number => x.filter(([d]) => colorDistance(c, d) < 20).reduce((m, [, v]) => m + v, 0);
  const lost = a.map(([c]) => [c, of(a, c) - of(b, c)] as const).sort((x, y) => y[1] - x[1])[0], got = b.map(([c]) => [c, of(b, c) - of(a, c)] as const).sort((x, y) => y[1] - x[1])[0];
  return lost[1] >= 0.2 && got[1] >= 0.2 ? { from: lost[0], to: got[0], share: Math.min(lost[1], got[1]) } : undefined;
}

function makeLong(c: Checks): Long {
  const out: Long = { ok: false, why: '', path: [], found: false, frames: [], reached: 0, coinLooks: new Set(), coinIds: new Map(), width: 0 };
  const p = c.open();
  if (!startRun(p)) { out.why = `no run started after Enter: ${snip(p.screen())}`; return out; }
  const fig = findPlayer(p);
  if (!fig) { out.why = `no figure moves up when Space is held: ${snip(p.screen())}`; return out; }
  const band = bandOf(p, fig, p.screen());
  Object.assign(out, { start: p, fig, band, width: p.screen().width });
  const far = (width: number, speeds = false): BeamOut => beam(p, { choices: CH, step: STEP, seconds: 420, width, speeds, tries: 60000, fig, goal: (s) => !over(s) && (distOf(s) ?? 0) >= 1020, alive: (s) => !over(s) });
  // That a narrow search ran out says little: once more, wider, with plays of one height and other speeds kept apart.
  let r = far(14);
  if (!r.found) { const wide = far(48, true); if (wide.found || wide.path.length > r.path.length) r = wide; }
  out.found = r.found; out.path = r.path; out.why = r.why;
  // Watch the play again, frame by frame, and on until it ends (or 3 s more).
  let prev: Seen | undefined, k = 0;
  const q = replayPath(p, { choices: CH, step: STEP }, r.path, (s) => {
    const me = figIn(s, fig);
    const f: Frame = { ms: k++ * (1000 / 60), dist: distOf(s), coins: coinsOf(s), over: over(s), shapes: worldShapes(s, fig), me };
    if (k % 6 === 0) f.colors = bandColors(s, band);
    out.frames.push(f);
    prev = s;
  });
  q.dispose();
  void prev;
  // Coins: at every rise of the count, what was beside the player a few frames before and is gone a few frames after.
  const fr = out.frames;
  for (let n = 1; n < fr.length; n++) {
    if (fr[n].coins === undefined || fr[n - 1].coins === undefined || fr[n].coins! <= fr[n - 1].coins!) continue;
    for (const id of pickedAt(fr, n, fig)) { out.coinIds.set(id.id, [...(out.coinIds.get(id.id) ?? []), n]); out.coinLooks.add(look(id)); }
  }
  out.reached = Math.max(0, ...out.frames.filter((f) => !f.over).map((f) => f.dist ?? 0));
  out.ok = true;
  return out;
}

interface Track { id: number; first: number; last: number; xs: number[]; ys: number[]; tops: number[]; bots: number[]; dxs: number[]; dys: number[]; lk: string }
/**
 * Did the thing with this id jump between two frames (a game may put an obstacle that left on the
 * left back on the right, with another height: to the eye that is another thing)? Moved right,
 * moved much further than a scrolling step, or changed size.
 */
const jumped = (b: Item, i: Item, ph: number): boolean => i.x - b.x > 1 || i.x - b.x < -Math.max(40, ph) || Math.abs(i.y - b.y) > Math.max(12, ph * 0.4) || Math.abs(i.w - b.w) > 1 || Math.abs(i.h - b.h) > 1;
/** Every world thing of the long run, followed by its id and cut where it jumps (or was not drawn). */
function tracks(L: Long): { list: Track[]; speed: number[] } {
  const cur = new Map<number, Track>(), list: Track[] = [], speed: number[] = [], ph = L.band?.ph ?? 20;
  let was = new Map<number, Item>();
  L.frames.forEach((f, n) => {
    const now = new Map<number, Item>(), dxs: number[] = [];
    for (const i of f.shapes) {
      now.set(i.id, i);
      const b = was.get(i.id), cut = !b || jumped(b, i, ph);
      let t = cur.get(i.id);
      if (!t || cut) { t = { id: i.id, first: n, last: n, xs: [], ys: [], tops: [], bots: [], dxs: [], dys: [], lk: look(i) }; cur.set(i.id, t); list.push(t); }
      t.last = n; t.xs.push(i.x); t.ys.push(i.y); t.tops.push(i.y); t.bots.push(i.y + i.h);
      if (b && !cut && !f.over) { t.dxs.push(i.x - b.x); t.dys.push(i.y - b.y); if (i.x - b.x < -0.3) dxs.push(i.x - b.x); }
    }
    // The scrolling: the fastest of what moves left (layers behind move slower; the world's things all move at its speed).
    speed.push(dxs.length ? Math.max(...dxs.map((v) => -v)) : 0);
    was = now;
  });
  return { list, speed };
}
interface Kinds { floorBar: Track[]; ceilBar: Track[]; floating: Track[]; moving: Track[]; coins: Track[]; still: Track[] }
function kinds(L: Long, extraCoinLooks: Set<string>): Kinds {
  const { list, speed } = tracks(L), b = L.band!, tol = b.ph * 0.25;
  const out: Kinds = { floorBar: [], ceilBar: [], floating: [], moving: [], coins: [], still: [] };
  for (const t of list) {
    if (t.dxs.length < 5) continue;
    const vx = -median(t.dxs), world = median(speed.slice(t.first, t.last + 1).filter((v) => v > 0));
    if (vx <= 0.3 || (world > 0 && vx < world * 0.6)) continue;   // not carried by the scrolling
    if ((L.coinIds.get(t.id) ?? []).some((n) => n >= t.first - 1 && n <= t.last + 1) || L.coinLooks.has(t.lk) || extraCoinLooks.has(t.lk)) { out.coins.push(t); continue; }
    const vy = Math.max(...t.dys.map(Math.abs)), span = Math.max(...t.ys) - Math.min(...t.ys);
    if (vy > 0.3 && span > b.ph * 0.3) { out.moving.push(t); continue; }
    if (span > 1) continue;
    out.still.push(t);
    const top = Math.min(...t.tops), bot = Math.max(...t.bots);
    // From the floor: it reaches the line the player rests on and stands up into the space above it.
    if (bot >= b.floor - tol && top < b.floor - tol) out.floorBar.push(t);
    else if (top <= b.ceil + tol && bot > b.ceil + tol) out.ceilBar.push(t);
    else if (top > b.ceil + tol && bot < b.floor - tol) out.floating.push(t);
  }
  return out;
}

// ------------------------------------------------------------------ checks

export default (c: Checks): void => {
  let longMemo: Long | undefined;
  let longErr: unknown;
  // Made once; if its search runs past the safety cap, every row that needs it is 'unknown' (OutOfTime).
  const long = (): Long => { if (longErr) throw longErr; try { return (longMemo ??= makeLong(c)); } catch (e) { longErr = e; throw e; } };
  let coinMemo: { v: Verdict; look?: string } | undefined;

  /** The run-over panel as in row 6: what is missing from it. */
  const panelMissing = (s: Seen, newBest: boolean): string[] => {
    const miss: string[] = [];
    if (!over(s)) miss.push('`Run over`');
    if (distOf(s) === undefined) miss.push('the distance');
    if (coinsOf(s) === undefined) miss.push('the coins');
    if (bestOf(s) === undefined) miss.push('a best distance');
    if (newBest && !s.has(RE_NEW)) miss.push('`New best`');
    return miss;
  };
  /** The panel's distance against the ones the run itself showed as it ended (`seen`): what is wrong with it. */
  const otherDistance = (s: Seen, seen: Seen[]): string | undefined => {
    const said = distOf(s), ran = seen.map(distOf).filter((d): d is number => d !== undefined);
    if (said === undefined || !ran.length) return undefined;
    // A run may go on for the LAG after the touch; the panel may name either end of it, and a step more.
    const lo = Math.min(...ran), hi = Math.max(...ran), step = Math.max(1, ...ran.slice(1).map((d, i) => d - ran[i]));
    return said < lo - step || said > hi + step ? `the panel says ${said} m, and the run had shown ${hi} m when it ended` : undefined;
  };
  /** After the run ended: does the world stand still for half a second? */
  const stopped = (q: Player): string | undefined => {
    const a = q.screen(), f = q.fork();
    run(f, 0.5);
    const mv = f.screen().moved(a).filter((m) => !m.item.pinned && m.dx < -1);
    f.dispose();
    return mv.length ? `${mv.length} things still move left after the run ended` : undefined;
  };
  /** Judges the end of a run as row 6 says (q is at the frame the run ended). */
  const endsAsIn6 = (q: Player, what: string, seen: Seen[]): Verdict => {
    q.until((s) => panelMissing(s, true).length === 0, 1);
    const s = q.screen(), miss = panelMissing(s, true), st = stopped(q), other = otherDistance(s, seen);
    if (other) return q.fail(`${what}; ${other}${miss.length ? `; it lacks ${miss.join(', ')}` : ''}: ${snip(s)}`);
    if (miss.length) return q.fail(`${what}; the panel lacks ${miss.join(', ')}: ${snip(s)}`);
    if (st) return q.fail(`${what}; ${st}`);
    return q.pass(`${what}; scrolling stops, the panel shows ${snip(s)}`);
  };

  /** Death on a still bar (moving=false) or a moving obstacle (moving=true), first run of a fresh program. */
  const dieOn = (p: Player, moving: boolean): Verdict => {
    const name = moving ? 'a moving obstacle' : 'a bar';
    // 1. Touch nothing: the first thing that ends the run.
    {
      const q = p.fork();
      if (!startRun(q)) return q.fail(`no run after Enter: ${snip(q.screen())}`);
      const fig = findPlayer(q);
      if (!fig) return q.fail(`no figure rises when Space is held: ${snip(q.screen())}`);
      const vy = new Map<number, number>();
      let prev: Seen | undefined, hit: Item | undefined;
      const seen: Seen[] = [];
      run(q, 150, (s) => {
        if (prev) {
          const was = new Map(prev.items.map((i) => [i.id, i]));
          for (const m of s.moved(prev)) if (!m.item.pinned) vy.set(m.item.id, jumped(was.get(m.item.id)!, m.item, fig.h) ? 0 : Math.max(vy.get(m.item.id) ?? 0, Math.abs(m.dy)));
        }
        if (over(s)) { hit = toucher(s, fig, seen); return false; }
        prev = s;
        keepLast(seen, s);
      });
      if (hit && ((vy.get(hit.id) ?? 0) > 0.3) === moving) return endsAsIn6(q, `touching nothing, the run ended on ${name} (${hit.kind} ${hit.color} ${Math.round(hit.w)}x${Math.round(hit.h)} px at ${Math.round(hit.x)},${Math.round(hit.y)})`, seen);
      q.dispose();
    }
    // 2. From the long run: steer into one of the obstacles of that kind it passed.
    const L = long();
    if (!L.ok || !L.start || !L.fig) return p.fail(`could not play: ${L.why}`);
    const K = kinds(L, new Set());
    const targets = (moving ? K.moving : K.still).filter((t) => t.first > 0).slice(0, 8);
    if (!targets.length) return p.fail(`touching nothing the run did not end on ${name}, and the longest play found (${L.reached} m) passed none`);
    for (const t of targets) {
      // Come to it from 1.2 s before it reaches the player's place.
      const n = t.xs.findIndex((x) => x <= L.fig!.x + L.fig!.w * 6);
      const at = Math.max(0, t.first + (n < 0 ? 0 : n) - 72);
      const steps = Math.floor(at / (STEP * 60));
      const base = replayPath(L.start, { choices: CH, step: STEP }, L.path.slice(0, steps));
      if (over(base.screen())) { base.dispose(); continue; }
      const fig = L.fig;
      const r = beam(base, { choices: CH, step: 0.1, seconds: 3, width: 24, tries: 1500, fig, alive: (s) => !over(s), goal: (s) => (over(s) ? toucher(s, fig)?.id === t.id : meets(s, fig, t.id)) });
      if (r.found) {
        const seen: Seen[] = [];
        let by: Item | undefined;
        const see = (s: Seen): boolean => { if (over(s)) { by = toucher(s, fig, seen); return false; } keepLast(seen, s); return true; };
        const q = replayPath(base, { choices: CH, step: 0.1 }, r.path, (s) => see(s) && !meets(s, fig, t.id));
        base.dispose();
        // Met; the panel comes at once or a moment later. If it does not, or by another thing, this one did no harm.
        if (!over(q.screen())) run(q, LAG + 0.1, see);
        if (by?.id !== t.id) { q.dispose(); continue; }
        // The play is the first run of a fresh program; carry it on a copy of the row's own program.
        return endsAsIn6(q, `steered into ${name} (it ${moving ? 'moved up and down' : 'kept its height'}) at ${(seen.length ? distOf(seen[seen.length - 1]) : undefined) ?? '?'} m`, seen);
      }
      base.dispose();
    }
    return p.fail(`touching nothing the run did not end on ${name}; steering into ${targets.length} of them from the longest play ended none`);
  };

  // 1. Start the game: a title, a best distance of 0, `Press Enter`; no error or warning.
  c.row(1, (p) => {
    p.wait(1);
    const s = p.screen(), said = p.started();
    const title = lines(s).find((t) => !RE_ENTER.test(t) && !RE_BEST.test(t) && /[a-z]{3}/i.test(t));
    const miss: string[] = [];
    if (!title) miss.push('a title');
    if (bestOf(s) !== 0) miss.push(`a best distance of 0 (best read: ${bestOf(s)})`);
    if (!s.has(RE_ENTER)) miss.push('`Press Enter`');
    if (said.length) miss.push(`no error or warning (starting said: ${said.slice(0, 3).join(' / ')})`);
    return miss.length ? p.fail(`missing ${miss.join(', ')}: ${snip(s)}`) : p.pass(`title "${title}", best 0, Press Enter, started clean: ${snip(s)}`);
  });

  // 2. Press Enter and touch nothing: scrolls right to left, falls to the floor and stays, distance counts, coins 0.
  c.row(2, (p) => {
    if (!startRun(p)) return p.fail(`no run after Enter: ${snip(p.screen())}`);
    const fig = findPlayer(p);
    if (!fig) return p.fail(`no figure keeps its place and rises with Space: ${snip(p.screen())}`);
    const s0 = p.screen(), coins0 = coinsOf(s0), d0 = distOf(s0) ?? 0, y0 = figIn(s0, fig)!.y;
    let prev = s0, left = 0, right = 0, up = 0, lastY = y0, still = 0, restAt = -1, frames = 0, ended = false, dist = d0, rises = 0;
    run(p, 10, (s) => {
      frames++;
      for (const m of s.moved(prev)) { if (m.item.pinned || m.item.id === fig.id) continue; if (m.dx < -0.3) left++; else if (m.dx > 0.3) right++; }
      const it = figIn(s, fig);
      if (over(s) || !it) { ended = true; return false; }
      if (it.y < lastY - 0.5) up++;
      still = Math.abs(it.y - lastY) < 0.05 ? still + 1 : 0;
      if (still >= 20 && restAt < 0) restAt = frames;
      lastY = it.y;
      const d = distOf(s); if (d !== undefined && d > dist) { rises++; dist = d; }
      prev = s;
      if (restAt > 0 && frames - restAt > 60 && rises >= 3 && left >= 10) return false;
    });
    const s = p.screen(), miss: string[] = [];
    if (left < 10 || left < 5 * right) miss.push(`the world scrolling right to left (moves seen: ${left} left, ${right} right)`);
    if (up > 2 || restAt < 0) miss.push(`the player falling and coming to rest (rose ${up} frames, rest ${restAt < 0 ? 'never' : 'yes'})`);
    else if (lastY + fig.h < s.height * 0.5) miss.push(`the player at the floor (it rests at y ${Math.round(lastY)} of ${s.height})`);
    if (ended && (restAt < 0 || frames - restAt < 60)) miss.push(`the player staying on the floor unharmed (the run ended ${restAt < 0 ? 'before it landed' : `${r1((frames - restAt) / 60)} s after it landed`}: ${snip(s)})`);
    if (rises < 3) miss.push(`a distance counting up (read ${d0} then ${dist})`);
    if (coins0 !== 0) miss.push(`a coin count of 0 (read ${coins0})`);
    return miss.length ? p.fail(`missing ${miss.join('; ')}`) : p.pass(`scrolls left (${left} moves left, ${right} right), the player falls and rests at the floor for over 1 s, distance ${d0} -> ${dist}, coins 0`);
  });

  // 3. Hold Space: rises, faster the longer it is held, stops at the ceiling unharmed; releasing lets it fall.
  c.row(3, (p) => {
    if (!startRun(p)) return p.fail(`no run after Enter: ${snip(p.screen())}`);
    const fig = findPlayer(p);
    if (!fig) return p.fail(`no figure keeps its place and rises with Space: ${snip(p.screen())}`);
    // Let it come to rest on the floor first (so it rises from standing).
    let last = NaN, still = 0;
    p.until((s) => { const it = figIn(s, fig); if (!it) return true; still = Math.abs(it.y - last) < 0.05 ? still + 1 : 0; last = it.y; return still >= 10 || over(s); }, 4);
    let lastWhy = '';
    for (let k = 0; k < 16; k++) {
      const q = p.fork();
      run(q, k * 0.4);
      if (over(q.screen())) { lastWhy = `the run had ended by ${r1(k * 0.4)} s`; q.dispose(); break; }
      q.keyDown(SP);
      const ys: number[] = [figIn(q.screen(), fig)?.y ?? NaN];
      let top = -1, died = false;
      run(q, 5, (s) => {
        const it = figIn(s, fig);
        if (!it || over(s)) { died = true; return false; }
        ys.push(it.y);
        const n = ys.length;
        if (n > 31 && ys.slice(n - 30).every((y) => Math.abs(y - ys[n - 1]) < 0.05) && ys[0] - ys[n - 1] > fig.h) { top = n - 30; return false; }
      });
      if (died || top < 0) { lastWhy = died ? `the run ended while Space was held (${snip(q.screen())})` : `the player did not come to rest while Space was held (y ${ys.map(Math.round).slice(0, 8).join(',')}...)`; q.dispose(); continue; }
      // "Faster the longer it is held". The climb (first upward move to arrival at the ceiling, its last, clipped
      // frame left out) is cut in quarters by time. The last quarter at 1.2 times the second's mean speed: it
      // keeps getting faster. Steady from its first tenth of a second on: it does not get faster. Between the two,
      // a climb that gets faster and then holds a top speed: the spec says "accelerates upwards" and names no top
      // speed, and those who judged such games did not agree (2026-12: three pilot games and their adjudicator
      // said fail; three later games of the same shape were passed and one was left unsure). That is not called wrong here, nor right.
      const v = ys.slice(1).map((y, i) => ys[i] - y), s0 = v.findIndex((d) => d > 0.05);
      const climb = v.slice(Math.max(0, s0), Math.max(0, top - 1)), L = climb.length;
      const mean = (a: number[]): number => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
      const q1 = mean(climb.slice(0, Math.floor(L / 4))), q2 = mean(climb.slice(Math.floor(L / 4), Math.floor(L / 2))), q4 = mean(climb.slice(Math.floor((3 * L) / 4)));
      const speeds = `mean speed by quarter of the ${r1(L / 60)} s climb: ${r1(q1 * 60)}, ${r1(q2 * 60)}, ..., ${r1(q4 * 60)} px/s`;
      const yTop = ys[ys.length - 1];
      q.keyUp(SP);
      let fell = false;
      run(q, 0.6, (s) => { const it = figIn(s, fig); if (it && it.y > yTop + 2) { fell = true; return false; } });
      const miss: string[] = [];
      const rising = L >= 8 && q2 > 0 && q4 >= q2 * 1.2, ramp = climb.findIndex((d) => d >= q4 * 0.9);
      if (!rising && (ramp < 6 || q4 < q2 * 0.95)) miss.push(`rising faster the longer it is held (at its speed after ${ramp < 0 ? 0 : ramp} frames; ${speeds})`);
      if (!fell) miss.push(`falling when Space is let go (${snip(q.screen())})`);
      if (!miss.length && !rising) return q.unknown(`rises faster for ${(ramp / 60).toFixed(2)} s, then holds a top speed to the ceiling (${speeds}); the spec does not say whether a climb may have a top speed. It rests at the ceiling 0.5 s unharmed and falls when let go`);
      return miss.length ? q.fail(`rose ${Math.round(ys[0] - yTop)} px to the ceiling and stayed 0.5 s unharmed, but missing ${miss.join('; ')}`)
        : q.pass(`keeps rising faster (${speeds}), rests at the ceiling 0.5 s unharmed, falls when let go`);
    }
    return p.fail(`holding Space from 16 moments of the run never reached the ceiling unharmed: ${lastWhy}`);
  });

  /** A play that touches a coin, from a fresh program: the coin vanishes and the count goes up by one. */
  const coinTouch = (p: Player): { v: Verdict; look?: string } => {
    if (!startRun(p)) return { v: p.fail(`no run after Enter: ${snip(p.screen())}`) };
    const fig = findPlayer(p);
    if (!fig) return { v: p.fail(`no figure rises when Space is held: ${snip(p.screen())}`) };
    const c0 = coinsOf(p.screen());
    if (c0 === undefined) return { v: p.fail(`no coin count on the screen: ${snip(p.screen())}`) };
    const r = beam(p, { choices: CH, step: STEP, seconds: 120, width: 16, tries: 20000, fig, alive: (s) => !over(s), goal: (s) => (coinsOf(s) ?? 0) > c0 });
    if (!r.found) return { v: p.fail(`no play touched a coin (the count never rose from ${c0}): ${r.why}`) };
    // Watch the play again, then 4 frames more: the coin may vanish a frame or two around the count's change.
    const fr: { shapes: Item[]; me?: Item; coins?: number }[] = [];
    let rise = -1;
    const keep = (s: Seen): void => { fr.push({ shapes: worldShapes(s, fig), me: figIn(s, fig), coins: coinsOf(s) }); if (rise < 0 && (coinsOf(s) ?? 0) > c0) rise = fr.length - 1; };
    const q = replayPath(p, { choices: CH, step: STEP }, r.path, keep);
    if (rise < 0) return { v: q.fail('the found play did not show the coin count rising when watched again') };
    run(q, 4 / 60, keep);
    const n = fr[rise].coins!, later = fr[fr.length - 1].coins, gone = pickedAt(fr, rise, fig);
    // The step at the touch is judged; a later rise from another coin is another touch.
    if (n !== c0 + 1) return { v: q.fail(`at the touch the coin count went from ${c0} to ${n}, not up by one`) };
    void later;
    if (!gone.length) return { v: q.fail(`the coin count rose to ${n} but nothing beside the player vanished (within 4 frames either side)`) };
    return { v: q.pass(`a coin (${gone[0].kind} ${gone[0].color}) vanished as the player met it; coins ${c0} -> ${n}`), look: look(gone[0]) };
  };

  // 4. Play until each kind has been seen: bars from floor, ceiling, floating; a mover; coins.
  c.row(4, (p) => {
    const L = long();
    if (!L.ok) return p.fail(L.why);
    coinMemo ??= coinTouch(c.open());
    const K = kinds(L, new Set(coinMemo.look ? [coinMemo.look] : []));
    const miss: string[] = [];
    if (!K.floorBar.length) miss.push('a bar from the floor');
    if (!K.ceilBar.length) miss.push('a bar from the ceiling');
    if (!K.floating.length) miss.push('a floating bar');
    if (!K.moving.length) miss.push('an obstacle that moves up and down');
    if (!K.coins.length && coinMemo.v.v !== 'pass') miss.push('coins');
    const q = replayPath(L.start!, { choices: CH, step: STEP }, L.path);
    const seen = `over ${L.reached} m: ${K.floorBar.length} floor bars, ${K.ceilBar.length} ceiling bars, ${K.floating.length} floating, ${K.moving.length} moving, ${K.coins.length || (coinMemo.v.v === 'pass' ? 'touched' : 0)} coins`;
    return miss.length ? q.fail(`not seen ${miss.join(', ')} (${seen}; floor at y ${Math.round(L.band!.floor)}, ceiling at ${Math.round(L.band!.ceil)})`) : q.pass(seen);
  });

  // 5. Touch a coin: it disappears; the count goes up by one.
  c.row(5, (p) => (coinMemo ??= coinTouch(p)).v);

  // 6. Touch a bar: scrolling stops; Run over, distance, coins, best, New best.
  c.row(6, (p) => dieOn(p, false));

  // 7. Press Enter; end the run sooner than before: from 0 m and 0 coins; best is the earlier, larger one; no New best.
  c.row(7, (p) => {
    if (!startRun(p)) return p.fail(`no run after Enter: ${snip(p.screen())}`);
    const fig = findPlayer(p);
    if (!fig) return p.fail(`no figure rises when Space is held: ${snip(p.screen())}`);
    // How far touching nothing gets (on a copy), then a first run that goes further.
    const t = p.fork();
    t.until(over, 150);
    const d0 = distOf(t.screen()) ?? 0;
    t.dispose();
    const r = beam(p, { choices: CH, step: STEP, seconds: 200, width: 10, tries: 20000, fig, alive: (s) => !over(s), goal: (s) => (distOf(s) ?? 0) >= d0 + 30 });
    const q = replayPath(p, { choices: CH, step: STEP }, r.path);
    setKeys(q, [SP], []);
    const seen: Seen[] = [];
    if (run(q, 150, (s) => { if (over(s)) return false; keepLast(seen, s); })) return q.fail(`the first run did not end: ${snip(q.screen())}`);
    q.wait(0.3);
    const p1 = q.screen(), d1 = distOf(p1) ?? NaN, other = otherDistance(p1, seen);
    // With another distance than the run's, nothing of the best and of the second run can be told.
    if (other) return q.fail(`after the first run ${other}: ${snip(p1)}`);
    const s2 = nextRun(q);
    if (!s2) return q.fail(`Enter on the panel did not start a new run: ${snip(q.screen())}`);
    // Its numbers may be the last run's for a frame, before the new one's rules have run: nobody sees that.
    let start2 = distOf(s2), coins2 = coinsOf(s2);
    run(q, 0.1, (s) => { const d = distOf(s), c = coinsOf(s); if (d !== undefined && c === 0 && (start2 === undefined || coins2 !== 0 || d < start2)) { start2 = d; coins2 = c; } });
    if (start2 === undefined || start2 > 1 || coins2 !== 0) return q.fail(`the new run did not start from 0 m and 0 coins: ${snip(s2)}`);
    const fig2 = findPlayer(q) ?? fig;
    // End it sooner: touching nothing, or else the earliest end a search finds.
    let ended = false;
    const tq = q.fork();
    if (tq.until(over, 150) && (distOf(tq.screen()) ?? Infinity) < d1) ended = true;
    let e: Player = tq;
    if (!ended) {
      tq.dispose();
      const rr = beam(q, { choices: CH, step: STEP, seconds: 60, width: 16, tries: 10000, fig: fig2, alive: () => true, goal: over });
      e = replayPath(q, { choices: CH, step: STEP }, rr.path);
      if (!over(e.screen())) return e.fail(`could not end the second run sooner than ${d1} m`);
    }
    e.wait(0.3);
    const s = e.screen(), best = bestOf(s), d2 = distOf(s);
    const miss: string[] = [];
    if (!over(s)) miss.push('`Run over`');
    if (d2 === undefined || !(d2 < d1)) miss.push(`a shorter run (first ${d1} m, second ${d2} m)`);
    if (best === undefined || Math.abs(best - d1) > 1) miss.push(`the best being the earlier ${d1} m (best read: ${best})`);
    if (s.has(RE_NEW)) miss.push('`New best` absent (it shows)');
    return miss.length ? e.fail(`first run ${d1} m, second from ${start2} m and ${coins2} coins; panel: ${snip(s)}; wrong: ${miss.join('; ')}`)
      : e.pass(`first run ${d1} m; new run from ${start2} m, ${coins2} coins; ended at ${d2} m with best ${best} and no New best: ${snip(s)}`);
  });

  // 8. Two runs touching nothing end at the same distance against the same obstacle.
  c.row(8, (p) => {
    if (!startRun(p)) return p.fail(`no run after Enter: ${snip(p.screen())}`);
    const ends: { d?: number; hit?: Item; text: string }[] = [];
    for (let k = 0; k < 2; k++) {
      if (k && !nextRun(p)) return p.fail(`Enter on the panel did not start a second run: ${snip(p.screen())}`);
      const fig = findPlayer(p);
      let hit: Item | undefined;
      const seen: Seen[] = [], done = !run(p, 150, (s) => { if (over(s)) { hit = fig && toucher(s, fig, seen); return false; } keepLast(seen, s); });
      if (!done) return p.fail(`run ${k + 1} touching nothing did not end in 150 s: ${snip(p.screen())}`);
      p.wait(0.3);
      ends.push({ d: distOf(p.screen()), hit, text: snip(p.screen()) });
    }
    const [a, b] = ends, desc = (h?: Item): string => (h ? `${h.kind} ${h.color} ${Math.round(h.w)}x${Math.round(h.h)} at ${Math.round(h.x)},${Math.round(h.y)}` : 'nothing seen');
    const same = !!a.hit && !!b.hit && a.hit.kind === b.hit.kind && a.hit.color === b.hit.color && [['x'], ['y'], ['w'], ['h']].every(([k]) => Math.abs((a.hit as never)[k] - (b.hit as never)[k]) <= 1);
    if (a.d === undefined || a.d !== b.d) return p.fail(`the runs ended at ${a.d} m and ${b.d} m (${a.text} / ${b.text})`);
    if (!same) return p.fail(`both ended at ${a.d} m, but against different things: ${desc(a.hit)} / ${desc(b.hit)}`);
    return p.pass(`both runs ended at ${a.d} m against the same obstacle (${desc(a.hit)})`);
  });

  // 9. P mid-run, five seconds, P: everything stops with `Paused`, distance unchanged; then continues from the same place.
  c.row(9, (p) => {
    if (!startRun(p)) return p.fail(`no run after Enter: ${snip(p.screen())}`);
    // Mid-run: two seconds in, or earlier if the run (touching nothing) ends before.
    const probe = p.fork(); let alive = 0;
    probe.until((s) => { if (over(s)) return true; alive = probe.seconds; return false; }, 2.5); probe.dispose();
    run(p, Math.max(0.3, Math.min(2, alive - p.seconds - 0.4)));
    if (over(p.screen())) return p.fail(`the run ended before it could be paused: ${snip(p.screen())}`);
    const dA = distOf(p.screen());
    // What 1 s of unpaused play shows (give or take a few frames: a person cannot see a frame).
    const ref = p.fork(), refs: Seen[] = [];
    run(ref, 50 / 60); run(ref, 20 / 60, (s) => { refs.push(s); });
    ref.dispose();
    p.keyDown('p'); run(p, 0.1); p.keyUp('p'); run(p, 0.2);
    const B = p.screen(), dB = distOf(B);
    run(p, 5);
    const C = p.screen(), dC = distOf(C);
    const moved = C.moved(B).filter((m) => Math.abs(m.dx) > 0.5 || Math.abs(m.dy) > 0.5), ch = C.changes(B);
    const word = C.text(RE_PAUSED);
    p.keyDown('p'); run(p, 0.1); p.keyUp('p'); run(p, 0.9);
    const D = p.screen();
    const same = (R: Seen): number => { const was = new Map(R.shapes().map((i) => [i.id, i])); return D.shapes().filter((i) => { const j = was.get(i.id); return !j || Math.abs(i.x - j.x) > 0.5 || Math.abs(i.y - j.y) > 0.5; }).length; };
    const differ = Math.min(...refs.map(same)), near = refs.some((R) => same(R) === 0 && distOf(R) === distOf(D));
    const miss: string[] = [];
    if (!word) miss.push(`the word \`Paused\` (the screen while paused: ${snip(C)})`);
    if (moved.length || ch.came.length || ch.gone.length) miss.push(`everything stopping (over 5 s ${moved.length} things moved, ${ch.came.length} came, ${ch.gone.length} went)`);
    if (dB === undefined || dC !== dB) miss.push(`the distance unchanged (${dB} when paused, ${dC} 5 s later)`);
    if (!near) miss.push(`going on from the same place (1 s after the second P, ${differ} things are not where 1 s of unpaused play puts them; distance ${distOf(D)} vs ${distOf(refs[10])})`);
    if (miss.length) return p.fail(`P at ${dA} m; missing ${miss.join('; ')}`);
    return p.pass(`P at ${dA} m: ${JSON.stringify(word!.text)} shows, for 5 s nothing moved and the distance stayed ${dB}; after P again the run went on exactly as an unpaused one`);
  });

  // 10. Past 500 m and past 1000 m: the background colour changes at each; scrolling visibly faster.
  c.row(10, (p) => {
    const L = long();
    if (!L.ok) return p.fail(L.why);
    const q = replayPath(L.start!, { choices: CH, step: STEP }, L.path);
    if (!L.found) return q.fail(`no play found past 1000 m (furthest ${L.reached} m): ${L.why}`);
    const fr = L.frames, col = (pick: (f: Frame) => boolean, last: boolean): Shares | undefined => { const c2 = (last ? fr.slice().reverse() : fr).find((f) => f.colors && !f.over && f.dist !== undefined && pick(f)); return c2?.colors; };
    const c0 = col((f) => f.dist! <= 490 && f.dist! > 300, true) ?? col((f) => f.dist! <= 490, true), c1 = col((f) => f.dist! >= 515, false), c1b = col((f) => f.dist! <= 990, true), c2 = col((f) => f.dist! >= 1015, false);
    const { speed } = tracks(L);
    const run0 = fr.findIndex((f) => f.dist !== undefined && !f.over);
    const sp = (a: number, b: number): number => median(speed.slice(Math.max(0, a), Math.max(0, b)).filter((v) => v > 0));
    const v0 = sp(run0, run0 + 180), v1 = sp(fr.length - 180, fr.length);
    const miss: string[] = [];
    const at5 = recoloured(c0, c1), at10 = recoloured(c1b, c2), most = (x?: Shares): string | undefined => x?.[0]?.[0];
    if (!at5) miss.push(`the background changing at 500 m (${most(c0)} before, ${most(c1)} after)`);
    if (!at10) miss.push(`the background changing at 1000 m (${most(c1b)} before, ${most(c2)} after)`);
    if (!(v0 > 0 && v1 >= v0 * 1.25)) miss.push(`visibly faster scrolling (${r1(v0 * 60)} px/s at the start, ${r1(v1 * 60)} px/s past 1000 m)`);
    return miss.length ? q.fail(`a play reached ${L.reached} m; missing ${miss.join('; ')}`)
      : q.pass(`a play passed 1000 m (search: ${L.why}); background ${at5!.from} -> ${at5!.to} at 500 m, ${at10!.from} -> ${at10!.to} at 1000 m; scrolling ${r1(v0 * 60)} -> ${r1(v1 * 60)} px/s`);
  });

  // 11. Touch a moving obstacle: the run ends as in 6.
  c.row(11, (p) => dieOn(p, true));

  // 12. Play five runs trying to get through: no wall without a gap the player fits through.
  c.row(12, (p) => {
    const L = long();
    if (!L.ok) return p.fail(L.why);
    const q = replayPath(L.start!, { choices: CH, step: STEP }, L.path);
    coinMemo ??= coinTouch(c.open());
    const K = kinds(L, new Set(coinMemo.look ? [coinMemo.look] : [])), still = new Set<string>(), b = L.band!, fig = L.fig!;
    for (const t of K.still) for (let n = t.first; n <= t.last; n++) still.add(`${n}|${t.id}`);
    let walls = 0, worst = '', scanned = 0;
    for (let n = 0; n < L.frames.length; n += 3) {
      const f = L.frames[n], obs = f.shapes.filter((i) => still.has(`${n}|${i.id}`));
      if (!obs.length) continue;
      scanned++;
      for (let x = fig.x + fig.w; x < L.width; x += 4) {
        const iv = obs.filter((i) => i.x <= x && x < i.x + i.w).map((i) => [Math.max(b.ceil, i.y), Math.min(b.floor, i.y + i.h)]).filter(([a, z]) => z > a).sort((u, v) => u[0] - v[0]);
        if (!iv.length) continue;
        let y = b.ceil, gap = 0;
        for (const [a, z] of iv) { gap = Math.max(gap, a - y); y = Math.max(y, z); }
        gap = Math.max(gap, b.floor - y);
        if (gap < fig.h) { walls++; worst ||= `at ${f.dist} m, x ${Math.round(x)}: the bars leave ${Math.round(gap)} px for a player ${Math.round(fig.h)} px tall (bars ${iv.map(([a, z]) => `${Math.round(a)}-${Math.round(z)}`).join(', ')}; floor ${Math.round(b.floor)}, ceiling ${Math.round(b.ceil)})`; break; }
      }
      if (walls) break;
    }
    if (walls) return q.fail(`a wall with no gap the player fits through ${worst}`);
    if (L.reached < 100) return q.fail(`the furthest play found got only ${L.reached} m (${L.why}); no wall without a gap was seen on the screen, but the player could not get through`);
    return q.pass(`a play got through to ${L.reached} m${L.found ? '' : ` (${L.why})`}; on ${scanned} frames every column of bars left a gap at least the player's height (${Math.round(fig.h)} px)`);
  });
};
