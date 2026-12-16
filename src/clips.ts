// Named clips of an `anim` sheet (`anim ... clips=`): which run of frames shows, picked by the
// state or by an action, with actions on a frame and at the end of a clip played once.
//
// A part of its own: loaded when a game names `clips=` (src/build.ts), others do not carry it.
// The step in sim.ts calls in here at one fixed place, after the triggers, and what it changes
// (the clip shown and when it began) is state: saved, hashed and replayed the same.
import { ACTION, checks } from './scene.ts';
import { ANIMS, act, anims, find } from './sim.ts';
import type { Vals, World } from './world.ts';

/** A named run of an `anim` sheet's frames. */
export interface Clip {
  /** Sheet frames in the order shown, one per step: a frame held N steps is there N times. */
  frames: number[];
  /** What to do when the step of the same index begins ('' for nothing). */
  acts: string[];
  /** Steps a second; 0 takes the anim's fps. */
  fps: number;
  /** Plays once and holds its last frame; `end` is done when its last step is over. */
  once: boolean;
  end: string;
}

const CLIPS = new Map<string, Map<string, Clip> | string>();

/**
 * The clips an `anim` line names, or what is wrong with them. Each is `NAME:FRAMES[@FPS][!ACTION]`,
 * joined by commas; FRAMES are `A`, `A-B` or either with `*N` (each held N steps), joined by `;`,
 * and one may end `>ACTION` to be done when it shows. `!` plays the clip once and holds its last
 * frame, then does ACTION. Parsed once per text: the step asks for them every tick.
 */
export function clipsOf(text: string): Map<string, Clip> | string {
  let got = CLIPS.get(text);
  if (got !== undefined) return got;
  const out = new Map<string, Clip>();
  const acts = (a: string): boolean => a.split('+').every((x) => ACTION.test(x));
  got = out;
  for (const part of text.split(',')) {
    const m = /^([A-Za-z_][\w-]*):([^@!]+)(?:@(\d+))?(!([^!]*))?$/.exec(part);
    if (!m) { got = `'${part}' is not NAME:FRAMES[@FPS][!ACTION]`; break; }
    if (out.has(m[1])) { got = `clip '${m[1]}' is named twice`; break; }
    const c: Clip = { frames: [], acts: [], fps: m[3] ? +m[3] : 0, once: !!m[4], end: m[5] ?? '' };
    if (m[3] && !c.fps) { got = `clip '${m[1]}' has fps 0`; break; }
    if (c.end && !acts(c.end)) { got = `clip '${m[1]}' ends with an unknown action '${c.end}'`; break; }
    for (const item of m[2].split(';')) {
      const f = /^(\d+)(?:-(\d+))?(?:\*(\d+))?(?:>(.+))?$/.exec(item);
      if (!f || (f[3] && !+f[3]) || (f[4] && !acts(f[4]))) { got = `clip '${m[1]}' has '${item}': a frame is A, A-B, A*N or one of those then >ACTION`; break; }
      const a = +f[1], b = f[2] ? +f[2] : a, hold = f[3] ? +f[3] : 1;
      for (let k = a, first = true; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) {
        for (let h = 0; h < hold; h++, first = false) { c.frames.push(k); c.acts.push(first && f[4] ? f[4] : ''); }
      }
    }
    if (typeof got === 'string') break;
    out.set(m[1], c);
  }
  CLIPS.set(text, got);
  return got;
}

/** Show clip `name` of `id`'s sheet from this tick ('' gives it back to the state); a clip that already shows goes on. */
function play(w: World, id: number, name: string): void {
  const an: Vals | undefined = w.get(id, 'anim');
  if (!an || an.play === name) return;
  an.play = name;
  an.from = w.tick;
  if (!name) pick(w, id, an);
}

// The clips the state picks, best first: a body in the air, moving (along y only: up or down), standing.
const AUTO = ['idle', 'run', 'jump', 'fall', 'up', 'down'];
const RISING = ['jump', 'fall', 'run', 'idle'], FALLING = ['fall', 'jump', 'run', 'idle'], UP = ['up', 'run', 'idle'], DOWN = ['down', 'up', 'run', 'idle'], RUN = ['run', 'idle'], STILL = ['idle'];
/** Give `id` the clip its state asks for, unless a clip that is not the state's own shows. */
function pick(w: World, id: number, an: Vals): void {
  if (an.play && !AUTO.includes(an.play)) return;
  const clips = clipsOf(an.clips);
  if (typeof clips === 'string') return;
  const v: Vals | undefined = w.get(id, 'vel'), b: Vals | undefined = w.get(id, 'body');
  const vx = v ? v.x : 0, vy = v ? v.y : 0;
  const order = b && b.grounded === 0 ? (vy < 0 ? RISING : FALLING) : vx ? RUN : vy ? (vy < 0 ? UP : DOWN) : STILL;
  for (let n = 0; n < order.length; n++) {
    if (!clips.has(order[n])) continue;
    if (an.play !== order[n]) { an.play = order[n]; an.from = w.tick; }
    return;
  }
}

/**
 * Step the clips of animated sheets: the state picks idle, run, jump or fall when no other clip
 * shows, and a clip does what its frames say as they begin, and what its end says once a clip
 * played once is over.
 */
function step(w: World): void {
  for (let n = 0, ids = find(w, ANIMS); n < ids.length; n++) {
    const id = ids[n], an: Vals = w.get(id, 'anim')!;
    if (!an.clips) continue;
    const all = clipsOf(an.clips);
    if (typeof all === 'string') continue;
    pick(w, id, an);
    const name: string = an.play, c = all.get(name);
    if (!c) continue;
    const fps = c.fps || Math.max(1, an.fps), len = c.frames.length, since = w.tick - an.from;
    if (since < 0) continue;
    // The steps that began this tick: none, one, or more when the clip is faster than the tick.
    const to = Math.floor((since * fps) / w.hz), from = since ? Math.floor(((since - 1) * fps) / w.hz) + 1 : 0;
    for (let s = from; s <= to && an.play === name && an.from <= w.tick; s++) {
      if (c.once && s >= len) {
        if (s === len && c.end) act(w, c.end, id, undefined, w.names[id]!, name);
        break;
      }
      const does = c.acts[s % len];
      if (does) act(w, does, id, undefined, w.names[id]!, name);
    }
  }
}

/** The sheet frame `id` shows now. Before its first step a sheet shows the first frame of its first clip. */
function frame(w: World, id: number, a: Vals): number {
  const all = clipsOf(a.clips);
  if (typeof all === 'string' || !all.size) return 0;
  const c = all.get(a.play) ?? all.values().next().value!, since = Math.max(0, w.tick - a.from);
  const s = Math.floor((since * (c.fps || Math.max(1, a.fps))) / w.hz);
  return c.frames[c.once ? Math.min(s, c.frames.length - 1) : s % c.frames.length];
}

anims.play = play;
anims.step = step;
anims.frame = frame;
checks.clips = (text) => { const c = clipsOf(text); return typeof c === 'string' ? `${c} (e.g. clips=idle:0-3,run:8-15@12,die:16-19!despawn-self)` : undefined; };
