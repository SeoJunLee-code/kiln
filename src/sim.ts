import { ONE, fdiv, isqrt, mul/*quat*/, sinCos24/*/quat*/, tickShare, wrapDeg } from './fx.ts';
import { physicsHash, /*body*/physicsRise, /*/body*/physicsStep, physicsSweep, physicsSync } from './physics.ts';
import { KilnFail, serialize/*play*/, suggest/*/play*/ } from './scene.ts';
import type { Diag } from './scene.ts';
import { changes, schemaOf } from './store.ts';
import type { Table } from './store.ts';
/*play*/import { mem, sab } from './store.ts';/*/play*/
/*net*/import { whose } from './world.ts';/*/net*/
import type { Vals, World } from './world.ts';
/*crowd*/import { boxEnd, boxMoves, boxReady, rested } from './kernel.ts';/*/crowd*/

export const ACTIONS = ['left', 'right', 'up', 'down', 'a', 'b', 'enter'];
/**
 * Keys a game can ask for by name besides the actions: every letter but a and b (those names are
 * the actions; the A key walks left, B presses b), digits, and the keys below. The browser player
 * holds a key's own name and its action together (D: `d` and `right`, Space: `space` and `a`), but
 * not in a game that asks for w, s or d by name (src/letters.ts).
 * Not sent over the network (net games use the actions).
 */
export const KEY_NAMES = [...'cdefghijklmnopqrstuvwxyz0123456789', 'escape', 'space', 'tab', 'shift', 'backspace', 'delete', 'minus', 'plus', 'comma', 'period', 'slash'];
/** An action, a key name, or the mouse button (`mouse`, held while it is down). */
export const INPUTS = [...ACTIONS, ...KEY_NAMES, 'mouse'];
export type InputScript = Map<number, [string, boolean][]>;

/** Input script: one `TICK ACTION down|up` per line. */
export function parseInput(text: string, file = 'input'): InputScript {
  const script: InputScript = new Map();
  const diags: Diag[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const tok = raw.replace(/#.*$/, '').trim().split(/\s+/);
    // An input may carry expect lines of its own (run.ts reads them); they press no keys.
    if (!tok[0] || tok[0] === 'expect') return;
    const err = (msg: string, hint?: string) => diags.push({ code: 'K200', file, line: i + 1, msg, hint });
    // A pad's stick and triggers (the part `pad`, src/pad.ts): `TICK [N:]pad SX SY LT RT`, each -1..1 as the page
    // quantised it after the dead zone, kept as ~N,SX,SY,LT,RT in units of 1/65536.
    /*pad*/
    const pad = /^(?:([1-9]\d?):)?pad$/.exec(tok[1] ?? '');
    if (pad) {
      const v = tok.slice(2).map(Number);
      if (tok.length !== 6 || !/^\d+$/.test(tok[0]) || v.some((n) => !(Math.abs(n) <= 1))) return err(`expected 'TICK pad SX SY LT RT', each -1 to 1`);
      tok.splice(1, 5, `~${pad[1] ?? 1},${v.map((n) => Math.round(n * 65536))}`, 'down');
    } else
    /*/pad*/
    // Where the pointer is, in world units: `TICK pointer X Y` (kept as @X,Y in units of 1/65536). The part `arm`: the
    // way the arrow keys walk the ground by a 3D view turned off a quarter, `TICK walk X Z` (^X,Z, the eye's wx and wz).
    if ((tok[1] === 'pointer'/*arm*/ || tok[1] === 'walk'/*/arm*/) && tok.length === 4) {
      const x = Number(tok[2]), y = Number(tok[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return err(`expected 'TICK ${tok[1]} X Y' with numbers`);
      tok.splice(1, 3, `${/*arm*/tok[1] === 'walk' ? '^' : /*/arm*/'@'}${Math.round(x * 65536)},${Math.round(y * 65536)}`, 'down');
    } else if (tok.length !== 3 || !/^\d+$/.test(tok[0])) return err(`expected 'TICK ACTION down|up', 'TICK BUTTON tap' or 'TICK pointer X Y'`);
    // A click or tap on a button is input too, written with the button's entity name.
    else if (tok[2] === 'tap') tok.splice(1, 2, `tap:${tok[1]}`, 'down');
    else {
      // 2:left is player 2's left; player 1's actions are the plain ones.
      const [, player, action] = /^(?:([1-9]\d?):)?(.*)$/.exec(tok[1])!;
      if (!INPUTS.includes(action)) return err(`unknown action '${tok[1]}'`/*play*/, suggest(action, INPUTS) ?? `valid: ${ACTIONS.join(' ')}, a key (c, p, escape, 1, ...), mouse; with N: before it for player N`/*/play*/);
      if (player === '1') tok[1] = action;
    }
    if (tok[2] !== 'down' && tok[2] !== 'up') return err(`state must be 'down' or 'up', got '${tok[2]}'`);
    const t = +tok[0];
    if (!script.has(t)) script.set(t, []);
    script.get(t)!.push([tok[1], tok[2] === 'down']);
  });
  if (diags.length) throw new KilnFail(diags);
  return script;
}

// Axis tables: position field and the matching size field. 2D scenes simply never move on z.
const P = ['x', 'y', 'z'], S = ['w', 'h', 'd'];
// The world's edge. A position is an int32 at 2^16 to a unit, so past 32768 units it would wrap to the far
// side (a body that fell for 47 s came up at the top). A body goes no further than EDGE and stops there,
// losing its speed outward on that axis. Asked before the sum is made an int32, so even a move longer than
// the 2768 units left over (a box beyond the edge, a fast body at a low `hz`) does not wrap first.
const EDGE = 30000 * ONE;
/** Where a body on axis `k` ends up when it would go to `x`: no further out than the edge, and stopped there. */
function edge(x: number, v: Vals, k: string): number {
  if (x >= EDGE) { if (v[k] > 0) v[k] = 0; return EDGE; }
  if (x <= -EDGE) { if (v[k] < 0) v[k] = 0; return -EDGE; }
  return x | 0;
}
/** Component `a` (0 x, 1 y, 2 z) of `v`: by name, which V8 keeps fast where `v[P[a]]` is a lookup by a key it cannot foresee. */
const along = (v: Vals, a: number): number => (a === 0 ? v.x : a === 1 ? v.y : v.z) as number;
function setAlong(v: Vals, a: number, x: number): void {
  if (a === 0) v.x = x;
  else if (a === 1) v.y = x;
  else v.z = x;
}
/** `x` as an int32, held at the largest one either way instead of wrapping (and so never −2³¹, whose negation wraps). */
const most = (x: number): number => (x > 2147483647 ? 2147483647 : x < -2147483647 ? -2147483647 : x | 0);
/** Whether `most(v + 0)` leaves v as it is: a whole number an int32 holds, but −2³¹. (A script may write a fraction, or nothing.) */
const int32 = (v: number): boolean => (v | 0) === v && v !== -2147483648;

// A tick should need no new memory: its lists and arrays are kept here and filled again.
// step() never runs inside itself, so one set serves every world, none of it is state, and
// none of it hangs off a World (solve keeps a great many of those).

/**
 * A query asked every tick: the component names, and the list it was last answered with.
 * `cols`: for each name in `also`, that component of each entity of the answer (or undefined),
 * so a loop over a great many entities does not look each one up again every tick.
 */
interface Ask {
  comps: string[]; out: number[]; world?: World; version: number; also?: string[]; cols: (Vals | undefined)[][];
  /**
   * `tabs`: tables (src/store.ts) whose rows a loop reads: for each name, the table (`t`) and for each entity
   * of the answer its row there or -1 (`r`), so a loop reads columns and makes no object per entity. `tv`: the
   * count of changes each table had then; a table changed behind the world's back (a script deleting from it) is read again.
   */
  tabs?: string[]; t: (Table | undefined)[]; r: Int32Array[]; tv: number[];
  /**
   * For each table of `tabs`, how its rows go with the answer: k where entity n of the answer is in row n + k for
   * every n, Infinity where none of them is in that table, NaN otherwise. A loop that finds them in step reads no `r`.
   */
  al: number[];
  /** Whether `al` is worked out for this one (only the movers', from 2048 of them: the kernel reads it, and it costs a look per row). */
  alk?: boolean;
  /** The tables of `comps` and their counts of changes as of the answer: who has them is read again once one changed. */
  ct: (Table | undefined)[]; cv: number[];
  /** `changes.n` when this answer was last found to hold: while no table anywhere has changed since, it holds without a look. */
  stamp: number;
  /** The counts of changes of the tables of `also`, as of its columns, and the tables themselves. */
  av: number[]; at: (Table | undefined)[];
  /** Its number, in the order asked: where its answers for other worlds are kept (`swap`). */
  i: number;
}
/*play*/
/** Every question asked with `ask`, wherever it was made: the cache check (`probe.check`) looks them all over. */
const ASKS: Ask[] = [];
/*/play*/
let asked = 0;
export const ask = (...comps: string[]): Ask => {
  const q: Ask = { comps, out: [], version: 0, cols: [], t: [], r: [], tv: [], ct: [], cv: [], stamp: -1, av: [], at: [], al: [], i: asked++ };
  /*play*/ASKS.push(q);/*/play*/
  return q;
};
export const ANIMS = ask('anim');
/*arm*/const EYES = ask('eye');/*/arm*/
const CTRL = ask('ctrl', 'vel'), PACE = ask('pace', 'pos', 'vel'), ANIM = ask('anim', 'vel'), BODY = ask('body', 'vel'), FACE = ask('face', 'vel');
const SOLID = ask('solid', 'pos', 'box'), MAPS = ask('tiles', 'pos'), MOVERS = ask('pos', 'vel'), ROT = ask('rot')/*quat*/, QUAT = ask('quat')/*/quat*/;
const DRIFT = ask('solid', 'pos', 'vel');
/** The box solids that moved this tick: pos, box, vel and `pace` (or nothing), one after another. `SLID`: the ids of the others that did. */
const DRIFTS: Vals[] = [], SLID: number[] = [];
/*pass*//** Which entity each four of DRIFTS are of. */
const DRIFTER: number[] = [];/*/pass*/
// What tick of its second step is on and how many a second has, for `part`: step sets them after the scripts' hooks.
let partK = 0, partHz = 1;
/*crowd*/
// With many movers, `part` goes without tickShare's two divisions: with v = q*hz + r (0 <= r < hz), the share
// is q and that of r, which SHARE holds (0 or 1); q comes of a product with 1/hz, off by at most one and put right.
// A fraction, or a second of more than 1024 ticks, goes the long way. Both ways end alike. SHARES keeps the SHARE of
// each tick of a second of `shareHz` ticks, filled the first time that tick comes: a search steps the same ticks again and again.
let partInv = 1, shared = false, shareHz = 0, SHARE = new Int8Array(1024), SHARES: Int8Array[] = [];
/*/crowd*/
/** Which tick of a second of `hz` the ticks that follow are. */
function setPart(k: number, hz: number): void {
  partK = k; partHz = hz;
  // (Set only when it changes: a fraction kept outside a function is a new number on the heap each time it is set.)
  /*crowd*/if (partInv !== 1 / hz) partInv = 1 / hz;
  shared = hz <= SHARE.length;
  /*play*/if (probe.scan) shared = false;/*/play*/
  if (shared) {
    if (shareHz !== hz) { shareHz = hz; SHARES = []; }
    if (!(SHARE = SHARES[k])) { SHARE = SHARES[k] = new Int8Array(1024); for (let r = 0; r < hz; r++) SHARE[r] = tickShare(r, k, hz); }
  }/*/crowd*/
}
/** The share of a per-second amount that the tick being stepped takes. */
const part = (v: number): number => {
  /*crowd*/if (v === 0) return 0;
  if (shared && (v | 0) === v) {
    let q = Math.floor(v * partInv), r = v - q * partHz;
    if (r < 0) { q--; r += partHz; } else if (r >= partHz) { q++; r -= partHz; }
    return (q + SHARE[r]) | 0;
  }/*/crowd*/
  return tickShare(v, partK, partHz);
};
BODY.tabs = ['vel', 'rigid'];
/*crowd*/const BODY_POS = ask('body', 'vel', 'pos'), BODY_SOLID = ask('body', 'vel', 'solid');
/** Whether bodies take this tick's gravity in the move stage (see `step`), and how much along y. */
let late = false, lateGy = 0;/*/crowd*/
MOVERS.tabs = ['pos', 'vel', 'box', 'solid', 'body', 'friction', 'pace', 'poly', 'rigid', 'bounce'];
/*crowd*/MOVERS.alk = true;/*/crowd*/
CTRL.tabs = ['ctrl', 'vel', 'body'];
PACE.tabs = ['pace', 'pos', 'vel'];
ANIM.tabs = ['vel', 'anim'];
ROT.tabs = ['rot'];
const NAV = ask('nav', 'pos', 'vel'), BUTTON = ask('button'), TRIGGER = ask('trigger', 'pos', 'box'), TALLY = ask('tally');
// What a trigger that waits for a #tag looks at: the name, and where each is.
const TAGGED = ask('tag', 'pos', 'box');
TAGGED.tabs = ['tag', 'pos', 'box'];
export const TIMER = ask('timer'), WHEN = ask('when');
TIMER.tabs = ['timer'];
// What `current` reads of each entity in an index: the last is what makes a solid a crate, and a trigger's own.
SOLID.tabs = ['pos', 'box', 'poly', 'push'];
TRIGGER.tabs = ['pos', 'box', 'poly', 'trigger'];

/*play*/
/** The stages of a tick, in the order `step` goes through them (`feed`, `solver` and `read` are the backend's). */
export const STAGES = ['input', 'ctrl', 'nav', 'pre', 'gravity', 'sync', 'index', 'move', 'feed', 'solver', 'read', 'turn', 'triggers', 'post', 'rules'];
/**
 * For a tool that measures (`profile`). `at`, when set, is called as each stage of a tick ends,
 * with its name: the time since the call before it is that stage's. `n` counts what ticks did
 * (solids in the index, times it was made anew, boxes put elsewhere in it, questions asked of
 * it, triggers, pairs of trigger and target looked at); the tool sets it back to nothing.
 * None of it is state, and a built game carries none of it (`build` leaves out what is marked play).
 */
export const probe: { at?: (stage: string) => void; n: Record<'solids' | 'rebuilt' | 'moved' | 'queries' | 'triggers' | 'pairs' | 'cells' | 'tested' | 'found', number>; check?: boolean; flat?: boolean; scan?: boolean; kernel?: boolean } =
  { n: { solids: 0, rebuilt: 0, moved: 0, queries: 0, triggers: 0, pairs: 0, cells: 0, tested: 0, found: 0 } };
// `cells`, `tested`, `found` (bench/breakdown.ts): grid cells an index query looked in, boxes it looked at (each once), and boxes that overlapped.
/*/play*/

/** Cut a reused list to `n`. Not by setting `length`: that gives the list's memory back, to be asked for again. */
function trim(list: unknown[], n: number): void {
  while (list.length > n) list.pop();
}

/** The same ids as w.query, in the same order. Valid until the same question is asked again. */
export function find(w: World, q: Ask): number[] {
  // Only for a world stepped before: a new one (a copy the solver steps) is answered in place, as before, and keeps
  // nothing aside; what was kept for the world it displaces is then older than that world's last answer, so it goes.
  if (q.world !== w && q.world) { if (SEEN.has(w)) swap(w, q); else unkeep(q.world, q); }
  const out = q.out;
  // No table it reads has gained or lost an entity since this was last asked: the answer stands.
  // (Each table counts its own changes, src/store.ts: a change to who has some other component, a
  // spawn or a despawn elsewhere in the world, leaves this answer alone.)
  // (Fast: no table anywhere has changed and the world counts no change. A world given other tables, as
  // `net.ts` restore does, counts one; so does every change made through the world.)
  if (q.world === w && q.stamp === changes.n && q.version === w.version) return out;
  // Every table it reads holds the same entities as when it was found, in this world or one it was copied
  // from (src/store.ts `version`): the same ids, in the same rows. Only which world's tables they are is new.
  if (same(w, q)) {
    for (let i = 0; i < q.comps.length; i++) q.ct[i] = w.comps.get(q.comps[i]);
    if (q.tabs) for (let i = 0; i < q.tabs.length; i++) q.t[i] = w.comps.get(q.tabs[i]);
    // `cols` holds the very components of the tables it was read from: those of another table (another world's,
    // or this world's before `net.ts` restore gave it copies with the same counts) are read again.
    if (q.also && (q.world !== w || !sameAlso(w, q))) return again(w, q);
    q.world = w; q.stamp = changes.n; q.version = w.version;
    return out;
  }
  return again(w, q);
}

/**
 * Answers kept aside for other worlds: many worlds stepped in turn (bench --envs, a trainer's batch) each
 * get their own answer back, not one found again for every world every tick. Each is checked as before.
 */
type Kept = Pick<Ask, 'out' | 'world' | 'version' | 'cols' | 't' | 'r' | 'tv' | 'al' | 'ct' | 'cv' | 'stamp' | 'av' | 'at'>;
const KEPT = new WeakMap<World, Kept[]>();
// The last two worlds looked up: stepped in turn, a world's answers go aside and the next one's come back.
let keptW0: World | undefined, keptA0: Kept[] = [], keptW1: World | undefined, keptA1: Kept[] = [];
function keptOf(w: World, q: Ask): Kept {
  let list: Kept[];
  if (w === keptW0) list = keptA0;
  else if (w === keptW1) list = keptA1;
  else {
    list = KEPT.get(w) ?? [];
    if (!list.length) KEPT.set(w, list);
    keptW1 = keptW0; keptA1 = keptA0; keptW0 = w; keptA0 = list;
  }
  return list[q.i] ??= { out: [], world: undefined, version: 0, cols: [], t: [], r: [], tv: [], al: [], ct: [], cv: [], stamp: -1, av: [], at: [] };
}
/** Forget what was kept for `q` in `w`: it shares its lists with `q`, which is about to be answered for another world. */
function unkeep(w: World, q: Ask): void {
  const list = w === keptW0 ? keptA0 : w === keptW1 ? keptA1 : KEPT.get(w);
  if (list && list[q.i]) list[q.i] = undefined!;
}
/** Put `q`'s answer aside for the world it was found in, and take up the one kept for `w` (fresh if none). */
function swap(w: World, q: Ask): void {
  const a = keptOf(q.world!, q), b = keptOf(w, q);
  a.out = q.out; a.world = q.world; a.version = q.version; a.cols = q.cols; a.t = q.t; a.r = q.r; a.tv = q.tv; a.al = q.al; a.ct = q.ct; a.cv = q.cv; a.stamp = q.stamp; a.av = q.av; a.at = q.at;
  q.out = b.out; q.world = b.world; q.version = b.version; q.cols = b.cols; q.t = b.t; q.r = b.r; q.tv = b.tv; q.al = b.al; q.ct = b.ct; q.cv = b.cv; q.stamp = b.stamp; q.av = b.av; q.at = b.at;
}

/** `find` when its answer has to be found again. */
function again(w: World, q: Ask): number[] {
  const out = q.out;
  q.world = w;
  q.version = w.version;
  q.stamp = changes.n;
  // From the smallest of the tables, the others asked of each of its entities: a question about the few
  // that move costs what they do, not what the whole world does.
  let first: Table | undefined, n = 0, last = -1, sorted = true;
  for (let i = 0; i < q.comps.length; i++) {
    const t = w.comps.get(q.comps[i]);
    if (!t || !t.size) { first = undefined; break; }
    if (!first || t.size < first.size) first = t;
  }
  if (first) for (let r = 0, ids = first.ids, rows = first.n; r < rows; r++) {
    const id = ids[r];
    if (id < 0) continue;
    let all = true;
    for (let i = 0; all && i < q.comps.length; i++) all = w.has(id, q.comps[i]);
    if (!all) continue;
    if (id < last) sorted = false;
    last = out[n++] = id;
  }
  trim(out, n);
  if (!sorted) out.sort((a, b) => a - b);
  for (let i = 0; i < q.comps.length; i++) { const t = w.comps.get(q.comps[i]); q.ct[i] = t; q.cv[i] = t ? t.version : -1; }
  if (q.also) for (let i = 0; i < q.also.length; i++) {
    const m = w.comps.get(q.also[i]), col = q.cols[i] ??= [];
    for (let n = 0; n < out.length; n++) col[n] = m && m.get(out[n]);
    trim(col, out.length);
    q.av[i] = m ? m.version : -1; q.at[i] = m;
  }
  if (q.tabs) for (let i = 0; i < q.tabs.length; i++) {
    const t = w.comps.get(q.tabs[i]);
    let r = q.r[i];
    if (!r || r.length < out.length/*play*/ || mem.shared && !(r.buffer instanceof SharedArrayBuffer)/*/play*/) r = q.r[i] = /*play*/mem.shared ? sab(Int32Array, Math.max(16, 2 * out.length)) : /*/play*/new Int32Array(Math.max(16, 2 * out.length));
    // (Under 2048 the kernel is not used unless asked for, and then reads `r`: NaN says the rows are not in step.)
    /*crowd*/if (q.alk && out.length >= 2048) {
      let k = out.length && t ? t.at(out[0]) : -1, none = true;
      for (let n = 0; n < out.length; n++) {
        const at = r[n] = t ? t.at(out[n]) : -1;
        if (at >= 0) none = false;
        if (at !== n + k) k = NaN;
      }
      q.al[i] = none ? Infinity : k;
    } else {
      if (q.alk) q.al[i] = NaN;/*/crowd*/
      for (let n = 0; n < out.length; n++) r[n] = t ? t.at(out[n]) : -1;
    /*crowd*/}/*/crowd*/
    q.t[i] = t; q.tv[i] = t ? t.version : -1;
  }
  return out;
}

/** The tables `also` was read from are the world's own (not only tables with the same counts). */
function sameAlso(w: World, q: Ask): boolean {
  for (let i = 0; i < q.also!.length; i++) if (w.comps.get(q.also![i]) !== q.at[i]) return false;
  return true;
}

/** The tables an answer's rows were read from are the world's, as they were. */
function same(w: World, q: Ask): boolean {
  for (let i = 0; i < q.comps.length; i++) {
    const t = w.comps.get(q.comps[i]);
    if ((t ? t.version : -1) !== q.cv[i]) return false;
  }
  if (q.also) for (let i = 0; i < q.also.length; i++) {
    const t = w.comps.get(q.also[i]);
    if ((t ? t.version : -1) !== q.av[i]) return false;
  }
  if (q.tabs) for (let i = 0; i < q.tabs.length; i++) {
    const t = w.comps.get(q.tabs[i]);
    if ((t ? t.version : -1) !== q.tv[i]) return false;
  }
  return true;
}

// Columns by field (src/store.ts): the same index in every world's table of that component.
const at = (comp: string, f: string): number => schemaOf(comp).at.get(f)!;
const X = 0, Y = 1, Z = 2, W_ = at('box', 'w'), H_ = at('box', 'h'), D_ = at('box', 'd');
const GROUNDED = at('body', 'grounded'), RIDE = at('body', 'ride'), STEP = at('body', 'step');
const C_SPEED = at('ctrl', 'speed'), C_JUMP = at('ctrl', 'jump'), C_PLANE = at('ctrl', 'plane'), C_PLAYER = at('ctrl', 'player');
const P_AXIS = at('pace', 'axis'), P_MIN = at('pace', 'min'), P_MAX = at('pace', 'max'), P_SPEED = at('pace', 'speed');
const F_K = at('friction', 'k'), KEEP = at('bounce', 'keep'), FACE_ = at('anim', 'face');
const T_TARGET = at('trigger', 'target'), T_EVENT = at('trigger', 'event'), T_ACTION = at('trigger', 'action'), TAG_NAME = at('tag', 'name');
const R_ANGLE = at('rot', 'angle'), R_SPIN = at('rot', 'spin');
type Col = Int32Array | Float64Array | any[];
/** The column of field k of a table, made if it has none yet (a table always has its declared fields' once written). */
const colOf = (t: Table | undefined, k: number): Col => (t ? t.col(k) : NONE) as Col;
/** The same, only to read: a world copied for a search shares it until one of the two writes (src/store.ts `lent`). */
const rd = (t: Table | undefined, k: number): Col => (t ? t.read(k) : NONE) as Col;
const NONE: Col = [];
/** Axis name to column of pos or vel (x y z are the first three fields of both). */
const AX: Record<string, number> = { x: 0, y: 1, z: 2 };
/** `edge` for a column: where a body on axis k (its speed `vc[r]`) ends up when it would go to x. */
function edgeAt(x: number, vc: Col, r: number): number {
  if (x >= EDGE) { if (vc[r] > 0) vc[r] = 0; return EDGE; }
  if (x <= -EDGE) { if (vc[r] < 0) vc[r] = 0; return -EDGE; }
  return x | 0;
}


// "trigger:other" as w.overlaps holds it, made once for a pair of names rather than every tick.
const pairs = new Map<string, Map<string, string>>();
/** The two names each of those keys was made of. */
const sides = new Map<string, [string, string]>();
let pairCount = 0;
function pairKey(a: string, b: string): string {
  let of = pairs.get(a);
  let key = of?.get(b);
  if (key !== undefined) return key;
  // A game that keeps spawning new names must not grow this for ever.
  if (pairCount >= 20000) { pairs.clear(); sides.clear(); pairCount = 0; of = undefined; }
  if (!of) pairs.set(a, (of = new Map()));
  of.set(b, (key = `${a}:${b}`));
  sides.set(key, [a, b]);
  pairCount++;
  return key;
}

/** Filled in by turnbox.ts (boxes a rot or quat turns) and round.ts (circles and polygons, built on it) when a game loads them. */
export const round: {
  meets?: (w: World, a: number, b: number, near?: boolean) => boolean;
  /** Where the mover `id`, going `way` along `a` towards `to`, stops for `r`: by the outlines the two have. */
  stop?: (id: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block) => number;
  /** After a stop along `a`. True when it has turned the speed of something round with `bounce` (`bn`) along what it met: `rest` as in step. */
  turn?: (id: number, v: Vals, a: number, bn: Vals | undefined, rest: number, cur: number[], size: number[], to: number) => boolean;
  /** After that: where a mover the keys walk ends up on `a`, having gone on along a slanted side (`cur` moves across). */
  slide?: (id: number, cur: number[], size: number[], a: number, to: number, free: number) => number;
  /** Makes `r`, the box of `id` in an index, the box its outline fills when it stands turned: a solid, or with `loose` anything. */
  grow?: (w: World, id: number, r: Block, loose?: boolean) => void;
  /** Moves `cur`, the mover `id`, ahead of the `n` solids in `ids` (not plain boxes) that moved into it this tick; not of the one named `ride`. */
  pushed?: (id: number, cur: number[], size: number[], ids: number[], n: number, ride: string | undefined, k: number) => void;
  /** Adds to the `n` solids in `ids` those that stand turned and spin where they are: how many there then are. */
  spun?: (w: World, ids: number[], n: number) => number;
  /** The body `id` on the solid `o` goes round with it as it spins: added to `d`, and to `cur` up or down. */
  carry?: (o: number, id: number, cur: number[], size: number[], d: number[]) => void;
  /** The convex pieces of the polygon `pts` names: corners x,y from pos, doubled. */
  parts?: (pts: string) => number[][];
  /** 3D view: the mesh of the outline of `id`, by name; handed to the renderer when `asked` does not have it yet. */
  mesh?: (w: World, id: number, asked: Set<string>, to: { addMesh(name: string, obj: string): void }) => string | undefined;
} = {};

/**
 * Whether a scene has outlines that are not boxes as written: something round, a poly, or a box a rot or quat turns that
 * something meets as turned (2026-12-17). turnbox.ts meets a turned box as turned only where it stands still or is carried (no
 * vel, not rigid), and only what is solid, a trigger, or what a trigger looks for (by name or #tag) is met at all. A box
 * turned for show, that nothing meets, goes as its box: the step is then the same with or without turnbox.ts, and a game
 * built without it (src/build.ts `turnedMet`, which reads the folder for the same) never needs it.
 */
export const outlined = (w: World): boolean => !!(w.comps.get('round')?.size || w.comps.get('poly')?.size/*turned*/ || turnedMet(w, find(w, ROT))/*quat*/ || turnedMet(w, find(w, QUAT))/*/quat*//*/turned*/);
/*turned*/
function turnedMet(w: World, ids: number[]): boolean {
  const vel = w.comps.get('vel'), rigid = w.comps.get('rigid');
  for (let n = 0; n < ids.length; n++) {
    const id = ids[n];
    if (vel?.has(id) || rigid?.has(id)) continue;
    if (w.has(id, 'solid') || w.has(id, 'trigger')) return true;
    const tag: string | undefined = w.get(id, 'tag')?.name;
    for (let i = 0, ts = find(w, TRIGGER); i < ts.length; i++) {
      const ref: string = w.get(ts[i], 'trigger')!.target;
      if (ref === w.names[id] || (ref[0] === '#' && ref.length - 1 === tag?.length && ref.endsWith(tag))) return true;
    }
  }
  return false;
}
/*/turned*/
/**
 * Do two entities with pos and box overlap? As boxes, unless one is `round` (its outline
 * in x and y is the circle inside its box) or a `poly` (the polygon its corners name), or
 * a `rot` or `quat` turns one (an expect asks this of any two: met as turned whatever they are).
 */
export function meets(w: World, a: number, b: number): boolean {
  if (round.meets && (outlined(w)/*turned*/ || w.comps.get('rot')?.size || w.comps.get('quat')?.size/*/turned*/)) return round.meets(w, a, b);
  return overlap(w.get(a, 'pos')!, w.get(a, 'box')!, w.get(b, 'pos')!, w.get(b, 'box')!);
}

/** Do two boxes overlap on all three axes? (Every box has depth 1 at z 0 unless the scene says otherwise.) */
export function overlap(ap: Vals, ab: Vals, bp: Vals, bb: Vals): boolean {
  for (let a = 0; a < 3; a++) {
    const x = ap[P[a]], y = bp[P[a]];
    if (!(x < y + bb[S[a]] && x + ab[S[a]] > y)) return false;
  }
  return true;
}

const rowCache = new WeakMap<Vals, { src: string; rows: string[] }>();

/** Rows of a tiles component, split once per distinct content. */
export function tileRows(t: Vals): string[] {
  const src = t.rows;
  let c = rowCache.get(t);
  if (!c || c.src !== src) rowCache.set(t, (c = { src, rows: src.split('\n') }));
  return c.rows;
}

/** Tile character at a point of the map's own plane (x and y, or x and z for plane=xz), or '' outside the map. */
export function tileAt(w: World, map: number, x: number, v: number): string {
  const t: Vals = w.get(map, 'tiles')!, mp: Vals = w.get(map, 'pos')!;
  const row = tileRows(t)[fdiv(v - mp[t.plane === 'xz' ? 'z' : 'y'], t.size)];
  return row?.[fdiv(x - mp.x, t.size)] ?? '';
}

/** A blocking box: position on x, y, z, size on x, y, z, then the entity id (-1 for a tile). */
export type Block = [x: number, y: number, z: number, w: number, h: number, d: number, id: number];

/**
 * Boxes bucketed on a coarse grid: along x and along y, or z where they are spread wider that
 * way (a 3D floor). A query then looks only at the cells its region touches instead of at every
 * box. It is kept from tick to tick: a box that has moved is taken out of its cells and put in
 * those it has come to, and the whole is made anew only when it is asked about other entities.
 */
export interface SolidIndex {
  ids: number[]; box: Block[]; cells: Map<number, number[]>; big: number[]; crate: boolean[]; seen: Int32Array; query: number;
  /** The axis the cells run along beside x. */
  ax: number;
  /** For each box, whether it is in `big` and not in the cells. */
  wide: boolean[];
  /** Whose entities these were when it was last looked over, and as of which count of that world's changes. */
  world?: World; version: number;
  /**
   * The boxes the engine itself may move in a step (the entity has vel, rigid, push, rot or quat), as of
   * that count of changes (`live` -1: to be found again). Only these are looked at again while nothing else can have moved.
   */
  live: number[]; liveAt: number;
  /**
   * The lists of `cells` again, by place in a rectangle of cells (`gx`, `gy` its corner, `gw` by `gh`), where an
   * index of many boxes has one (`crowd`): an array read for a look in a cell, where the map hashes. A cell outside
   * it is looked for in `cells`. (A list `tidy` dropped can stay here, empty, until `place` makes that cell's anew.)
   */
  grid?: (number[] | undefined)[]; gx: number; gy: number; gw: number; gh: number;
  /**
   * A count of changes to what the cells hold (`gen`), and its value when `current` last finished (`was`).
   * Where it has not changed between two looks, the grid's lists are laid out flat (`flat`, as of `flatGen`):
   * cell by cell from `flatAt`, each box as its place, whether it is in that one cell only, then its box.
   * A look reads them in a row instead of going from list to box; one in one cell only is not checked as seen.
   */
  gen: number; was: number; flatGen: number; flatAt?: Int32Array; flat?: Float64Array;
}

/*crowd*/
/** Lays the grid's lists out flat (see `SolidIndex.flat`), as they are now. */
function flatten(index: SolidIndex): void {
  const grid = index.grid!, cells = index.gw * index.gh;
  let at = index.flatAt, entries = 0;
  if (!at || at.length < cells + 1) at = index.flatAt = new Int32Array(cells + 1);
  for (let c = 0; c < cells; c++) { at[c] = entries; entries += grid[c]?.length ?? 0; }
  at[cells] = entries;
  let flat = index.flat;
  if (!flat || flat.length < entries * 8) flat = index.flat = new Float64Array(Math.max(64, entries * 16));
  for (let c = 0, e = 0; c < cells; c++) {
    const list = grid[c];
    if (list) for (let k = 0; k < list.length; k++, e += 8) {
      const i = list[k], r = index.box[i];
      span(r, index.ax);
      flat[e] = i; flat[e + 1] = cx0 === cx1 && cy0 === cy1 ? 1 : 0;
      flat[e + 2] = r[0]; flat[e + 3] = r[1]; flat[e + 4] = r[2]; flat[e + 5] = r[3]; flat[e + 6] = r[4]; flat[e + 7] = r[5];
    }
  }
  index.flatGen = index.gen;
}
/*/crowd*/

// Cell edge is 4 units (2^18 in fixed-point), so a shift gives the cell coordinate.
const CELL_SHIFT = 18;
const cellKey = (cx: number, cy: number): number => (cx << 16) | (cy & 0xffff);

const empty = (list: number[]): void => trim(list, 0);

/** Fills `r` with the box of `s` as an index holds it: its own, or the one its outline fills when it stands turned (`loose`: solid or not). */
export function boxOf(w: World, s: number, r: Block, loose?: boolean): Block {
  const pt = w.comps.get('pos')!, bt = w.comps.get('box')!, pr = pt.at(s), br = bt.at(s);
  r[0] = rd(pt, X)[pr]; r[1] = rd(pt, Y)[pr]; r[2] = rd(pt, Z)[pr]; r[3] = rd(bt, W_)[br]; r[4] = rd(bt, H_)[br]; r[5] = rd(bt, D_)[br]; r[6] = s;
  round.grow?.(w, s, r, loose);
  return r;
}
const BOX_NOW: Block = [0, 0, 0, 0, 0, 0, 0], HELD: Block = [0, 0, 0, 0, 0, 0, 0];

// The cells a box touches, along x and along the index's other axis: `span` fills these.
let cx0 = 0, cx1 = 0, cy0 = 0, cy1 = 0;
function span(r: Block, a: number): void {
  // (A box with no width is in the cell its corner is in.)
  cx0 = r[0] >> CELL_SHIFT; cx1 = Math.max(cx0, (r[0] + r[3] - 1) >> CELL_SHIFT);
  cy0 = r[a] >> CELL_SHIFT; cy1 = Math.max(cy0, (r[a] + r[a + 3] - 1) >> CELL_SHIFT);
}

/** Puts box `i` of the index where it now is: in the cells it touches, or in `big`. */
function place(index: SolidIndex, i: number): void {
  span(index.box[i], index.ax);
  // Something that covers many cells (a floor, a wall) is cheaper to test every time.
  // Crates are kept there too: they move during the tick, and a cell entry would go stale.
  // So is every box of an index of a few (eight or fewer), as `probe.flat` puts them: a look over each costs less than the cells' lists.
  if ((index.wide[i] = index.crate[i] /*crowd*/|| index.ids.length < 9 /*/crowd*/|| (cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 64)) { index.big.push(i); return; }
  // `probe.flat`: the grid off, every box in `big` (KilnBench B2's ablation pair). Set it before the world is made.
  /*play*/if (probe.flat) { index.wide[i] = true; index.big.push(i); return; }/*/play*/
  index.gen++;
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
    const k = cellKey(cx, cy), list = index.cells.get(k);
    if (list) list.push(i);
    else index.cells.set(k, /*crowd*/inGrid(index, cx, cy, /*/crowd*/[i]/*crowd*/)/*/crowd*/);
  }
}

/*crowd*/
/** A new list of `cells`, for the cell (cx, cy): put in the grid too, where that has the cell. */
function inGrid(index: SolidIndex, cx: number, cy: number, list: number[]): number[] {
  const x = cx - index.gx, y = cy - index.gy;
  if (x >= 0 && x < index.gw && y >= 0 && y < index.gh) index.grid![x * index.gh + y] = list;
  return list;
}

/**
 * Gives an index of more than 64 boxes its `grid`: the rectangle of the cells that hold any, where that is
 * no more than 16 times as many cells as hold them (and 4096 more). Each list of `cells` is put in it.
 */
function gridOf(index: SolidIndex): void {
  const cells = index.cells;
  index.gw = index.gh = 0;
  // (`probe.scan`: no grid, every cell looked for in the map, as before.)
  if (index.ids.length <= 64 /*play*/|| probe.scan/*/play*/) return;
  let x0 = 0, x1 = -1, y0 = 0, y1 = -1, held = 0;
  cells.forEach((list, k) => {
    if (!list.length) return;
    const x = k >> 16, y = (k << 16) >> 16;
    if (!held++) { x0 = x1 = x; y0 = y1 = y; }
    else { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  });
  const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
  if (!held || gw * gh > 16 * held + 4096) return;
  const grid = index.grid ??= [];
  for (let i = 0; i < gw * gh; i++) grid[i] = undefined;
  trim(grid, gw * gh);
  index.gx = x0; index.gy = y0; index.gw = gw; index.gh = gh;
  cells.forEach((list, k) => {
    const x = (k >> 16) - x0, y = ((k << 16) >> 16) - y0;
    if (x >= 0 && x < gw && y >= 0 && y < gh) grid[x * gh + y] = list;
  });
}
/*/crowd*/

/** A box that goes a long way leaves empty cells behind: they are dropped before they pile up. */
function tidy(index: SolidIndex): void {
  const cells = index.cells;
  if (cells.size > 64 + 8 * index.ids.length) for (const [k, list] of cells) if (!list.length) cells.delete(k);
}

/** An index of the boxes of `solids`. `loose`: each as it stands turned, solid or not, and none a crate (triggers). */
export function buildIndex(w: World, solids: number[], into?: SolidIndex, loose?: boolean): SolidIndex {
  const n = solids.length;
  const index = into ?? { ids: [], box: [], cells: new Map<number, number[]>(), big: [], crate: [], wide: [], seen: new Int32Array(Math.max(16, n)), query: 0, ax: 1, version: -1, live: [], liveAt: -1, gen: 0, was: -1, flatGen: -1/*crowd*/, gx: 0, gy: 0, gw: 0, gh: 0/*/crowd*/ };
  const { ids, box, cells, crate } = index;
  cells.forEach(empty);
  trim(index.big, 0);
  index.gen++;
  // (No grid while the boxes are put in: `place` fills it only once it is made, below.)
  /*crowd*/index.gw = index.gh = 0;/*/crowd*/
  // How far the boxes reach between them, along y and along z: the cells run along the wider.
  let y0 = 0, y1 = 0, z0 = 0, z1 = 0;
  for (let i = 0; i < n; i++) {
    const s = solids[i], r = boxOf(w, s, box[i] ?? (box[i] = [0, 0, 0, 0, 0, 0, 0]), loose);
    ids[i] = s;
    crate[i] = !loose && w.has(s, 'push');
    if (!i || r[1] < y0) y0 = r[1];
    if (!i || r[1] + r[4] > y1) y1 = r[1] + r[4];
    if (!i || r[2] < z0) z0 = r[2];
    if (!i || r[2] + r[5] > z1) z1 = r[2] + r[5];
  }
  trim(ids, n); trim(box, n); trim(crate, n); trim(index.wide, n);
  index.ax = z1 - z0 > y1 - y0 ? 2 : 1;
  for (let i = 0; i < n; i++) place(index, i);
  tidy(index);
  /*crowd*/gridOf(index);/*/crowd*/
  if (index.seen.length < n) index.seen = new Int32Array(n * 2);
  else index.seen.fill(0);
  index.query = 0;
  index.liveAt = -1;
  return index;
}

const MOVED_BY_STEP = ['vel', 'rigid', 'push', 'quat', 'parent'];
/**
 * Finds the boxes of `index` that a step can move by itself: see `live`. A `rot` turns in a step only by its
 * spin, which nothing but a script or a tool changes (and then the index looks at every box): a wall that
 * stands turned and does not spin stays out (the 360 slabs of a round wall are not looked at every tick).
 */
function lively(w: World, index: SolidIndex): void {
  const { ids, live } = index;
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    let moves = !!w.get(ids[i], 'rot')?.spin;
    for (let k = 0; !moves && k < MOVED_BY_STEP.length; k++) moves = w.has(ids[i], MOVED_BY_STEP[k]);
    if (moves) live[n++] = i;
  }
  trim(live, n);
  index.liveAt = w.version;
}

let lastIndex: SolidIndex | undefined;
/** Whether this tick's moving asks the solids' index: without physics, with outlines or solids that drift, or a mover that is not a rigid body or a solid. */
function asksIndex(w: World): boolean {
  if (!w.physics || shaped || DRIFTS.length) return true;
  const ids = find(w, MOVERS), rows = MOVERS.r;
  for (let n = 0; n < ids.length; n++) if (rows[8][n] < 0 && rows[3][n] < 0) return true;
  return false;
}
/** Worlds stepped before (marked as a step ends), and the index of each one that came back after another world was stepped (bench --envs, a batch). */
const SEEN = new WeakSet<World>(), INDEXES = new WeakMap<World, SolidIndex>();
/**
 * The solids' index of `w`. One world, or a world new to the step (a copy for a rollback), goes on from the last index,
 * as before. A world that comes back after another one keeps an index of its own: many worlds stepped in turn would
 * otherwise each move every box of the one index to where their own are, every tick. (`current` checks either way.)
 */
function solids(w: World): SolidIndex {
  const own = INDEXES.get(w), back = !own && !!lastIndex && lastIndex.world !== w && SEEN.has(w);
  const index = current(w, SOLID, own ?? (back ? undefined : lastIndex));
  if (own || back) INDEXES.set(w, index);
  return (lastIndex = index);
}

/** The solids' index as the solids stand now, for whoever asks between two ticks or from a script (src/ray.ts). */
/*ray*/export const solidsOf = solids;/*/ray*/

/** A solid was put somewhere else in the middle of a tick (what it had caught stopped it): the tick's index is told where it now is. */
export function reindex(w: World): void { current(w, SOLID, now.index); }

/**
 * The index of the entities `q` asks for as they stand now (`q` has pos, box and poly in its
 * columns, then what makes one a crate): `old` while it is of the same ones, each box that has
 * moved since put where it is; else made anew.
 */
function current(w: World, q: Ask, old: SolidIndex | undefined, loose?: boolean): SolidIndex {
  const ids = find(w, q), rows = q.r, n = ids.length;
  let same = !!old && old.ids.length === n;
  if (same && (old!.world !== w || old!.version !== w.version)) {
    for (let i = 0; same && i < n; i++) same = old!.ids[i] === ids[i] && old!.crate[i] === (!loose && rows[3][i] >= 0);
  }
  if (!same) {
    old = buildIndex(w, ids, old, loose);
    /*play*/probe.n.rebuilt++;/*/play*/
  } else {
    const index = old!, t = BOX_NOW;
    // Since the last look at this world nothing has gained or lost a component and no script has run
    // (a script may write any position, and whoever moves a thing from outside a step raises the count):
    // then only what a step moves by itself can have gone elsewhere, and only that is looked at.
    const kept = index.world === w && index.version === w.version && !w.pre.length && !w.post.length;
    if (!kept) index.liveAt = -1;
    else if (index.liveAt !== w.version) lively(w, index);
    const live = index.live, m = kept ? live.length : n;
    const PX = rd(q.t[0], X), PY = rd(q.t[0], Y), PZ = rd(q.t[0], Z), BW = rd(q.t[1], W_), BH = rd(q.t[1], H_), BD = rd(q.t[1], D_);
    for (let k = 0; k < m; k++) {
      const i = kept ? live[k] : k;
      const pr = rows[0][i], br = rows[1][i], r = index.box[i];
      t[0] = PX[pr]; t[1] = PY[pr]; t[2] = PZ[pr]; t[3] = BW[br]; t[4] = BH[br]; t[5] = BD[br];
      if (shaped) round.grow?.(w, ids[i], t, loose);
      if (r[0] === t[0] && r[1] === t[1] && r[2] === t[2] && r[3] === t[3] && r[4] === t[4] && r[5] === t[5]) continue;
      /*play*/probe.n.moved++;/*/play*/
      // One in `big` stays there. Another leaves the cells it was in for those it has come to.
      const wide = index.wide[i];
      if (!wide) {
        index.gen++;
        span(r, index.ax);
        for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
          const list = index.cells.get(cellKey(cx, cy))!, at = list.indexOf(i);
          if (at >= 0) { list[at] = list[list.length - 1]; list.pop(); }
        }
      }
      for (let k = 0; k < 6; k++) r[k] = t[k];
      if (!wide) place(index, i);
    }
    tidy(index);
    // `seen` holds query numbers; start them over long before they stop fitting.
    if (index.query > 1e9) { index.query = 0; index.seen.fill(0); }
  }
  old!.world = w; old!.version = w.version;
  // What the cells hold has stayed as it was since the last look: it is laid out flat for the looks to come.
  /*crowd*/if (old!.gw && old!.gen === old!.was && old!.flatGen !== old!.gen /*play*/&& !probe.scan/*/play*/) flatten(old!);/*/crowd*/
  old!.was = old!.gen;
  /*play*/if (probe.check) checkIndex(w, q, old!, loose);/*/play*/
  return old!;
}

/*play*/
/**
 * The cache check (BORROW 47), on while `probe.check` is set: what a kept answer says is held
 * against the same worked out afresh, and the first difference is an error naming the tick.
 * It makes a tick far slower; a built game carries none of it.
 */
const cacheError = (w: World, what: string): Error => new Error(`cache check failed at tick ${w.tick}: ${what}`);
const CHECK_BOX: Block = [0, 0, 0, 0, 0, 0, 0];

/** An index after `current`: every box where its entity now is, in exactly the cells it touches or in `big`. */
function checkIndex(w: World, q: Ask, index: SolidIndex, loose?: boolean): void {
  const want = w.query(...q.comps), what = loose ? 'trigger index' : 'solid index';
  if (want.length !== index.ids.length || want.some((id, i) => id !== index.ids[i])) throw cacheError(w, `${what} holds other entities than the world`);
  let entries = 0, wide = 0;
  for (let i = 0; i < want.length; i++) {
    const id = want[i], r = index.box[i], t = boxOf(w, id, CHECK_BOX, loose), name = w.names[id];
    if (index.crate[i] !== (!loose && w.has(id, 'push'))) throw cacheError(w, `${what}: ${name} is${index.crate[i] ? '' : ' not'} kept as a crate`);
    for (let k = 0; k < 6; k++) if (r[k] !== t[k]) throw cacheError(w, `${what}: ${name} is kept at [${r.slice(0, 6).join(' ')}], it is at [${t.slice(0, 6).join(' ')}]`);
    if (index.wide[i]) {
      wide++;
      if (!index.big.includes(i)) throw cacheError(w, `${what}: ${name} is wide but not in big`);
      continue;
    }
    span(r, index.ax);
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      entries++;
      if (!index.cells.get(cellKey(cx, cy))?.includes(i)) throw cacheError(w, `${what}: ${name} is missing from a cell it touches`);
    }
  }
  let held = 0;
  index.cells.forEach((list, k) => {
    held += list.length;
    const x = (k >> 16) - index.gx, y = ((k << 16) >> 16) - index.gy;
    if (list.length && x >= 0 && x < index.gw && y >= 0 && y < index.gh && index.grid![x * index.gh + y] !== list) throw cacheError(w, `${what}: the grid holds another list for a cell than the map`);
  });
  if (held !== entries || index.big.length !== wide) throw cacheError(w, `${what}: ${held - entries} cell entries and ${index.big.length - wide} in big are left over`);
  // The flat lists, where a look would read them: the grid's lists in order, each box as it is now.
  if (index.flatGen === index.gen && index.gw) {
    const at = index.flatAt!, flat = index.flat!;
    for (let c = 0; c < index.gw * index.gh; c++) {
      const list = index.grid![c] ?? [];
      if (at[c + 1] - at[c] !== list.length) throw cacheError(w, `${what}: the flat lists hold ${at[c + 1] - at[c]} boxes for a cell that holds ${list.length}`);
      for (let k = 0; k < list.length; k++) {
        const e = (at[c] + k) * 8, i = list[k], r = index.box[i];
        span(r, index.ax);
        const one = cx0 === cx1 && cy0 === cy1 ? 1 : 0;
        if (flat[e] !== i || flat[e + 1] !== one || [0, 1, 2, 3, 4, 5].some((j) => flat[e + 2 + j] !== r[j])) throw cacheError(w, `${what}: the flat lists keep ${w.names[index.ids[i]]} other than it is`);
      }
    }
  }
}

/** Every answer `find` keeps for this world as of its count of changes: the same ids and columns as asked afresh. */
function checkFinds(w: World): void {
  for (const q of ASKS) {
    if (q.world !== w || q.version !== w.version) continue;
    const want = w.query(...q.comps);
    if (want.length !== q.out.length || want.some((id, i) => id !== q.out[i])) throw cacheError(w, `find(${q.comps.join(' ')}) keeps ${q.out.length} entities, the world has ${want.length}: a map in world.comps was changed without raising world.version`);
    if (q.also) for (let i = 0; i < q.also.length; i++) {
      const m = w.comps.get(q.also[i]);
      for (let n = 0; n < want.length; n++) if (q.cols[i][n] !== m?.get(want[n])) throw cacheError(w, `find(${q.comps.join(' ')}) keeps an old ${q.also[i]} of ${w.names[want[n]]}`);
    }
    if (q.tabs) for (let i = 0; i < q.tabs.length; i++) {
      const t = w.comps.get(q.tabs[i]);
      for (let n = 0; n < want.length; n++) if (q.r[i][n] !== (t ? t.at(want[n]) : -1)) throw cacheError(w, `find(${q.comps.join(' ')}) keeps an old row of ${q.tabs[i]} for ${w.names[want[n]]}`);
    }
  }
}
/*/play*/

/** A list of blockers that is filled again and again, with the boxes it made for tiles. */
export interface Hits { list: Block[]; tiles: Block[] }
const hitList = (): Hits => ({ list: [], tiles: [] });
const MOVE_HITS = hitList(), SHOVE_HITS = hitList();

/**
 * Solid boxes and solid tiles that overlap the region lo..hi (half-open on each axis), except `self`.
 * The callers only take minima and maxima over the result, so its order does not affect the simulation.
 */
export function blockers(w: World, self: number, index: SolidIndex, maps: number[], lo: number[], hi: number[], into: Hits = hitList()): Block[] {
  const out = into.list;
  let n = gather(index, self, lo, hi), made = 0;
  for (let i = 0; i < n; i++) out[i] = index.box[FOUND[i]];
  /*pass*/if (passes) n = sieve(w, self, out, n);/*/pass*/
  for (let k = 0, all = maps; k < all.length; k++) {
    const m = all[k];
    /*pass*/if (lets(w, self, m)) continue;/*/pass*/
    const t: Vals = w.get(m, 'tiles')!, mp: Vals = w.get(m, 'pos')!;
    const size = t.size, solid = t.solid, rows = tileRows(t)/*oneway*/, oc: string = ow ? w.get(m, 'oneway')?.chars ?? '' : ''/*/oneway*/;
    // Rows run along `vi` (y, or z for a floor plan); `wi` is the axis the cells are extruded on.
    const vi = t.plane === 'xz' ? 2 : 1, wi = 3 - vi;
    const depth = t.depth, at = AT;
    at[0] = mp.x; at[1] = mp.y; at[2] = mp.z;
    if (!(lo[wi] < at[wi] + depth && hi[wi] > at[wi])) continue;
    const c0 = Math.max(0, fdiv(lo[0] - at[0], size)), c1 = fdiv(hi[0] - 1 - at[0], size);
    const r0 = Math.max(0, fdiv(lo[vi] - at[vi], size)), r1 = Math.min(rows.length - 1, fdiv(hi[vi] - 1 - at[vi], size));
    for (let r = r0; r <= r1; r++) {
      const row = rows[r];
      for (let c = c0; c <= c1 && c < row.length; c++) {
        if (!solid.includes(row[c])/*oneway*/ && !oc.includes(row[c])/*/oneway*/) continue;
        const b = into.tiles[made] ?? (into.tiles[made] = [0, 0, 0, 0, 0, 0, -1]);
        made++;
        /*oneway*/b[6] = oc.includes(row[c]) ? -2 : -1;/*/oneway*/
        b[0] = at[0] + c * size; b[3] = size;
        b[vi] = at[vi] + r * size;
        b[vi + 3] = size;
        b[wi] = at[wi];
        b[wi + 3] = depth;
        out[n++] = b;
      }
    }
  }
  trim(out, n);
  return out;
}

const AT = [0, 0, 0];

/** Which boxes of an index `gather` last found: their places in it. */
export const FOUND: number[] = [];

/**
 * Finds the boxes of the index that overlap the region lo..hi, but for that of `self`: how many,
 * with their places in FOUND. Lowest id first, so that nothing a mover meets hangs on how
 * the index happens to hold things: it is a matter of where they are and of nothing else.
 */
export function gather(index: SolidIndex, self: number, lo: number[], hi: number[]): number {
  let n = 0;
  const q = ++index.query, a = index.ax, big = index.big;
  /*play*/probe.n.queries++;/*/play*/
  for (let i = 0; i < big.length; i++) n = take(index, big[i], q, self, lo, hi, n);
  /*play*/probe.n.tested += big.length;/*/play*/
  // With nothing in the cells (a floor and walls only) there is nothing to look up.
  if (big.length < index.ids.length) {
    // (A region with no width looks in the cell it is in.)
    const x0 = lo[0] >> CELL_SHIFT, x1 = Math.max(x0, (hi[0] - 1) >> CELL_SHIFT), y0 = lo[a] >> CELL_SHIFT, y1 = Math.max(y0, (hi[a] - 1) >> CELL_SHIFT);
    /*crowd*/const flat = index.flatGen === index.gen ? index.flat : undefined, at = index.flatAt!, seen = index.seen, ids = index.ids;/*/crowd*/
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      /*crowd*/const gx = cx - index.gx, gy = cy - index.gy;
      if (flat && gx >= 0 && gx < index.gw && gy >= 0 && gy < index.gh) {
        const c = gx * index.gh + gy, end = at[c + 1] * 8;
        /*play*/probe.n.cells++; probe.n.tested += at[c + 1] - at[c];/*/play*/
        for (let e = at[c] * 8; e < end; e += 8) {
          const i = flat[e];
          if (!flat[e + 1]) { if (seen[i] === q) continue; seen[i] = q; }
          if (ids[i] === self) continue;
          if (lo[0] < flat[e + 2] + flat[e + 5] && hi[0] > flat[e + 2] && lo[1] < flat[e + 3] + flat[e + 6] && hi[1] > flat[e + 3] && lo[2] < flat[e + 4] + flat[e + 7] && hi[2] > flat[e + 4]) FOUND[n++] = i;
        }
        continue;
      }/*/crowd*/
      const list = /*crowd*/gx >= 0 && gx < index.gw && gy >= 0 && gy < index.gh ? index.grid![gx * index.gh + gy] : /*/crowd*/index.cells.get(cellKey(cx, cy));
      /*play*/probe.n.cells++; if (list) probe.n.tested += list.length;/*/play*/
      if (list) for (let i = 0; i < list.length; i++) n = take(index, list[i], q, self, lo, hi, n);
    }
  }
  // The places go as the ids do. Few are found at a time: each is put where it belongs among those before it.
  for (let i = 1; i < n; i++) {
    const x = FOUND[i];
    let j = i;
    for (; j > 0 && FOUND[j - 1] > x; j--) FOUND[j] = FOUND[j - 1];
    FOUND[j] = x;
  }
  /*play*/probe.n.found += n;/*/play*/
  return n;
}

/** Add box `i` of the index to FOUND if this query has not seen it and it overlaps the region. */
function take(index: SolidIndex, i: number, q: number, self: number, lo: number[], hi: number[], n: number): number {
  if (index.seen[i] === q) return n;
  index.seen[i] = q;
  if (index.ids[i] === self) return n;
  const r = index.box[i];
  if (lo[0] < r[0] + r[3] && hi[0] > r[0] && lo[1] < r[1] + r[4] && hi[1] > r[1] && lo[2] < r[2] + r[5] && hi[2] > r[2]) FOUND[n++] = i;
  return n;
}

/** Fill `lo` and `hi` with the region a box at `cur` covers going along axis `a` as far as `to`. */
function swept(cur: number[], size: number[], a: number, to: number, lo: number[], hi: number[]): void {
  for (let i = 0; i < 3; i++) { lo[i] = cur[i]; hi[i] = cur[i] + size[i]; }
  lo[a] = Math.min(cur[a], to);
  hi[a] = Math.max(cur[a], to) + size[a];
}

// A mover's position, movement and size, and the region it is about to cross.
const VEL3: Col[] = [NONE, NONE, NONE];
const CUR = [0, 0, 0], D = [0, 0, 0], SIZE = [0, 0, 0], LO = [0, 0, 0], HI = [0, 0, 0];
const SHOVE_AT = [0, 0, 0], SHOVE_SIZE = [0, 0, 0], SHOVE_LO = [0, 0, 0], SHOVE_HI = [0, 0, 0];

/** Move a crate along one axis by up to `want`, stopping at whatever blocks it. Returns how far it went. */
function shove(w: World, crate: Block, a: number, want: number): number {
  const from = crate[a];
  for (let i = 0; i < 3; i++) { SHOVE_AT[i] = crate[i]; SHOVE_SIZE[i] = crate[i + 3]; }
  let to = reach(crate[6], SHOVE_AT, SHOVE_SIZE, a, (from + want) | 0, want);
  if (w.physics && to !== from) {
    const hit = physicsSweep(w, SHOVE_AT, SHOVE_SIZE, a, to - from, want, crate[6], headroom);
    if (hit) to = from + hit.go;
  }
  // The same array sits in the index, so later queries this tick see the crate where it now is.
  // (It is the box that holds the crate as it stands turned, so the crate goes as far as that has.)
  crate[a] = to;
  const p: Vals = w.get(crate[6], 'pos')!;
  p[P[a]] += to - from;
  return to - from;
}

/*quat*/const TURNED: [number, number] = [0, 0];

/**
 * Turn a quaternion component by the angle vector (tx, ty, tz), in degrees about the world
 * axes. The small turn is built at 2^24 scale and the product rounded to fixed-point once,
 * so the error per tick is half a unit and does not lean one way.
 */
export function spinQuat(q: Vals, tx: number, ty: number, tz: number): void {
  const angle = isqrt(tx * tx + ty * ty + tz * tz);
  if (angle === 0) return;
  sinCos24(angle >> 1, TURNED);
  const s = TURNED[0], c = TURNED[1];
  const ax = Math.round((tx * s) / angle), ay = Math.round((ty * s) / angle), az = Math.round((tz * s) / angle);
  const x = q.x, y = q.y, z = q.z, v = q.w;
  // (ax, ay, az, c) * (x, y, z, v): the new turn applied after the old one.
  const nx = c * x + ax * v + ay * z - az * y;
  const ny = c * y - ax * z + ay * v + az * x;
  const nz = c * z + ax * y - ay * x + az * v;
  const nw = c * v - ax * x - ay * y - az * z;
  // Back to unit length. The four are at 2^40 scale; 2^-12 brings their squares under 2^53.
  const px = Math.round(nx / 4096), py = Math.round(ny / 4096), pz = Math.round(nz / 4096), pw = Math.round(nw / 4096);
  const len = isqrt(px * px + py * py + pz * pz + pw * pw);
  if (len === 0) return;
  q.x = Math.round((px * ONE) / len); q.y = Math.round((py * ONE) / len); q.z = Math.round((pz * ONE) / len); q.w = Math.round((pw * ONE) / len);
}/*/quat*/

const held = (w: World, action: string, player: number): number => (w.on(action, player) ? 1 : 0);
const tagOf = (w: World, id: number): string => (w.get(id, 'tag')?.name as string | undefined) ?? '';

/**
 * Where a mover at `cur` going `way` along axis `a` has to stop for `r`, if that is before `to`.
 * One it is already inside (a lift that came up under it, a door that shut on it) stops it only
 * along the axis it is least far in on, and only from going further in: there it is put back at
 * that face. Any other way it is free to go.
 */
export function stopped(to: number, way: number, cur: number[], size: number[], a: number, r: Block): number {
  const from = cur[a], at = way > 0 ? r[a] - size[a] : r[a] + r[a + 3], deep = way > 0 ? from - at : at - from;
  if (deep <= 0) return way > 0 ? Math.min(to, at) : Math.max(to, at);

  // Its middle is past the other's: it is on its way out.
  if ((2 * (from - r[a]) + size[a] - r[a + 3]) * way >= 0) return to;
  // An axis on which the two fill the same span (z, in 2D) says nothing.
  for (let b = 0; b < 3; b++) if (b !== a && (cur[b] !== r[b] || size[b] !== r[b + 3]) && Math.min(cur[b] + size[b] - r[b], r[b] + r[b + 3] - cur[b]) < deep) return to;
  return at;
}

// Whether the scene has outlines that are not boxes: most have none and pay nothing for them.
let shaped = false;

/*oneway*/
// One-way solids (the part `oneway`): the way gravity pulls along y (1: down, also without gravity; -1: up), set each
// tick; 0 in a world without one. OWD: the pos of each that moves this tick (they are in DRIFTS).
let ow = 0;
const OWD = new Set<Vals>();
/** Whether `r` is a one-way solid: a box with `oneway`, or a tile of its `chars` (-2). */
const one = (w: World, r: Block): boolean => r[6] === -2 || (r[6] >= 0 && w.has(r[6], 'oneway'));
/** Whether a one-way `r` lets a mover at `from` going `way` along `a` through: anything but coming down onto its top. */
const thru = (r: Block, a: number, way: number, from: number, size: number[]): boolean =>
  one(now.w, r) && (a !== 1 || way * ow < 0 || (ow > 0 ? from + size[1] > r[1] : from < r[1] + r[4]));
/**
 * A ctrl body with down and up held, standing on one-way solids and nothing else: it drops through. It is put one unit
 * into them, where they no longer hold it, and does not jump. (Under gravity down y; not off one that sinks.)
 */
function drop(w: World, id: number): boolean {
  const p: Vals = w.get(id, 'pos')!, b: Vals | undefined = w.get(id, 'box');
  if (!b) return false;
  LO[0] = p.x; LO[1] = p.y + b.h; LO[2] = p.z; HI[0] = p.x + b.w; HI[1] = LO[1] + 1; HI[2] = p.z + b.d;
  const hits = blockers(w, id, solids(w), find(w, MAPS), LO, HI, MOVE_HITS);
  if (!hits.length || hits.some((r) => !one(w, r))) return false;
  p.y += 1;
  return true;
}
/*/oneway*/

/*surface*/
// Ground that is slippery or gives back (the part `surface`). `skins`: whether the world of this tick has any, set as the tick begins.
let skins = false;
const SKINNED = ask('surface', 'tiles', 'pos');
/** The `surface` of what `r` is: a solid's, or that of the map whose tile it is. */
function skinOf(w: World, r: Block): Vals | undefined {
  if (r[6] >= 0) return w.get(r[6], 'surface');
  for (const m of find(w, SKINNED)) {
    const p: Vals = w.get(m, 'pos')!, t: Vals = w.get(m, 'tiles')!, s: Vals = w.get(m, 'surface')!, v = t.plane === 'xz' ? 2 : 1;
    const ch = tileRows(t)[(r[v] - p[P[v]]) / t.size]?.[(r[0] - p.x) / t.size];
    if (ch !== undefined && r[3] === t.size && r[3 - v] === p[P[3 - v]] && t.solid.includes(ch) && (!s.chars || s.chars.includes(ch))) return s;
  }
}
/**
 * A ctrl body on the ground, whose keys just set how fast it goes: where all it stands on has a surface with less friction than
 * other ground (0.5), it comes to that speed from the one it had (`ox`, `oz`) no faster than a crate sliding there comes to rest:
 * by gravity times the root of 0.5 (its own, as a rigid's) times the surface's, a second. On anything else at once, as ever.
 */
function slip(w: World, id: number, VX: Col, VZ: Col, vr: number, ox: number, oz: number): void {
  const p: Vals = w.get(id, 'pos')!, b: Vals | undefined = w.get(id, 'box'), on = w.ids.get(w.get(id, 'body')!.ride as string);
  if (!b) return;
  LO[0] = p.x; LO[1] = p.y + b.h; LO[2] = p.z; HI[0] = p.x + b.w; HI[1] = LO[1] + 1; HI[2] = p.z + b.d;
  // (On a rigid crate there is nothing here: it stands as on other ground.)
  let grip = -1;
  for (const r of blockers(w, id, solids(w), find(w, MAPS), LO, HI, MOVE_HITS)) {
    // An outline is only near its box: it is under its feet when it is what it rides.
    if (r[6] < 0 || r[6] === on || !(w.has(r[6], 'poly') || w.has(r[6], 'round'))) grip = Math.max(grip, skinOf(w, r)?.friction ?? 32768);
  }
  if (grip < 0 || grip >= 32768) return;
  setPart(w.tick % w.hz, w.hz);
  const most = part(mul(isqrt(grip * 32768), Math.abs(w.gy))), dx = VX[vr] - ox, dz = VZ[vr] - oz, l = isqrt(dx * dx + dz * dz);
  if (l > most) { VX[vr] = ox + (((dx * most) / l) | 0); VZ[vr] = oz + (((dz * most) / l) | 0); }
}
/*/surface*/

/*pass*/
// What goes through what (the component `pass`). `passes`: whether the world of this tick has any, set as the tick begins.
let passes = false;
const REFS = new Map<string, string[]>();
/** The names and #tags a `pass` lists. */
export function refsOf(what: string): string[] {
  let r = REFS.get(what);
  if (!r) REFS.set(what, r = what.split(',').filter(Boolean));
  return r;
}
/** Whether `a` lists `b`, by its name or its #tag. */
function lists(w: World, a: number, b: number): boolean {
  const p: Vals | undefined = w.get(a, 'pass');
  if (!p) return false;
  const tag: string | undefined = w.get(b, 'tag')?.name, name = w.names[b], refs = refsOf(p.what);
  for (let i = 0; i < refs.length; i++) {
    const r = refs[i];
    if (r === name || (r[0] === '#' && r.length - 1 === tag?.length && r.endsWith(tag))) return true;
  }
  return false;
}
/** Whether `a` and `b` go through each other: one of them lists the other. */
export const lets = (w: World, a: number, b: number): boolean => passes && (lists(w, a, b) || lists(w, b, a));
/** What says which solids let the mover `id` through, as text: two movers with the same meet the same (src/nav.ts keeps what it found by it). */
export function passKey(w: World, id: number): string {
  if (!passes) return '';
  const name = w.names[id]!;
  let named = '';
  for (const p of w.comps.get('pass')!.values()) if (refsOf(p.what as string).includes(name)) { named = name; break; }
  return ` ${w.get(id, 'pass')?.what ?? ''} #${tagOf(w, id)} ${named}`;
}
/** Of the `n` blockers in `out`, those that `self` does not go through, in their order: how many. */
function sieve(w: World, self: number, out: Block[], n: number): number {
  let k = 0;
  for (let i = 0; i < n; i++) if (!lets(w, self, out[i][6])) out[k++] = out[i];
  return k;
}
/*/pass*/

/** `stopped`, by the outlines the two have: the mover `id` going `way` along `a`, and `r` in its way. */
const halt = (id: number, to: number, way: number, cur: number[], size: number[], a: number, r: Block): number =>
  /*oneway*/ow && thru(r, a, way, cur[a], size) ? to : /*/oneway*/shaped ? round.stop!(id, to, way, cur, size, a, r) : stopped(to, way, cur, size, a, r);

/** Of `hits`, the entity a fall from `cur` towards `far` comes to rest on at `to` (the lowest id if several), or -1. */
function onto(id: number, cur: number[], size: number[], far: number, to: number, hits: Block[]): number {
  let ride = -1;
  for (let n = 0; n < hits.length; n++) {
    const r = hits[n];
    // Among boxes that is the one whose top it rests on; an outline has to be asked where it stops the fall.
    if (r[6] >= 0 && (ride < 0 || r[6] < ride) && (shaped ? round.stop!(id, far, 1, cur, size, 1, r) : r[1] - size[1]) === to) ride = r[6];
  }
  return ride;
}

/*surface*/
/** The most that what stopped the mover `id` at `to` gives back of its speed (`surface` bounce=), of `hits`. */
function given(w: World, id: number, far: number, way: number, cur: number[], size: number[], a: number, hits: Block[], to: number): number {
  let most = 0;
  for (const r of hits) {
    const s = skinOf(w, r);
    if (s && s.bounce > most && halt(id, far, way, cur, size, a, r) === to) most = s.bounce;
  }
  return most;
}
/*/surface*/

/*blocked*/
// What stopped each side of a mover with `blocked` (the part `blocked`). `stops`: whether the world has any, set as the movers begin.
let stops = false;
/** The side of a mover that meets what is in its way along each axis: going back along it, then forth. */
const SIDES = [['left', 'right'], ['up', 'down'], ['back', 'front']];
const BLOCKED = ask('blocked');
/** Nothing has stopped any of them yet this tick. */
function unstopped(w: World): void {
  const ids = find(w, BLOCKED);
  stops = ids.length > 0;
  for (let n = 0; n < ids.length; n++) {
    const t: Vals = w.get(ids[n], 'blocked')!, who = `'${w.names[ids[n]]}'`;
    if (w.has(ids[n], 'rigid')) throw new KilnFail([{ code: 'K143', file: 'scene', line: 0, msg: `${who} is rigid: blocked cannot say what stops a rigid body yet`, hint: 'put blocked on the mover that meets it' }]);
    for (const s of SIDES) for (const k of s) if (t[k]) t[k] = '';
  }
}
/** Which map the tile's box `r`, in the way of `id`, is of (the lowest id, if two lie there). */
function mapOf(w: World, id: number, r: Block): number {
  for (const m of now.maps) {
    /*pass*/if (lets(w, id, m)) continue;/*/pass*/
    const p: Vals = w.get(m, 'pos')!, t: Vals = w.get(m, 'tiles')!, v = t.plane === 'xz' ? 2 : 1;
    const c = (r[0] - p.x) / t.size, l = (r[v] - p[P[v]]) / t.size, row = tileRows(t)[l], u = 3 - v;
    if (r[3] === t.size && r[u] === p[P[u]] && Number.isInteger(c) && row?.[c] !== undefined && (t.solid.includes(row[c])/*oneway*/ || (w.get(m, 'oneway')?.chars as string | undefined)?.includes(row[c])/*/oneway*/)) return m;
  }
  return -1;
}
/**
 * The mover `id`, going `way` along `a` from `cur` towards `far`, was stopped at `to`: by the rigid body `under`, or by whichever
 * of `hits` stops it there. Its name goes to that side: of several (a crate it pushes and a wall behind another) the lowest id's.
 */
function stoppedBy(w: World, id: number, cur: number[], size: number[], a: number, way: number, far: number, to: number, hits: Block[], under: number): void {
  const t: Vals | undefined = w.get(id, 'blocked');
  if (!t) return;
  let by = under;
  if (by < 0) for (let n = 0; n < hits.length; n++) {
    if (halt(id, far, way, cur, size, a, hits[n]) !== to) continue;
    const o = hits[n][6] < 0 ? mapOf(w, id, hits[n]) : hits[n][6];
    if (o >= 0 && (by < 0 || o < by)) by = o;
  }
  const side = SIDES[a][way > 0 ? 1 : 0], had = w.ids.get(t[side]);
  if (by >= 0 && !(had !== undefined && had < by)) t[side] = w.names[by];
}
/*/blocked*/

// What this tick's sweeps go through: the world, its solids and its maps.
export const now = {} as { w: World; index: SolidIndex; maps: number[] };

/** Where a move of `cur` along `on` towards `to` ends, among what is solid. `boxed`: whatever the mover's outline, it goes as its box. */
export function reach(id: number, cur: number[], size: number[], on: number, to: number, way: number, boxed?: boolean): number {
  swept(cur, size, on, to, SHOVE_LO, SHOVE_HI);
  const hits = blockers(now.w, id, now.index, now.maps, SHOVE_LO, SHOVE_HI, SHOVE_HITS);
  for (let n = 0; n < hits.length; n++) to = boxed ? /*oneway*/ow && thru(hits[n], on, way, cur[on], size) ? to : /*/oneway*/stopped(to, way, cur, size, on, hits[n]) : halt(id, to, way, cur, size, on, hits[n]);
  return to;
}

/** How far a box goes along `a`, up to `want`, before something solid (never back): what lies on a lift, asked by src/rigid.ts. */
function headroom(id: number, cur: number[], size: number[], a: number, want: number): number {
  const got = reach(id, cur, size, a, (cur[a] + want) | 0, want, true) - cur[a];
  return want > 0 ? Math.max(0, got) : Math.min(0, got);
}

/*body*/
/** Where a mover that a moving solid takes along to `to` (all that `reach` lets it) ends: up, no further than what lies on its head has room for. */
function taken(w: World, id: number, cur: number[], size: number[], a: number, to: number, way: number): number {
  return w.physics && (to - cur[a]) * way > 0 ? cur[a] + physicsRise(w, cur, size, a, to - cur[a], id, headroom) : to;
}
/*/body*/

/**
 * A ledge in the way of a walking body: up by no more than `step`, across at that height,
 * and down again onto it, each a swept move like any other. True, with `cur` moved on
 * `a` and y, when that takes the body further than `got`, where staying down left it.
 */
function climb(w: World, id: number, cur: number[], size: number[], a: number, want: number, got: number, step: number): boolean {
  const from = cur[a], y0 = cur[1], up = reach(id, cur, size, 1, (y0 - step) | 0, -1);
  if (up >= y0) return false;
  cur[1] = up;
  let to = reach(id, cur, size, a, (from + want) | 0, want);
  if (w.physics && to !== from) {
    const hit = physicsSweep(w, cur, size, a, to - from, want, id, headroom);
    if (hit) to = from + hit.go;
  }
  if (want > 0 ? to <= got : to >= got) { cur[1] = y0; return false; }
  cur[a] = to;
  // Down onto the ledge, and never lower than it stood.
  cur[1] = reach(id, cur, size, 1, y0, 1);
  return true;
}

/** Entities this tick's triggers and buttons despawn, once all of them have run. */
const DOOMED: number[] = [];

/** Entities and tags this tick's actions put back as the scene began, with the event that asked. */
const RESETS: string[] = [];

/** Do what a trigger, button, timer or `when` says; `who` is named by a load event, `cause` is the event behind it. */
export function act(w: World, action: string, self: number, other: number | undefined, who: string, cause: string): void {
  if (action === 'none') return;
  for (const a of action.split('+')) {
    if (a === 'despawn-self') DOOMED.push(self);
    else if (a === 'despawn-other' && other !== undefined) DOOMED.push(other);
    else if (a.startsWith('despawn:')) DOOMED.push(...w.match(a.slice(8)));
    // Headless this is only an event; the player reacts to it by opening the scene.
    else if (a.startsWith('load:')) w.events.push({ tick: w.tick, name: 'load', a: a.slice(5), b: who });
    else if (a.startsWith('emit:')) w.events.push({ tick: w.tick, name: a.slice(5), a: who, b: '' });
    else if (a.startsWith('reset:')) RESETS.push(a.slice(6), cause);
    else if (a.startsWith('anim:')) { if (!anims.play) throw missing("'anim:'"); anims.play(w, self, a.slice(5)); }
    /*pause*/else if (a === 'pause') w.paused ^= 1;
    else if (a === 'resume') w.paused = 0;/*/pause*/
  }
}

/** Filled in by src/clips.ts when a game names `clips` on an `anim`: show a clip, step them, the frame one shows. */
export const anims: { play?: (w: World, id: number, name: string) => void; step?: (w: World) => void; frame?: (w: World, id: number, a: Vals) => number } = {};

/** Carry out what this tick's actions asked for: despawns first, then what is put back. */
function settle(w: World): void {
  for (let n = 0; n < DOOMED.length; n++) w.despawn(DOOMED[n]);
  kin.orphans?.(w);
  trim(DOOMED, 0);
  if (RESETS.length && !rules.restore) throw missing("'timer', 'when' or 'reset:'");
  for (let n = 0; n < RESETS.length; n += 2) rules.restore!(w, RESETS[n], RESETS[n + 1]);
  trim(RESETS, 0);
}

/** Move a mover along one axis by up to `want`, as far as nothing solid or rigid is in the way. */
function nudge(id: number, a: number, want: number): number {
  const w = now.w;
  const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!;
  const cur = [p.x, p.y, p.z], size = [b.w, b.h, b.d];
  const from = cur[a];
  let to = reach(id, cur, size, a, (from + want) | 0, want, true);
  to = want > 0 ? Math.max(from, to) : Math.min(from, to);
  if (to !== from) {
    const hit = physicsSweep(w, cur, size, a, to - from, 0, id, headroom);
    if (hit) to = from + hit.go;
  }
  p[P[a]] = to;
  return to - from;
}

/** Filled in by rules.ts when a game that uses `timer`, `when` or `reset:` loads it. */
export const rules: {
  begin?: (w: World) => string;
  timers?: (w: World) => void;
  answer?: (w: World, from: number, end: number) => void;
  restore?: (w: World, ref: string, cause: string) => void;
} = {};
/** A game uses a part its build left out: the build looks for these names in scenes and scripts. */
const missing = (what: string): Error => new Error(`${what} is used but its part was not loaded: name it in a scene or a script of the game`);

/** Filled in by car.ts when a game that uses `car` or `race` loads it: before gravity, and after the move. */
export const driving: { pre?: (w: World) => void; post?: (w: World) => void } = {};

/*ui*//** Filled in by ui.ts, in a game with a button, a grid, a focus, a slider or a field: what input sets and the focus. */
export const ui: { step?: (w: World, fresh: string[]) => void; shown?: (w: World, id: number) => string | undefined; tick?: (w: World, from: number) => void/*net*/; takes?: (w: World, id: number) => boolean; gone?: (w: World, id: number) => boolean/*/net*/ } = {};/*/ui*/
/** Filled in by kin.ts when a game that uses `parent` loads it; `pose` by pose.ts, for `clip fade=`. */
export const kin: { carry?: (w: World) => void; orphans?: (w: World) => void; pose?: (w: World) => void } = {};

/** Filled in by nav.ts when a game that uses `nav` loads it. */
export const nav: { run?: (w: World, ids: number[]) => void } = {};

// The triggers as an index. Of what they look for: the target each names (`of`, in the order of the index) and
// each of those once (`refs`), which follow from `of` alone.
let trigIndex: SolidIndex | undefined;
const SOUGHT = { of: [] as string[], refs: [] as string[], once: new Set<string>() };
// The pairs found touching in a tick: for each trigger (by its place in the index) the first, then each one's next and its target.
let FIRST = new Int32Array(16);
const SEEK: Col[] = [NONE, NONE, NONE, NONE, NONE, NONE];
const NEXT: number[] = [], OTHER: number[] = [];

/**
 * A pair w.overlaps holds, if its trigger would still look at it (both are there with pos and
 * box, and the one is what the other waits for): taken out once the two no longer touch.
 * A trigger with `exit` lets go of one it would no longer look at too: that one has left as well.
 */
function parted(key: string): void {
  const w = now.w;
  let s = sides.get(key);
  if (!s) {
    // One this run did not make itself (it came with a saved state). No name has a colon in it.
    const i = key.indexOf(':');
    if (i < 0) return;
    pairKey(key.slice(0, i), key.slice(i + 1));
    s = sides.get(key)!;
  }
  const t = w.ids.get(s[0]), o = w.ids.get(s[1]);
  if (t === undefined || o === undefined || t === o) return;
  const tr: Vals | undefined = w.get(t, 'trigger'), tp: Vals | undefined = w.get(t, 'pos'), tb: Vals | undefined = w.get(t, 'box');
  const op: Vals | undefined = w.get(o, 'pos'), ob: Vals | undefined = w.get(o, 'box');
  /*exit*/const says: string | undefined = tr?.exit;/*/exit*/
  if (!tr || !tp || !tb || !op || !ob) return/*exit*/ says ? leave(w, key, t, o) : undefined/*/exit*/;
  const ref: string = tr.target;
  if (ref[0] === '#') {
    const name = w.get(o, 'tag')?.name as string | undefined;
    if (name === undefined || name.length !== ref.length - 1 || !ref.endsWith(name)) return/*exit*/ says ? leave(w, key, t, o) : undefined/*/exit*/;
  } else if (ref !== s[1]) return/*exit*/ says ? leave(w, key, t, o) : undefined/*/exit*/;
  const near = overlap(tp, tb, op, ob);
  if (shaped ? round.meets!(w, t, o, near) : near) return;
  /*exit*/if (says) return leave(w, key, t, o);/*/exit*/
  w.overlaps.delete(key);
}
/*exit*/
// The pairs that parted this tick at a trigger with `exit`: trigger, then what left it.
const LEFT: number[] = [];
function leave(w: World, key: string, t: number, o: number): void { w.overlaps.delete(key); LEFT.push(t, o); }
/** Says who left which trigger: by the trigger's id, then by theirs, whatever the order the pairs were kept in. */
function farewell(w: World): void {
  const pairs: [number, number][] = [];
  for (let i = 0; i < LEFT.length; i += 2) pairs.push([LEFT[i], LEFT[i + 1]]);
  trim(LEFT, 0);
  for (const [t, o] of pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1])) w.emit(w.get(t, 'trigger')!.exit as string, w.names[t]!, w.names[o]!);
}
/*/exit*/

/** The triggers of `index` waiting for `ref` that `o` (at `p`, of size `b`) is at: each a pair, after the first `pairs`. Returns how many there are now. */
function seek(w: World, index: SolidIndex, ref: string, o: number, pr: number, br: number, pairs: number): number {
  const r = BOX_NOW, ids = index.ids, c = SEEK;
  r[0] = c[0][pr]; r[1] = c[1][pr]; r[2] = c[2][pr]; r[3] = c[3][br]; r[4] = c[4][br]; r[5] = c[5][br]; r[6] = o;
  /*crowd*/if (apart(w, o, r)) return pairs;/*/crowd*/
  round.grow?.(w, o, r, true);
  for (let a = 0; a < 3; a++) { LO[a] = r[a]; HI[a] = r[a] + r[a + 3]; }
  for (let j = 0, near = gather(index, o, LO, HI); j < near; j++) {
    const i = FOUND[j];
    /*play*/probe.n.pairs++;/*/play*/
    // Their boxes overlap. By their outlines where the scene has any: one that stands turned reaches out of its own box.
    if (SOUGHT.of[i] !== ref || (shaped && !round.meets!(w, ids[i], o))) continue;
    OTHER[pairs] = o; NEXT[pairs] = FIRST[i]; FIRST[i] = pairs++;
  }
  return pairs;
}

/*crowd*/
// The box that holds every box of the trigger index (`meet` fills it): its middle and its size along each axis, doubled.
const UM = [0, 0, 0], US = [0, 0, 0];
/**
 * Whether the box `r` of `o`, as written, lies so far from every trigger that the box the index would hold it in cannot
 * reach one: then `gather` would find none, and the turn of it need not be worked out. Whatever a `rot` or `quat` turns
 * stays within its middle and half the sum of its sides, and the box that holds it so a unit or two more (expect.ts
 * `far`); a `poly` by its corners may reach further and is never passed over. What is not a number answers false.
 */
function apart(w: World, o: number, r: Block): boolean {
  const e = 8 + Math.abs(r[3]) + Math.abs(r[4]) + Math.abs(r[5]);
  return (Math.abs(2 * r[0] + r[3] - UM[0]) > e + US[0] || Math.abs(2 * r[1] + r[4] - UM[1]) > e + US[1] || Math.abs(2 * r[2] + r[5] - UM[2]) > e + US[2]) && !w.comps.get('poly')?.has(o);
}
/*/crowd*/

/**
 * Triggers and what they wait for. Not every trigger against every target: each thing waited
 * for asks the index of the triggers which of them are at it, and only those pairs are looked
 * at. What follows from a pair that has begun to touch then happens trigger by trigger, lowest
 * id first, and for each trigger target by target the same way.
 */
function meet(w: World): void {
  const index = (trigIndex = current(w, TRIGGER, trigIndex, true)), ids = index.ids, n = ids.length, S = SOUGHT;
  // The trigger's own fields, by the rows of the index's question (the same entities in the same order).
  const tt = TRIGGER.t[3], tr = TRIGGER.r[3], TG = rd(tt, T_TARGET), EV = rd(tt, T_EVENT), AC = rd(tt, T_ACTION);
  // The same targets as last time, in whatever world (a search's copies of one have the same): `refs` stands.
  let known = S.of.length === n;
  for (let i = 0; known && i < n; i++) known = S.of[i] === TG[tr[i]];
  if (!known) {
    S.once.clear();
    trim(S.refs, 0);
    for (let i = 0; i < n; i++) {
      const ref: string = (S.of[i] = TG[tr[i]]);
      if (!S.once.has(ref)) { S.once.add(ref); S.refs.push(ref); }
    }
    trim(S.of, n);
  }
  /*play*/probe.n.triggers += n;/*/play*/
  // Where each thing waited for is: pos x y z and box w h d, read by `seek` at its rows.
  const pt = w.comps.get('pos'), bt = w.comps.get('box');
  SEEK[0] = rd(pt, X); SEEK[1] = rd(pt, Y); SEEK[2] = rd(pt, Z); SEEK[3] = rd(bt, W_); SEEK[4] = rd(bt, H_); SEEK[5] = rd(bt, D_);
  if (w.overlaps.size) w.overlaps.forEach(parted);
  /*exit*/if (LEFT.length) farewell(w);/*/exit*/
  /*crowd*/for (let a = 0; a < 3; a++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const b = index.box[i], x = b[a], y = x + b[a + 3]; lo = Math.min(lo, x, y); hi = Math.max(hi, x, y); }
    UM[a] = lo + hi; US[a] = hi - lo;
  }/*/crowd*/
  if (FIRST.length < n) FIRST = new Int32Array(2 * n);
  for (let i = 0; i < n; i++) FIRST[i] = -1;
  let pairs = 0;
  for (let k = 0; k < S.refs.length; k++) {
    const ref = S.refs[k];
    // From the last to the first: a trigger's list then begins with the lowest id of those it met.
    // What a #tag stands for, with pos and box, and those two: from a question kept from tick to tick.
    if (ref[0] === '#') for (let m = 0, of = find(w, TAGGED), c = TAGGED.r, NAME = rd(TAGGED.t[0], TAG_NAME), last = of.length - 1; m <= last; m++) {
      const name = NAME[c[0][last - m]] as string;
      if (name.length === ref.length - 1 && ref.endsWith(name)) pairs = seek(w, index, ref, of[last - m], c[1][last - m], c[2][last - m], pairs);
    } else {
      const o = w.ids.get(ref), pr = o === undefined || !pt ? -1 : pt.at(o), br = o === undefined || !bt ? -1 : bt.at(o);
      if (pr >= 0 && br >= 0) pairs = seek(w, index, ref, o!, pr, br, pairs);
    }
  }
  if (pairs) for (let i = 0; i < n; i++) for (let p = FIRST[i]; p >= 0; p = NEXT[p]) {
    const t = ids[i], o = OTHER[p], r = tr[i], key = pairKey(w.names[t]!, w.names[o]!);
    if (w.overlaps.has(key)) continue;
    w.overlaps.add(key);
    w.met.push({ a: w.names[t]!, at: tagOf(w, t), b: w.names[o]!, bt: tagOf(w, o) });
    w.events.push({ tick: w.tick, name: EV[r], a: w.names[t]!, b: w.names[o]! });
    act(w, AC[r], t, o, w.names[o]!, EV[r]);
  }
}

/*crowd*/
/** Whether n, by and hit are whole and n stays a safe integer over `times` steps of by. */
const whole = (n: number, by: number, hit: number, times: number): boolean =>
  Number.isInteger(n) && Number.isInteger(by) && Number.isInteger(hit) && Math.abs(n) + times * Math.abs(by) <= Number.MAX_SAFE_INTEGER;
/*/crowd*/

/** How many of the events being answered have each name (`countHeard`). */
export const HEARD = new Map<string, number>();
/**
 * Counts the names of the events numbered from..end into HEARD when there are more than a few: then each
 * tally and `when` looks its name up once, instead of each reading them all (4,000 timers and 4,000
 * whens took 6.4 ms a tick, bench/scaling.ts). False: there are few, and each reads them.
 */
export function countHeard(w: World, from: number, end: number): boolean {
  /*crowd*/if (end - from > 4) {
    /*play*/if (probe.scan) return false;/*/play*/
    HEARD.clear();
    for (let i = from; i < end; i++) { const name = w.events[i].name; HEARD.set(name, (HEARD.get(name) ?? 0) + 1); }
    return true;
  }/*/crowd*/
  return false;
}

// What the part `crowd` adds (marked so, build.ts) only makes a tick of many things faster: a game
// without it looks at every moving solid and every event, as before, and ends the same.
let nearDrifts = false, driftDy = 0;
/*crowd*/
/** DRIFTS by id: SLOT[id] is where the entity is in it, if DRIFTS[SLOT[id]] is its pos. */
let SLOT = new Int32Array(64);
/** How many of DRIFTS there must be before a mover asks the index which are near. Both ways end alike. */
const NEAR_FROM = 16;
const NEAR: number[] = [];
let nearAt = 0, nearN = 0;
/** Where the solid `s` is in DRIFTS, or -1. */
function slotOf(s: number): number {
  const m = s < SLOT.length ? SLOT[s] : -1;
  return m >= 0 && m < DRIFTS.length && DRIFTS[m] === now.w.get(s, 'pos') ? m : -1;
}
/**
 * The place in DRIFTS of the next solid after the one at `after` (-1: from the start) whose box overlaps
 * the mover's, or -1. Those it found are kept while the mover stays where it was; once it is elsewhere,
 * the index is asked again. (`reach`, in between, asks the index too: what it found is copied out.)
 */
function nextDrift(index: SolidIndex, cur: number[], size: number[], after: number): number {
  if (after < 0 || cur[0] !== NEAR_AT[0] || cur[1] !== NEAR_AT[1] || cur[2] !== NEAR_AT[2]) {
    for (let a = 0; a < 3; a++) { LO[a] = NEAR_AT[a] = cur[a]; HI[a] = cur[a] + size[a]; }
    nearN = 0;
    for (let i = 0, found = gather(index, -1, LO, HI); i < found; i++) {
      const m = slotOf(index.ids[FOUND[i]]);
      if (m > after) NEAR[nearN++] = m;
    }
    nearAt = 0;
  }
  while (nearAt < nearN) { const m = NEAR[nearAt++]; if (m > after) return m; }
  return -1;
}
const NEAR_AT = [0, 0, 0];
/*/crowd*/

/*crowd*/
/**
 * What the mover in place n of MOVERS rode last: by name, the entity, its vel and whether it is solid, kept while
 * RIDE_GEN[n] is `rideGen`. That is so for one world while its count of changes and of names stay the same (a name
 * stands for the same entity, and the components are the same objects); then the same places are the same movers.
 */
let RIDE_GEN = new Int32Array(64), rideGen = 0, rideWorld: World | undefined, rideVersion = -1, rideNames = -1;
const RIDE_NAME: string[] = [], RIDE_ID: (number | undefined)[] = [], RIDE_VEL: (Vals | undefined)[] = [], RIDE_LIFTS: number[] = [];
function rideFor(w: World, n: number): void {
  if (RIDE_GEN.length < n) { RIDE_GEN = new Int32Array(2 * n); rideWorld = undefined; }
  // (`probe.scan`: nothing is kept from tick to tick, as before.)
  if (rideWorld === w && rideVersion === w.version && rideNames === w.names.length /*play*/&& !probe.scan/*/play*/) return;
  rideWorld = w; rideVersion = w.version; rideNames = w.names.length;
  // Start over long before the count stops fitting.
  if (++rideGen > 1e9) { RIDE_GEN.fill(0); rideGen = 1; }
}
/*/crowd*/

/**
 * Put the mover `id` at `cur` ahead of each moving solid that came into it this tick (see `moveAll`). A function
 * of its own: as a loop inside `moveAll`, V8 ran that from code made for this loop alone and left it several
 * times a tick (bench/scaling.ts sweep).
 */
function pushedAside(w: World, index: SolidIndex, id: number, cur: number[], size: number[]): void {
  for (let m = /*crowd*/nearDrifts ? nextDrift(index, cur, size, -1) : /*/crowd*/0; m >= 0 && m < DRIFTS.length; m = /*crowd*/nearDrifts ? nextDrift(index, cur, size, m) : /*/crowd*/m + 4) {
    const sp = DRIFTS[m], sb = DRIFTS[m + 1], sv = DRIFTS[m + 2];
    /*pass*/if (lets(w, id, DRIFTER[m >> 2])) continue;/*/pass*/
    axes: for (let a = 0; a < 3; a++) {
      // How far the solid has come into it along this axis (the way the solid went), if it came in this tick.
      const by = part(sv[P[a]]), from = sp[P[a]], push = from - cur[a] + (by > 0 ? sb[S[a]] : -size[a]);
      if (push * by <= 0 || (push - by) * by > 0) continue;
      // A one-way solid pushes only up along gravity, and only what was on or over its top before it moved.
      /*oneway*/if (OWD.has(sp) && (a !== 1 || by * ow >= 0 || (ow > 0 ? cur[1] + size[1] > from - by : cur[1] < from - by + sb.h))) continue;/*/oneway*/
      for (let c = 0; c < 3; c++) if (cur[c] >= sp[P[c]] + sb[S[c]] || sp[P[c]] >= cur[c] + size[c]) continue axes;
      const want = cur[a] + push;
      if ((cur[a] = /*body*/taken(w, id, cur, size, a, /*/body*/reach(id, cur, size, a, want, by)/*body*/, by)/*/body*/) === want) continue;
      sp[P[a]] = from + cur[a] - want;
      sv[P[a]] = DRIFTS[m + 3]?.axis === P[a] ? -sv[P[a]] : 0;
      reindex(w);
    }
  }
}

/*crowd*/
/** This tick's gravity for a body that takes it in the move stage (`late`): as the pass in `step` gives it with gravity on y alone. */
function fall(VX: Col, VY: Col, VZ: Col, r: number): void {
  if (!int32(VX[r])) VX[r] = most(VX[r] + 0);
  VY[r] = most(VY[r] + lateGy);
  if (!int32(VZ[r])) VZ[r] = most(VZ[r] + 0);
}
/*/crowd*/

const MOVE_COLS: Col[] = [];
/**
 * The columns the move stage reads and writes, taken in a function of its own: the stage is near the size
 * past which V8 stops putting `part` into it, and each column taken there counted towards that size.
 */
function moveCols(mt: (Table | undefined)[]): Col[] {
  const C = MOVE_COLS, pt = mt[0], vt = mt[1], bxt = mt[2], bt = mt[4], ft = mt[5], pct = mt[6], bnt = mt[9];
  C[0] = colOf(pt, X); C[1] = colOf(pt, Y); C[2] = colOf(pt, Z); C[3] = colOf(vt, X); C[4] = colOf(vt, Y); C[5] = colOf(vt, Z);
  C[6] = rd(bxt, W_); C[7] = rd(bxt, H_); C[8] = rd(bxt, D_); C[9] = colOf(bt, GROUNDED); C[10] = colOf(bt, RIDE); C[11] = rd(bt, STEP);
  C[12] = rd(ft, F_K); C[13] = rd(pct, P_AXIS); C[14] = rd(bnt, KEEP);
  return C;
}

/*crowd*/
/** Whether a mover at p going d (its box's sides summed, and room for the box it is held in turned, in m) is whole and stays clear of the world's edge. */
const clear = (p: number, d: number, m: number): boolean => (p | 0) === p && (d | 0) === d && Math.abs(p) + Math.abs(d) + m < EDGE;

/**
 * The move of mover n where nothing can stop it (`moveAll`: no solid, no map, no backend, nothing that moves solid or spins,
 * and it is no body and no `poly`): as the general way moves it, by its share of its speed, then friction. True when done;
 * false, having changed nothing, when it is not whole or comes near the world's edge, where the box it is held in turned
 * would decide (`held`), and the general way takes it. A turned box stays within its middle and its sides (expect.ts `far`).
 */
function glide(C: Col[], rows: Int32Array[], n: number): boolean {
  const pr = rows[0][n], vr = rows[1][n], br = rows[2][n], VX = C[3], VY = C[4], VZ = C[5];
  const x = C[0][pr], y = C[1][pr], z = C[2][pr], dx = part(VX[vr]), dy = part(VY[vr]), dz = part(VZ[vr]);
  const m = 64 + Math.abs(C[6][br]) + Math.abs(C[7][br]) + Math.abs(C[8][br]);
  if (!(clear(x, dx, m) && clear(y, dy, m) && clear(z, dz, m))) return false;
  const fr = rows[5][n];
  if (fr >= 0) {
    const vx = VX[vr], vy = VY[vr], vz = VZ[vr], l = isqrt(vx * vx + vy * vy + vz * vz), k = Math.max(0, l - part(C[12][fr]));
    if (l) { VX[vr] = ((vx * k) / l) | 0; VY[vr] = ((vy * k) / l) | 0; VZ[vr] = ((vz * k) / l) | 0; }
  }
  C[0][pr] = x + dx; C[1][pr] = y + dy; C[2][pr] = z + dz;
  return true;
}
/*/crowd*/

/** The tripwire after the move stage (a function of its own, so the stage stays small enough for V8 to inline `part` into it). */
function widened(pt: Table | undefined, vt: Table | undefined, PX: Col, PY: Col, PZ: Col, VX: Col, VY: Col, VZ: Col): void {
  if (colOf(pt, X) !== PX || colOf(pt, Y) !== PY || colOf(pt, Z) !== PZ || colOf(vt, X) !== VX || colOf(vt, Y) !== VY || colOf(vt, Z) !== VZ) throw new Error('a position or speed column was widened during the move stage');
}

/**
 * Move every mover once (the `move` stage). A function of its own, not a loop inside `step`: V8 compiled
 * such a loop alone and threw that away as the tick went on past it, about four times a tick. That cost
 * no measurable time (bench/crowd.ts the same), but a profile could not say where the time went.
 */
function moveAll(w: World, index: SolidIndex, maps: number[], slid: number, k: number): void {
  /*blocked*/unstopped(w);/*/blocked*/
  const bounces = w.comps.get('bounce');
  // Slower than gravity makes it in two ticks, a mover that is stopped has come to rest: that speed along each axis.
  const rest0 = (2 * Math.abs(w.gx)) / w.hz, rest1 = (2 * Math.abs(w.gy)) / w.hz, rest2 = (2 * Math.abs(w.gz)) / w.hz;
  let rode = '', pv: Vals | undefined, lifts = false, spun: number | undefined;
  const ids = find(w, MOVERS);
  // The columns this stage reads and writes (src/store.ts), by the rows `find` gave for each mover.
  const mt = MOVERS.t, pt = mt[0], vt = mt[1], rows = MOVERS.r, C = moveCols(mt), V = VEL3;
  const PX = C[0], PY = C[1], PZ = C[2], VX = C[3], VY = C[4], VZ = C[5], BW = C[6], BH = C[7], BD = C[8], BG = C[9], BR = C[10], BS = C[11], FK = C[12], PA = C[13], KP = C[14];
  V[0] = VX; V[1] = VY; V[2] = VZ;
  /*crowd*/rideFor(w, ids.length);
  // Plain boxes among solids that stand still go through the kernel (src/kernel.ts); what it hands back goes on here.
  // (`probe.kernel` false: every mover the general way, for tests that hold the two alike; true: the kernel however few
  // there are. With fewer than 2048 movers its setup for the tick costs more than it saves.)
  const fast = !w.physics && !maps.length && !DRIFTS.length && !slid && (ids.length >= 2048/*play*/ || probe.kernel === true/*/play*/) /*play*/&& !probe.scan && probe.kernel !== false/*/play*/ && boxReady(w, index, k, C, mt, ids.length, MOVERS.al, late ? lateGy : NaN, shaped);/*/crowd*/
  /*crowd*/const open = !w.physics && !maps.length && !index.ids.length && !DRIFTS.length && !slid;/*/crowd*/
  for (let n = 0; n < ids.length; n++) {
    /*crowd*/if (fast && (n = boxMoves(w, n, ids, rows, C, index)) === ids.length) break;/*/crowd*/
    const id = ids[n];
    // A rigid body is moved by the physics backend, below.
    if (w.physics && rows[8][n] >= 0) continue;
    if (rows[3][n] >= 0) continue;
    /*crowd*/if (open && rows[4][n] < 0 && rows[7][n] < 0 && rows[2][n] >= 0 && glide(C, rows, n)) continue;/*/crowd*/
    const pr = rows[0][n], vr = rows[1][n], br = rows[2][n];
    /*crowd*/if (late && rows[4][n] >= 0) fall(VX, VY, VZ, vr);/*/crowd*/
    const cur = CUR, d = D;
    cur[0] = PX[pr]; cur[1] = PY[pr]; cur[2] = PZ[pr];
    d[0] = part(VX[vr]); d[1] = part(VY[vr]); d[2] = part(VZ[vr]);
    if (br < 0) {
      PX[pr] = edgeAt(cur[0] + d[0], VX, vr); PY[pr] = edgeAt(cur[1] + d[1], VY, vr); PZ[pr] = edgeAt(cur[2] + d[2], VZ, vr);
      continue;
    }
    // Swept test per axis: a solid anywhere along the path stops the mover, however fast it is.
    const size = SIZE;
    size[0] = BW[br]; size[1] = BH[br]; size[2] = BD[br];
    // One that stands turned (`poly turned`, a turned capsule or polygon) goes as the box that holds it so: that is what is swept,
    // and what it meets is then asked by its outline. `held`: how far that box's corner is from its own.
    const held = shaped ? boxOf(w, id, HELD, true) : undefined;
    if (held) for (let a = 0; a < 3; a++) { held[a] -= cur[a]; cur[a] += held[a]; size[a] = held[a + 3]; }
    // The body's row, or -1; what it rides is read and written in its column (BR), whether it stood on ground in BG.
    const bo = rows[4][n], body = bo >= 0;
    // Standing on something that moves: go along with it. Sideways that is added to its own
    // move; up or down it is taken there first (what the backend moves is not: that has yet to go),
    // so it stands on the thing every tick of the way and can walk and jump there.
    // One that begins right on top of a solid that sinks has not landed on it yet, so nothing
    // says it rides: it is taken to ride it from this tick, not left in the air to fall after it.
    // By index: an iterator for each body in the air every tick is garbage wherever V8 does not take it away.
    if (body && !BR[bo] && !BG[bo] && w.gy > 0) {
      /*crowd*/if (nearDrifts) {
        // Only one whose top was at its feet before this tick's move can be under it: one no further
        // below them than any went this tick. Of those that are, the last in id order, as below.
        const lo = LO, hi = HI, foot = cur[1] + size[1];
        lo[0] = cur[0]; hi[0] = cur[0] + size[0]; lo[2] = cur[2]; hi[2] = cur[2] + size[2];
        lo[1] = foot - 1; hi[1] = foot + driftDy + 1;
        let on = -1;
        for (let i = 0, found = gather(index, -1, lo, hi); i < found; i++) {
          const s = index.ids[FOUND[i]], m = slotOf(s);
          if (m < 0/*pass*/ || lets(w, id, s)/*/pass*/) continue;
          const q = DRIFTS[m], e = DRIFTS[m + 1], y = DRIFTS[m + 2].y as number;
          if (y > 0 && foot === q.y - part(y) && cur[0] < q.x + e.w && q.x < cur[0] + size[0] && cur[2] < q.z + e.d && q.z < cur[2] + size[2]) on = s;
        }
        if (on >= 0) BR[bo] = w.names[on]!;
      } else/*/crowd*/ for (let k = 0, drift = DRIFT.out; k < drift.length; k++) {
        const s = drift[k], q: Vals = w.get(s, 'pos')!, e: Vals | undefined = w.get(s, 'box'), y = w.get(s, 'vel')!.y as number;
        if (e && /*pass*/!lets(w, id, s) && /*/pass*/y > 0 && cur[1] + size[1] === q.y - part(y) && cur[0] < q.x + e.w && q.x < cur[0] + size[0] && cur[2] < q.z + e.d && q.z < cur[2] + size[2]) BR[bo] = w.names[s]!;
      }
    }
    if (body && BR[bo]) {
      // Many stand on the same thing: it is looked up once. (With many things that move, each mover stands
      // on the same as it did the tick before, most often: what that was is kept for it, in RIDE.)
      if (BR[bo] !== rode) {
        rode = BR[bo];
        /*crowd*/if (RIDE_GEN[n] === rideGen && RIDE_NAME[n] === rode) { spun = RIDE_ID[n]; pv = RIDE_VEL[n]; lifts = RIDE_LIFTS[n] === 1; }
        else/*/crowd*/ {
          const pid = spun = w.ids.get(rode);
          pv = pid === undefined ? undefined : w.get(pid, 'vel');
          lifts = !!pv && w.has(pid!, 'solid');
          /*crowd*/RIDE_GEN[n] = rideGen; RIDE_NAME[n] = rode; RIDE_ID[n] = pid; RIDE_VEL[n] = pv; RIDE_LIFTS[n] = lifts ? 1 : 0;/*/crowd*/
        }
      }
      // On a solid that spins it goes round with it.
      if (shaped && spun !== undefined) round.carry!(spun, id, cur, size, d);
      if (pv) {
        d[0] += part(pv.x);
        d[2] += part(pv.z);
        const py = lifts ? part(pv.y) : 0;
        if (py) cur[1] = /*body*/taken(w, id, cur, size, 1, /*/body*/reach(id, cur, size, 1, (cur[1] + py) | 0, py)/*body*/, py)/*/body*/;
      }
    }
    // What a moving solid came into this tick goes ahead of it. Where there is no room for that
    // (it is caught against something solid), the solid is stopped by it instead: it goes back to
    // where the two touch, and as a mover that is stopped it loses its speed that way, or turns
    // round if it paces along it. The index is then told where it now is (`reindex`).
    // (`pushed` in round.ts does the same for a solid that is not a plain box.)
    // With many, only those the index finds over it are looked at, in the same order; once one has
    // put it elsewhere, the index is asked again from there, for those after that one.
    if (DRIFTS.length) pushedAside(w, index, id, cur, size);
    if (slid) round.pushed!(id, cur, size, SLID, slid, body ? BR[bo] : undefined, k);
    let grounded = 0, ride = -1;
    for (let a = 0; a < 3; a++) {
      if (d[a] === 0) continue;
      let under = -1;
      // Not past the world's edge (`edge`, which takes the speed below, once it is known where the body stops).
      const from = cur[a], go = from + d[a], free = go >= EDGE ? EDGE : go <= -EDGE ? -EDGE : go | 0;
      let to = free;
      swept(cur, size, a, to, LO, HI);
      const hits = blockers(w, id, index, maps, LO, HI, MOVE_HITS);
      // Crates in the way. With gravity on y, y is up/down and crates are not pushed along it;
      // without gravity (top-down) y is a ground axis like x. Only the nearest crate is shoved.
      let crates: Block[] | undefined;
      for (let i = 0; i < hits.length; i++) {
        const r = hits[i];
        if (!(a === 1 && w.gy !== 0) && r[6] >= 0 && w.has(r[6], 'push')) (crates ??= []).push(r);
        else to = halt(id, to, d[a], cur, size, a, r);
      }
      // Put back out of what came into it (a lift under its feet): only as far as there is room
      // behind it. Under a roof it stays (a lift that came into it this tick was stopped for it
      // above, where solids push; one it was already inside goes on through it).
      if ((to - from) * d[a] < 0) to = reach(id, cur, size, a, to, -d[a]);
      if (crates) {
        let near = crates[0];
        for (let n = 0, r = crates[0]; n < crates.length; r = crates[++n]) if (d[a] > 0 ? r[a] < near[a] : r[a] > near[a]) near = r;
        // `to` is where the mover would end up without crates; anything past where it touches the nearest is the shove.
        const contact = halt(id, to, d[a], cur, size, a, near);
        /*blocked*/if (stops && contact !== to) stoppedBy(w, id, cur, size, a, d[a], free, contact, crates, -1);/*/blocked*/
        if (contact !== to) to = contact + shove(w, near, a, to - contact);
        for (let n = 0, r = crates[0]; n < crates.length; r = crates[++n]) if (r !== near) to = halt(id, to, d[a], cur, size, a, r);
      }
      // Rigid bodies stand in the way too. They are turned boxes and balls that only the
      // backend knows exactly, so it is asked how far this box can go before touching one.
      if (w.physics && to !== from) {
        const hit = physicsSweep(w, cur, size, a, to - from, d[a], id, headroom/*body*/, body && BR[bo] && spun !== undefined ? spun : -1/*/body*/);
        if (hit) { to = from + hit.go; under = hit.id; }
      }
      // A body that stood on the ground and has `step` walks up a ledge no higher than that.
      if (to !== free && a !== 1 && !crates && under < 0 && body && BS[bo] && BG[bo] && w.gy > 0 && climb(w, id, cur, size, a, d[a], to, BS[bo])) to = cur[a];
      if (to !== free) {
        // What stops it takes its speed that way; all of it, unless it bounces. Something round
        // that does keeps the speed it has along what it met, so with nothing kept it rolls off.
        // Off a surface that gives back more than it keeps itself, that: the bouncier of the two decides, as between rigid bodies.
        /*surface*/const gives = skins && !crates && under < 0 ? given(w, id, free, d[a], cur, size, a, hits, to) : 0;/*/surface*/
        const kr = rows[9][n], keep = /*surface*/Math.max(gives, /*/surface*/kr >= 0 ? KP[kr] : 0/*surface*/)/*/surface*/, was = V[a][vr], pc = rows[6][n];
        const rest = a ? (a === 1 ? rest1 : rest2) : rest0;
        // What paces to and fro turns round where something solid lets it get no further at all.
        if (to === from && !crates && under < 0 && pc >= 0 && PA[pc] === P[a]) V[a][vr] = -was;
        // (A round thing is turned by round.ts, which reads the speed and the bounce as components.)
        else if (!(shaped && !crates && under < 0 && round.turn!(id, vt!.get(id)!, a, /*surface*/gives && gives === keep ? { keep } : /*/surface*/kr >= 0 ? bounces!.get(id) : undefined, rest, cur, size, to))) V[a][vr] = keep && Math.abs(was) > rest ? -mul(was, keep) : 0;
        if (a === 1 && d[a] > 0) {
          grounded = 1;
          // What it landed on: the entity whose top it now rests on, or whose outline stopped it there (lowest id if several).
          ride = onto(id, cur, size, free, to, hits);
          if (under >= 0 && (ride < 0 || under < ride)) ride = under;
        }
        /*blocked*/if (stops) stoppedBy(w, id, cur, size, a, d[a], free, to, hits, under);/*/blocked*/
        if (shaped) to = round.slide!(id, cur, size, a, to, free);
      }
      cur[a] = to;
    }
    // Walking off a ledge or down a slope no higher than its `step`, a body stays on the ground.
    if (body && BS[bo] && BG[bo] && !grounded && w.gy > 0 && d[1] >= 0) {
      const far = (cur[1] + BS[bo]) | 0, down = reach(id, cur, size, 1, far, 1);
      if (down < far) { ride = onto(id, cur, size, far, down, SHOVE_HITS.list);/*blocked*/ if (stops) stoppedBy(w, id, cur, size, 1, 1, far, down, SHOVE_HITS.list, -1);/*/blocked*/ cur[1] = down; grounded = 1; VY[vr] = 0; }
    }
    // Friction takes so much of its speed a second: from a body under gravity only on the ground.
    const fr = rows[5][n];
    if (fr >= 0 && (grounded || !body || !(w.gx | w.gy | w.gz))) {
      const x = VX[vr], y = VY[vr], z = VZ[vr], l = isqrt(x * x + y * y + z * z), m = Math.max(0, l - part(FK[fr]));
      if (l) for (let a = 0; a < 3; a++) V[a][vr] = ((V[a][vr] * m) / l) | 0;
    }
    for (let a = 0; a < 3; a++) cur[a] = edgeAt(cur[a], V[a], vr);
    PX[pr] = cur[0]; PY[pr] = cur[1]; PZ[pr] = cur[2];
    if (held) { PX[pr] -= held[0]; PY[pr] -= held[1]; PZ[pr] -= held[2]; }
    if (body) {
      BG[bo] = grounded;
      BR[bo] = ride >= 0 ? w.names[ride]! : '';
      // One the kernel handed back that came to rest may slide from the next tick on (src/kernel.ts `rested`).
      /*crowd*/if (fast && grounded && ride >= 0 && !held) rested(w, n, id, index, ride);/*/crowd*/
    }
  }
  // The columns read above were taken once for the stage. Nothing in it writes a value a column cannot hold
  // (src/store.ts widens a column for one), so none was replaced; were one, writes would have gone to the old.
  widened(pt, vt, PX, PY, PZ, VX, VY, VZ);
  /*crowd*/if (fast) boxEnd(w, index, mt);/*/crowd*/

}

/** Advance one fixed tick. System order is fixed: input, ctrl, pace, scripts (pre), gravity, move, physics, turn, triggers, scripts (post). */
export function step(w: World, script?: InputScript): void {
  // The scene as its run began, kept only when a rule can ask to go back to it.
  if (w.origin === undefined) w.origin = w.tick === 0 && rules.begin ? rules.begin(w) : '';
  // What was tapped or newly pressed this tick: buttons answer to these further down.
  let fresh: string[] | undefined;
  // Which players tapped what (`2:play`), each once: two who press one button in one tick are two presses.
  /*net*/let who: string[] | undefined;/*/net*/
  const pressed = script?.get(w.tick);
  if (pressed) for (const [action, down] of pressed) {
    if (action[0] === '@') { const [x, y] = action.slice(1).split(','); w.pointer = { x: +x | 0, y: +y | 0 }; continue; }
    // A pad's analog values go to the pad of that player (src/pad.ts): state, saved and hashed with it.
    /*pad*/
    if (action[0] === '~') {
      const [p, ...v] = action.slice(1).split(',').map(Number);
      for (const id of w.query('pad')) { const c = w.get(id, 'pad')!; if (c.player === p) [c.sx, c.sy, c.lt, c.rt] = v; }
      continue;
    }
    /*/pad*/
    /*arm*/if (action[0] === '^') { const [x, z] = action.slice(1).split(','); for (const id of w.query('eye')) Object.assign(w.get(id, 'eye')!, { wx: +x, wz: +z }); continue; }/*/arm*/
    // What player N tapped (`tap:N:play`) counts unless the control is for another; from there on it is a tap like any.
    /*net*/
    const by = /^tap:(\d+):(([\w-]+).*)$/s.exec(action);
    if (by) {
      const id = w.ids.get(by[3]), o = id === undefined ? 0 : whose(w, id);
      // Only what is there and could be pressed there: a peer may send any name.
      if (id !== undefined && (!o || o === +by[1]) && (w.has(id, 'button')/*ui*/ || ui.takes?.(w, id)/*/ui*/)/*ui*/ && !ui.gone?.(w, id)/*/ui*//*pause*/ && (w.paused || !w.has(id, 'menu'))/*/pause*/) {
        // A text from another is characters: where labels are BBCode, its brackets begin none.
        (fresh ??= []).push(`tap:${w.comps.get('rich')?.size ? by[2].replace(/\[/g, '(') : by[2]}`);
        if (!(who ??= []).includes(`${by[1]}:${by[2]}`)) who.push(`${by[1]}:${by[2]}`);
      }
      continue;
    }
    /*/net*/
    if (down) (fresh ??= []).push(action);
    if (action[3] === ':') continue;
    if (down) w.pressed.add(action);
    else w.pressed.delete(action);
  }
  const heard = w.events.length;
  const k = w.tick % w.hz;
  /*play*/probe.at?.('input');/*/play*/
  /*oneway*/ow = w.comps.get('oneway')?.size ? (w.gy < 0 ? -1 : 1) : 0;/*/oneway*/
  /*pass*/passes = !!w.comps.get('pass')?.size;/*/pass*/
  /*surface*/skins = !!w.comps.get('surface')?.size;/*/surface*/
  // While the game is paused (the part `pause`) the tick goes on, but only its buttons, `when`s and tallies answer.
  /*pause*/if (!w.paused) {/*/pause*/

  // Each loop reads columns (src/store.ts) by the rows `find` gave: no object per entity.
  for (let n = 0, ids = find(w, CTRL); n < ids.length; n++) {
    const ct = CTRL.t[0], vt = CTRL.t[1], bt = CTRL.t[2], cr = CTRL.r[0][n], vr = CTRL.r[1][n], br = CTRL.r[2][n];
    const VX = colOf(vt, X), VY = colOf(vt, Y), VZ = colOf(vt, Z), plane = rd(ct, C_PLANE)[cr];
    const speed = rd(ct, C_SPEED)[cr], jump = rd(ct, C_JUMP)[cr], p = rd(ct, C_PLAYER)[cr];
    const grounded = br >= 0 ? rd(bt, GROUNDED)[br] : undefined;
    /*surface*/const ox = VX[vr], oz = VZ[vr], up = VY[vr];/*/surface*/
    const x = held(w, 'right', p) - held(w, 'left', p), o = held(w, 'down', p) - held(w, 'up', p);
    // Along both axes of the ground at once it still goes at `speed`, not at the diagonal of two speeds.
    const walk = x && o && (plane === 'xz' || !(jump > 0 || (w.gy && br >= 0))) ? mul(speed, 46341) : speed;
    VX[vr] = x * walk;
    if (plane === 'xz') {
      // Ground plane is x/z: up/down walk along z, and `a` jumps.
      VZ[vr] = o * walk;
      if (jump > 0 && held(w, 'a', p) && grounded) VY[vr] = -jump;
    } else if (jump > 0) {
      if (held(w, 'up', p) && grounded/*oneway*/ && !(ow > 0 && held(w, 'down', p) && drop(w, ids[n]))/*/oneway*/) VY[vr] = -jump;
    } else if (!w.gy || br < 0) VY[vr] = o * walk;
    // A body under gravity with no jump walks: its fall is gravity's, not the keys'.
    // Player 1's keys held over a 3D view turned off a quarter walk the way `walk` says (the part `arm`).
    /*arm*/const e = w.get(find(w, EYES)[0], 'eye');
    if (p === 1 && plane === 'xz' && (e?.wx || e?.wz)) { VX[vr] = mul(e!.wx, speed); VZ[vr] = mul(e!.wz, speed); }/*/arm*/
    // The stick of this player's pad (src/pad.ts) walks as far as it is pushed: along an axis it is off its rest, the speed
    // is that share of `speed` (a key's or the stick's press past half way still jumps and is held as before).
    /*pad*/
    for (const id of w.query('pad')) {
      const g = w.get(id, 'pad')!, sx = g.sx as number, sy = g.sy as number;
      if (g.player !== p) continue;
      if (sx) VX[vr] = mul(sx, speed);
      if (sy && (plane === 'xz' || (!(jump > 0) && (!w.gy || br < 0)))) (plane === 'xz' ? VZ : VY)[vr] = mul(sy, speed);
    }
    /*/pad*/
    /*surface*/if (skins && grounded) {
      slip(w, ids[n], VX, VZ, vr, ox, oz);
      // A jump off what threw it up faster than it jumps does not slow it.
      if (up < VY[vr]) VY[vr] = up;
    }/*/surface*/
  }

  for (let n = 0, ids = find(w, PACE); n < ids.length; n++) {
    const ct = PACE.t[0], pt = PACE.t[1], vt = PACE.t[2], cr = PACE.r[0][n], pr = PACE.r[1][n], vr = PACE.r[2][n];
    const a = AX[rd(ct, P_AXIS)[cr]] ?? -1, speed = rd(ct, P_SPEED)[cr];
    // (An axis that is not x, y or z reads as no field, as it did on the object: nothing turns.)
    const pa = a < 0 ? undefined : rd(pt, a)[pr], vc = a < 0 ? NONE : colOf(vt, a);
    if (pa >= rd(ct, P_MAX)[cr]) vc[vr] = -speed;
    else if (pa <= rd(ct, P_MIN)[cr] || vc[vr] === 0) vc[vr] = speed;
  }

  const drives = !!(w.comps.get('car')?.size || w.comps.get('race')?.size);
  if (drives) {
    if (!driving.pre) throw missing("'car' or 'race'");
    driving.pre(w);
  }
  /*play*/probe.at?.('ctrl');/*/play*/
  const walkers = find(w, NAV);
  if (walkers.length) {
    if (!nav.run) throw missing("'nav'");
    nav.run(w, walkers);
  }
  /*play*/probe.at?.('nav');/*/play*/

  for (let n = 0; n < w.pre.length; n++) w.pre[n](w);
  // (A script may have given something its first: a shot goes through who fired it from its first tick.)
  /*pass*/if (w.pre.length) passes = !!w.comps.get('pass')?.size;/*/pass*/
  /*play*/probe.at?.('pre');/*/play*/

  // Which way an animated sprite looks is state: it has to survive a save, and standing
  // still must not forget it. It follows what the entity is trying to do this tick.
  for (let n = 0, ids = find(w, ANIM); n < ids.length; n++) {
    const x = rd(ANIM.t[0], X)[ANIM.r[0][n]];
    if (x) colOf(ANIM.t[1], FACE_)[ANIM.r[1][n]] = x > 0 ? 1 : -1;
  }

  setPart(k, w.hz);
  const gx = part(w.gx), gy = part(w.gy), gz = part(w.gz);
  // Gravity on y alone, no backend, every body a mover that is not solid: each body takes it in the move stage, just
  // before it moves (`late`), not in a pass of its own. Nothing reads a body's speed down in between: what rides one
  // adds only its speed along x and z, the solids that move first have none of it, scripts ran before.
  /*crowd*/const nb = find(w, BODY).length;
  late = nb > 0 && !w.physics && !w.gx && !w.gz && nb === find(w, BODY_POS).length && !find(w, BODY_SOLID).length;
  lateGy = gy;
  if (!late)/*/crowd*/ for (let n = 0, ids = find(w, BODY), vt = BODY.t[0], VX = colOf(vt, X), VY = colOf(vt, Y), VZ = colOf(vt, Z); n < ids.length; n++) {
    // The backend gives a rigid body its gravity; adding it here too would read as a script changing its speed.
    if (w.physics && BODY.r[1][n] >= 0) continue;
    // A speed is an int32 too: under a strong gravity it goes no faster than that holds, rather than
    // wrapping round to as fast the other way (gravity 32000 did so about a second into a fall).
    const r = BODY.r[0][n];
    // (Along an axis without gravity only what is not `int32` changes: −2³¹ to the largest `most` gives, a fraction
    // to the whole number towards 0, nothing to 0, as when every speed was written; nothing else is written.)
    if (gx || !int32(VX[r])) VX[r] = most(VX[r] + gx);
    if (gy || !int32(VY[r])) VY[r] = most(VY[r] + gy);
    if (gz || !int32(VZ[r])) VZ[r] = most(VZ[r] + gz);
  }

  /*play*/probe.at?.('gravity');/*/play*/
  if (w.physics) physicsSync(w);
  /*play*/probe.at?.('sync');/*/play*/
  // What is solid and moves goes first, through anything. The rest then meet it where this tick
  // leaves it: what it carries, or comes up under, is not left inside it.
  let slid = 0;
  trim(DRIFTS, 0);
  driftDy = 0;
  /*oneway*/if (OWD.size) OWD.clear();/*/oneway*/
  for (let n = 0, ids = find(w, DRIFT); n < ids.length; n++) {
    const id = ids[n];
    if (w.physics && w.has(id, 'rigid')) continue;
    const p: Vals = w.get(id, 'pos')!, v: Vals = w.get(id, 'vel')!, b: Vals | undefined = w.get(id, 'box');
    // By name, not p[P[a]]: a key read from a list made this loop five times slower (bench/CROWD.md).
    p.x = edge(p.x + part(v.x), v, 'x'); p.y = edge(p.y + part(v.y), v, 'y'); p.z = edge(p.z + part(v.z), v, 'z');
    if (b && !w.has(id, 'poly') && !w.has(id, 'round')) {
      /*pass*/DRIFTER[DRIFTS.length >> 2] = id;/*/pass*/
      DRIFTS.push(p, b, v, w.get(id, 'pace')!);
      /*oneway*/if (ow && w.has(id, 'oneway')) OWD.add(p);/*/oneway*/
      /*crowd*/
      // Where it is in DRIFTS, found by id (`slotOf`), and the most any of them goes along y.
      if (id >= SLOT.length) { const more = new Int32Array(Math.max(2 * SLOT.length, id + 1)); more.set(SLOT); SLOT = more; }
      SLOT[id] = DRIFTS.length - 4;
      const dy = Math.abs(part(v.y));
      if (dy > driftDy) driftDy = dy;
      /*/crowd*/
    } else if (b) SLID[slid++] = id;
  }
  // With many of them, a mover asks the index which are near instead of looking at every one; only
  // when DRIFTS holds every solid that moves and nothing else is in the index in another shape.
  /*crowd*/nearDrifts = DRIFTS.length > 4 * NEAR_FROM && DRIFTS.length === 4 * find(w, DRIFT).length;/*/crowd*/
  // `probe.scan`: every mover looks at every one, as before the index was asked; and each tally and `when`
  // reads every event (`countHeard`). Tests hold the two ways alike.
  /*play*/if (probe.scan) nearDrifts = false;/*/play*/
  // Whether anything has an outline, asked of this world before its index is brought up to date: the index
  // holds a turned solid's box as its outline fills it (`round.grow`), so it must not go by the world before.
  shaped = outlined(w);
  if (shaped && !round.stop) throw missing("'round', 'poly', 'rot' or 'quat'");
  // Under physics with no mover the backend does not move (only rigid bodies and solids): nothing asks the index this
  // tick, so it is not brought up to date (the last one is passed on unread; `current` checks it when next asked).
  const index = !lastIndex || asksIndex(w) ? solids(w) : lastIndex;
  const maps = find(w, MAPS);
  now.w = w; now.index = index; now.maps = maps;
  // A solid that spins where it stands sweeps aside what it turns into, as one that moves pushes.
  if (shaped) slid = round.spun!(w, SLID, slid);
  /*play*/probe.n.solids += index.ids.length; probe.at?.('index');/*/play*/
  moveAll(w, index, maps, slid, k);
  // A rigid body that ran into a mover moves it aside: along one axis, as far as nothing solid is in the way.
  /*play*/probe.at?.('move');/*/play*/
  if (w.physics) physicsStep(w, nudge);
  if (drives) driving.post!(w);
  /*play*/probe.at?.('read');/*/play*/

  // Turning. An angle is added to exactly, like a position. A quaternion is multiplied by
  // this tick's small turn and then scaled back to unit length, all in fixed-point.
  for (let n = 0, ids = find(w, ROT), A = colOf(ROT.t[0], R_ANGLE), SP = colOf(ROT.t[0], R_SPIN); n < ids.length; n++) {
    const r = ROT.r[0][n];
    if (SP[r]) A[r] = wrapDeg(A[r] + part(SP[r]));
  }
  /*quat*/for (let n = 0, ids = find(w, QUAT), rigid = w.physics ? w.comps.get('rigid') : undefined; n < ids.length; n++) {
    const id = ids[n];
    // A rigid body's turn is the backend's (src/rigid.ts): asked first, before its component is.
    if (rigid?.has(id)) continue;
    const q: Vals = w.get(id, 'quat')!;
    // (A turn of nothing leaves it as it is.)
    spinQuat(q, part(q.sx), part(q.sy), part(q.sz));
  }/*/quat*/
  // What a parent carries goes where it is now, turned as it is now (src/kin.ts: a part, there when a
  // scene or script names `parent`; it does nothing in a world without one).
  kin.carry?.(w);
  /*pause*/}/*/pause*/

  w.tick++;
  /*play*/probe.at?.('turn');/*/play*/

  if (w.met.length) w.met = [];
  trim(DOOMED, 0);
  trim(RESETS, 0);
  /*ui*/if (fresh) ui.step?.(w, fresh);/*/ui*/
  // A pause menu's buttons answer only while the game was paused as the tick began (a key that pauses does not also press them).
  /*pause*/const was = w.paused;/*/pause*/
  if (fresh) for (let n = 0, ids = find(w, BUTTON); n < ids.length; n++) {
    const id = ids[n];
    const b: Vals = w.get(id, 'button')!, name = w.names[id]!;
    if (!fresh.includes(`tap:${name}`) && !fresh.includes(/*net*/whose(w, id) > 1 ? `${whose(w, id)}:${b.key}` : /*/net*/b.key)/*pause*/ || w.has(id, 'menu') && !was/*/pause*/) continue;
    /*net*/for (let n = who?.filter((x) => x.slice(x.indexOf(':') + 1) === name).length ?? 0; n > 1; n--) {
      w.events.push({ tick: w.tick, name: b.event, a: name, b: '' });
      act(w, b.action, id, undefined, name, b.event);
    }/*/net*/
    w.events.push({ tick: w.tick, name: b.event, a: name, b: '' });
    act(w, b.action, id, undefined, name, b.event);
  }
  /*pause*/if (!w.paused) {/*/pause*/
  if (find(w, TRIGGER).length) meet(w);
  settle(w);
  // How a 3D character looks, from where the tick left it: turned one of eight ways (whole
  // signs, so every machine turns it alike), and the clip for standing, moving or the air.
  for (let n = 0, ids = find(w, FACE); n < ids.length; n++) {
    const id = ids[n], f: Vals = w.get(id, 'face')!, v: Vals = w.get(id, 'vel')!, r: Vals | undefined = w.get(id, 'rot'), c: Vals | undefined = w.get(id, 'clip');
    const x = Math.sign(v.x), z = Math.sign(v.z);
    if (r && (x || z)) r.angle = (x ? x * (90 - 45 * z) : z < 0 ? 180 : 0) * ONE;
    const want = w.get(id, 'body')?.grounded === 0 ? f.jump : x || z ? f.run : f.idle;
    if (c && c.name !== want) { c.name = want; c.from = w.tick; }
  }
  anims.step?.(w);
  /*play*/probe.at?.('triggers');/*/play*/
  for (let n = 0; n < w.post.length; n++) w.post[n](w);/*widgets*/
  // Tweens, at the end, so that they hear what the whole tick emitted (src/widgets.ts, the part `widgets`).
  ui.tick?.(w, heard);/*/widgets*/
  /*play*/probe.at?.('post');/*/play*/
  if (rules.timers) rules.timers(w);
  else if (find(w, TIMER).length || find(w, WHEN).length) throw missing("'timer', 'when' or 'reset:'");
  /*pause*/}/*/pause*/
  // A tally counts what this step emitted, scripts included. It is state: saved and hashed.
  // A `when` answers the same events with an action. Either may emit, so they go round
  // until nothing new was said (a rule that keeps answering itself is cut off).
  for (let from = heard, round = 0; from < w.events.length && round < 16; round++) {
    const end = w.events.length;
    const counted = countHeard(w, from, end);
    for (let n = 0, ids = find(w, TALLY); n < ids.length; n++) {
      const id = ids[n];
      const t: Vals = w.get(id, 'tally')!;
      // Each of its events counts the same, whichever it is: so many of them is all a tally needs.
      let times = 0;
      if (counted) times = HEARD.get(t.event) ?? 0;
      else for (let i = from; i < end; i++) if (w.events[i].name === t.event) times++;
      /*crowd*/if (times > 1 && t.by && whole(t.n, t.by, t.hit, times)) {
        // In whole numbers, `times` steps of `by` are one step of times*by, and they pass hit at most
        // once: then fires if hit is on one of them. (Not so for fractions, which add up step by step.)
        const k = (t.hit - t.n) / t.by;
        t.n = t.n + times * t.by;
        if (t.then && k >= 1 && k <= times && Number.isInteger(k)) w.events.push({ tick: w.tick, name: t.then, a: w.names[id]!, b: '' });
        times = 0;
      }/*/crowd*/
      for (; times > 0; times--) {
        t.n = t.n + t.by;
        if (t.then && t.n === t.hit) w.events.push({ tick: w.tick, name: t.then, a: w.names[id]!, b: '' });
      }
    }
    if (rules.answer) rules.answer(w, from, end);
    settle(w);
    from = end;
  }
  settle(w);
  SEEN.add(w);
  /*pose*/kin.pose?.(w);/*/pose*/
  /*play*/probe.at?.('rules'); if (probe.check) checkFinds(w);/*/play*/
}

/** Filled in by car.ts: a label's `{NAME.comp.field}` values (guide cars). Without it a label shows its text as written. */
export const labels: { fill?: (w: World, text: string) => string } = {};

/**
 * The text a label shows now: `_` a space; `%` the number of the tally or timer beside it; and,
 * with the part that has `labels.fill`, `{NAME.comp.field}` values. The page and the judge's
 * screen model (screen.ts) both read it here.
 */
export function labelText(w: World, id: number): string {
  const l: Vals = w.get(id, 'label')!, tm: Vals | undefined = w.get(id, 'timer');
  const shown = w.get(id, 'tally')?.n ?? /*ui*/ui.shown?.(w, id) ?? /*/ui*/(tm ? Math.ceil((tm.left < 0 ? Math.round((tm.seconds * w.hz) / ONE) : tm.left) / w.hz) : '%');
  const text = l.text as string, fill = labels.fill && text.includes('{') ? labels.fill(w, text) : text;
  return fill.replace(/_/g, ' ').replace('%', `${shown}`);
}

/**
 * Which picture of its sheet an `anim` entity shows now. It is a function of the tick and
 * of the state, so replaying the same input draws the same frames.
 */
export function frameOf(w: World, id: number): number {
  const a: Vals | undefined = w.get(id, 'anim');
  if (!a) return 0;
  if (a.clips && anims.frame) return anims.frame(w, id, a);
  const n = Math.max(1, a.frames), idle = Math.min(Math.max(0, a.idle), n - 1);
  const v: Vals | undefined = w.get(id, 'vel'), moving = !!v && (v.x !== 0 || v.y !== 0);
  const turn = Math.floor((w.tick * Math.max(1, a.fps)) / w.hz);
  return !idle ? turn % n : moving ? idle + (turn % (n - idle)) : turn % idle;
}

/**
 * FNV-1a hash of the full simulation state. Equal hash = identical state. With a physics
 * backend running, its exact state is hashed too: the scene text holds it only rounded.
 */
export function hash(w: World): string {
  const s = serialize(w) + physicsHash(w);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
