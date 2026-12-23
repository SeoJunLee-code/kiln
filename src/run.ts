import { ONE, fmtFx } from './fx.ts';
import { evalTick, finish, lastTick, parseExpects } from './expect.ts';
import type { Expect } from './expect.ts';
import { freeLink } from './physics.ts';
import { KilnFail, expectWords, kept, parseScene, suggest, take } from './scene.ts';
import type { Diag, RawExpect, Scene } from './scene.ts';
import { hash, parseInput, step, tileAt, tileRows } from './sim.ts';
import { whose } from './world.ts';
import type { System, World } from './world.ts';
import './kin.ts';
import './nav.ts';
import './pose.ts';
import './round.ts';
import './rules.ts';
import './ray.ts';
import './car.ts';
import './clips.ts';
import './ui.ts';
import './widgets.ts';
import './art.ts';
import { arrive, back, more, saves, stored, write } from './stay.ts';

export interface RunResult {
  world: World; hash: string; expects: Expect[]; ok: boolean; uses: string[];
  /** the scene a trigger's load:FILE asked for; the run stopped at that tick */
  load?: string;
  /** with `load`: what the `keep` entities hand to that scene (see scene.ts), then the `global`s, the saves and the scenes left with `stay` (src/stay.ts) */
  kept?: string;
  /** what `save` entities wrote, with what was handed in, as handed text: what a browser keeps on disk; give it as `kept` to start a run from it */
  saves?: string;
  /** the file the expects came from: the scene, or an input file that carries its own */
  from: string;
}
const CONTROLS = ['button', 'slider', 'field', 'tabs', 'list'];
export interface Mods { pre: System[]; post: System[] }

/**
 * An input file may carry `expect` lines of its own. They replace the scene's, so one scene
 * can be checked for several things without copying it. The lines are blanked, not removed,
 * so the input's line numbers stay true.
 */
export function splitInput(text: string): { input: string; expects: RawExpect[] } {
  const expects: RawExpect[] = [];
  const input = text.split(/\r?\n/).map((l, i) => {
    const m = /^\s*expect\s+(.*?)\s*$/.exec(l);
    if (m) expects.push({ line: i + 1, text: expectWords(m[1]).join(' ') });
    return m ? '' : l;
  }).join('\n');
  return { input, expects };
}

/**
 * A scene and its expectations read together: one failure names what is wrong in both.
 * `own`: expectations from an input file (named `from`), which stand in for the scene's.
 */
export function read(text: string, file?: string, own?: RawExpect[], from = file): Scene & { checks: Expect[] } {
  let s: Scene, bad: Diag[] = [];
  try { s = parseScene(text, file); } catch (e) {
    if (!(e instanceof KilnFail) || !e.scene) throw e;
    s = e.scene;
    bad = e.diags;
  }
  try {
    const checks = parseExpects(own?.length ? own : s.expects, s.world, from);
    if (!bad.length) return { ...s, checks };
  } catch (e) {
    if (!(e instanceof KilnFail)) throw e;
    // After a scene error a name may be unknown only because of it: then say what the line itself gets wrong.
    bad.push(...e.diags.filter((d) => !bad.length || d.code !== 'K110'));
  }
  throw new KilnFail(bad);
}

/**
 * Load a scene, run it headless, and evaluate its `expect` lines.
 * A scene is over at the tick a trigger loads another one: the run stops there, as the player does.
 */
export function run(sceneText: string, opts: { input?: string; ticks?: number; file?: string; inputFile?: string; mods?: Mods; kept?: string; each?: (w: World) => void; onTick?: (hash: string) => void } = {}): RunResult {
  const own = opts.input === undefined ? undefined : splitInput(opts.input);
  const from = own?.expects.length ? opts.inputFile ?? 'input' : opts.file ?? 'scene';
  const was = back(sceneText, opts.file ?? '', opts.kept);
  // A scene gone back to (`stay`) runs on from where it was left; its expects are read against its file, where every name is.
  const { world: fresh, checks: expects, uses } = read(sceneText, opts.file, own?.expects, from);
  const world = was === sceneText ? fresh : parseScene(was, opts.file).world;
  if (world !== fresh && fresh.physics) freeLink(fresh);
  if (opts.kept) { arrive(world, opts.kept); take(world, opts.kept); }
  const store = stored(opts.kept);
  if (opts.mods) { world.pre = opts.mods.pre; world.post = opts.mods.post; }
  const script = own && parseInput(own.input, opts.inputFile);
  // A tap on something that is not a button would do nothing, silently. Where a script runs, one
  // the scene begins with may be made a button later, and a script may make one under a new name
  // (names are made the same way on every run): such a tap is checked at its tick, by whether a
  // button of that name answered it. Without a script, before the run.
  const scripted = world.pre.length + world.post.length > 0;
  const tapLine = (tick: number, name: string): number => own!.input.split(/\r?\n/).findIndex((l) => {
    const t = l.replace(/#.*$/, '').trim().split(/\s+/);
    return +t[0] === tick && /^(?:\d+:)?([\w-]+)/.exec(t[1] ?? '')?.[1] === name && t[2] === 'tap';
  }) + 1;
  const notButton = (tick: number, name: string, then?: number, set = false): KilnFail => {
    if (world.physics) freeLink(world);
    const buttons = CONTROLS.flatMap((c) => world.query(c)).map((id) => world.names[id]!), at = then === undefined ? '' : ` at tick ${then}`;
    return new KilnFail([{ code: 'K201', file: opts.inputFile ?? 'input', line: tapLine(tick, name), msg: `input taps '${name}'${at}, which is not an entity with 'button'${at && ' then'}${set ? " to set: no 'slider', 'field' or 'grid'" : ''}`, hint: suggest(name, buttons) ?? (buttons.length ? `buttons: ${buttons.join(' ')}` : `the scene has no button${at}`) }]);
  };
  const later = new Map<number, string[]>();
  for (const [tick, actions] of script ?? []) for (const [said] of actions) {
    // N:play is player N's tap: one on a control that is for another does nothing.
    const by = /^tap:(\d+):/.exec(said)?.[1], action = by ? said.replace(`${by}:`, '') : said;
    // NAME=VALUE sets a slider, a field or a grid's scroll, NAME@N a field's caret, NAME^N its scroll (src/ui.ts).
    const set = action.search(/[=@^]/), name = action[3] === ':' ? action.slice(4, set < 0 ? undefined : set) : '', ids = name ? world.match(name) : [];
    // NAME@N only a field with edit (or lines) takes.
    const caret = name && /[@^]/.test(action[set]) ? (id: number): boolean => !!(world.get(id, 'field')?.edit || world.get(id, 'field')?.lines > 1) : undefined;
    if (caret && !scripted && !ids.some(caret)) throw new KilnFail([{ code: 'K201', file: opts.inputFile ?? 'input', line: tapLine(tick, name), msg: `input places a caret in '${name}', which is not a field with edit=1 or lines=`, hint: 'e.g. field edit=1' }]);
    const to = by && !scripted && ids[0] !== undefined ? whose(world, ids[0]) : 0;
    if (to && to !== +by!) throw new KilnFail([{ code: 'K201', file: opts.inputFile ?? 'input', line: tapLine(tick, name), msg: `player ${by} taps '${name}', which is for player ${to}`, hint: `${to}:${name} tap` }]);
    if (!name || (scripted ? ids.length : ids.some((id) => (set < 0 ? CONTROLS : ['slider', 'field', 'grid', 'tabs', 'list', 'rich']).some((c) => world.has(id, c))))) continue;
    if (scripted && set > 0) continue;
    if (!scripted) throw notButton(tick, name, undefined, set > 0);
    if (!later.has(tick)) later.set(tick, []);
    later.get(tick)!.push(name);
  }
  const end = world.tick + (opts.ticks ?? Math.max(lastTick(expects) - world.tick, 0));
  evalTick(world, expects);
  opts.each?.(world);
  opts.onTick?.(hash(world));
  let load: string | undefined;
  while (world.tick < end && load === undefined) {
    const heard = world.events.length, tick = world.tick;
    step(world, script);
    write(world, heard, store);
    // A button answers a tap with its event, named after it, at the tick the step ends on.
    for (const name of later.get(tick) ?? []) {
      let heardIt = false;
      for (let i = heard; i < world.events.length && !heardIt; i++) heardIt = world.events[i].tick === world.tick && world.events[i].a === name;
      if (!heardIt) throw notButton(tick, name, tick);
    }
    evalTick(world, expects);
    opts.each?.(world);
    opts.onTick?.(hash(world));
    for (let i = heard; i < world.events.length && load === undefined; i++) if (world.events[i].name === 'load' && world.events[i].a) load = world.events[i].a;
  }
  finish(expects, world, load);
  return { world, hash: hash(world), expects, ok: expects.every((e) => e.ok), uses, load, kept: load === undefined ? undefined : kept(world) + more(world, opts.file ?? '', opts.kept, store), ...(store.size ? { saves: saves(store) } : {}), from };
}

/**
 * ASCII picture of the world, one character per world unit. Cheap for an agent to read.
 * plane 'xy' looks along z (the 2D view); 'xz' looks down from above (the floor plan of a 3D scene).
 */
export function view(w: World, plane: 'xy' | 'xz' = 'xy', maxW = 100, maxH = 50): string {
  const V = plane === 'xy' ? 'y' : 'z', H = plane === 'xy' ? 'h' : 'd';
  const items = w.query('pos', 'box');
  const maps = w.query('tiles', 'pos').filter((m) => w.get(m, 'tiles')!.plane === plane);
  if (!items.length && !maps.length) return '(nothing with pos+box or tiles)\n';
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of maps) {
    const t = w.get(m, 'tiles')!, p = w.get(m, 'pos')!, rows = tileRows(t);
    x0 = Math.min(x0, Math.floor((p.x as number) / ONE));
    y0 = Math.min(y0, Math.floor((p[V] as number) / ONE));
    x1 = Math.max(x1, Math.ceil(((p.x as number) + Math.max(...rows.map((r) => r.length)) * (t.size as number)) / ONE));
    y1 = Math.max(y1, Math.ceil(((p[V] as number) + rows.length * (t.size as number)) / ONE));
  }
  // A zone much larger than the level (a pit under everything that catches what falls) would
  // fill the picture and push the level out of it: it is drawn where it shows, and does not
  // set the frame. It does when it is under three times the rest, or when there is nothing else.
  const zone = (id: number): boolean => w.has(id, 'trigger') && !w.has(id, 'solid');
  let fw = 0, fh = 0;
  if (items.some((id) => !zone(id)) || maps.length) {
    let a0 = x0, b0 = y0, a1 = x1, b1 = y1;
    for (const id of items) {
      if (zone(id)) continue;
      const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
      a0 = Math.min(a0, p.x as number / ONE); b0 = Math.min(b0, p[V] as number / ONE);
      a1 = Math.max(a1, ((p.x as number) + (b.w as number)) / ONE); b1 = Math.max(b1, ((p[V] as number) + (b[H] as number)) / ONE);
    }
    fw = Math.max(a1 - a0, 8) * ONE * 3; fh = Math.max(b1 - b0, 8) * ONE * 3;
  }
  for (const id of items) {
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
    if (fw && zone(id) && ((b.w as number) > fw || (b[H] as number) > fh)) continue;
    x0 = Math.min(x0, Math.floor((p.x as number) / ONE));
    y0 = Math.min(y0, Math.floor((p[V] as number) / ONE));
    x1 = Math.max(x1, Math.ceil(((p.x as number) + (b.w as number)) / ONE));
    y1 = Math.max(y1, Math.ceil(((p[V] as number) + (b[H] as number)) / ONE));
  }
  const cols = Math.min(x1 - x0, maxW), rows = Math.min(y1 - y0, maxH);
  const grid = Array.from({ length: rows }, () => Array<string>(cols).fill('.'));
  // Draw order: solids, then static things, then movers, so the things that move stay visible.
  // Seen from above, height decides first: whatever is higher (smaller y) covers what is below.
  const layer = (id: number): number => (w.has(id, 'solid') ? 0 : w.has(id, 'vel') ? 2 : 1);
  // Seen from above, a solid that lies under the feet of whoever the keys move is ground, not a
  // wall (of whatever moves, where no one is steered). A sixteenth of a unit is let pass: a rigid
  // body at rest sits a hair inside the floor, and that must not turn the floor into a wall.
  const moved = plane === 'xz' ? items.filter((id) => w.has(id, 'vel') && !w.has(id, 'solid')) : [];
  const steered = moved.filter((id) => w.has(id, 'ctrl') || w.has(id, 'drive')), walkers = steered.length ? steered : moved;
  const feet = walkers.length ? Math.max(...walkers.map((id) => (w.get(id, 'pos')!.y as number) + (w.get(id, 'box')!.h as number))) - (ONE >> 4) : Infinity;
  const height = (id: number): number => (plane === 'xz' ? -(w.get(id, 'pos')!.y as number) : 0);
  const order = [...items].sort((a, b) => (plane === 'xz' ? height(a) - height(b) || layer(a) - layer(b) : layer(a) - layer(b)) || a - b);
  const paint = (ids: number[]): void => {
    for (const id of ids) {
      const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
      const ch = (w.get(id, 'sprite')?.glyph as string) || (w.has(id, 'solid') ? ((p.y as number) >= feet ? '.' : '#') : w.names[id]![0]);
      // A cell is drawn when the entity covers its centre.
      let drawn = false;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const cx = (x0 + x) * ONE + ONE / 2, cy = (y0 + y) * ONE + ONE / 2;
        if (cx >= (p.x as number) && cx < (p.x as number) + (b.w as number) && cy >= (p[V] as number) && cy < (p[V] as number) + (b[H] as number)) { grid[y][x] = ch[0]; drawn = true; }
      }
      // Something small sitting between cell centres would otherwise vanish from the picture:
      // put it in the cell its own centre is in.
      if (!drawn) {
        const x = Math.floor(((p.x as number) + (b.w as number) / 2) / ONE) - x0, y = Math.floor(((p[V] as number) + (b[H] as number) / 2) / ONE) - y0;
        if (x >= 0 && x < cols && y >= 0 && y < rows) grid[y][x] = ch[0];
      }
    }
  };
  // Ground and whatever lies below it first, then the map's walls, then everything standing on the ground.
  paint(order.filter((id) => (w.get(id, 'pos')!.y as number) >= feet));
  for (const m of maps) {
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const ch = tileAt(w, m, (x0 + x) * ONE + ONE / 2, (y0 + y) * ONE + ONE / 2);
      if (ch && ch !== '.') grid[y][x] = ch;
    }
  }
  paint(order.filter((id) => (w.get(id, 'pos')!.y as number) < feet));
  return `origin ${x0},${y0}\n${grid.map((r) => r.join('')).join('\n')}\n`;
}

/** Entities named alike (`cell0`, `cell1`, ...) are listed up to this many, and the first few and a count when there are more. */
const ALIKE = 20, FIRST = 3;

/** One compact line per entity: name, position, velocity. A board of 1200 cells is a few lines and what they span (28,361 characters before 2026-12-23). */
export function observe(w: World): string {
  const out: string[] = [], stem = (name: string): string => name.replace(/\d+/g, '#'), kin = new Map<string, number[]>();
  w.names.forEach((name, id) => { if (name == null) return; const like = kin.get(stem(name)); if (like) like.push(id); else kin.set(stem(name), [id]); });
  const spans = (ids: number[]): string => (['x', 'y', 'z'] as const).flatMap((k) => {
    const at = ids.flatMap((id) => { const p = w.get(id, 'pos'); return p ? [p[k] as number] : []; }), lo = at.reduce((a, b) => Math.min(a, b), Infinity), hi = at.reduce((a, b) => Math.max(a, b), -Infinity);
    return at.length && (k !== 'z' || lo || hi) ? [`${k} ${lo === hi ? fmtFx(lo) : `${fmtFx(lo)}..${fmtFx(hi)}`}`] : [];
  }).join(', ');
  w.names.forEach((name, id) => {
    if (name == null) return;
    const like = kin.get(stem(name))!, nth = like.length <= ALIKE || id < like[FIRST] ? 0 : id === like[FIRST] ? FIRST : ALIKE;
    if (nth === FIRST) out.push(`... ${like.length} named ${stem(name)}${spans(like) && ` (${spans(like)})`}, ${FIRST} shown: watch=NAME says all of one, out=FILE writes them all`);
    if (nth) return;
    const p = w.get(id, 'pos'), v = w.get(id, 'vel');
    const xyz = (c: typeof p): string => `${fmtFx(c!.x as number)},${fmtFx(c!.y as number)}${c!.z ? `,${fmtFx(c!.z as number)}` : ''}`;
    out.push(`${name}${p ? ` pos=${xyz(p)}` : ''}${v ? ` vel=${xyz(v)}` : ''}`);
  });
  return out.join('\n') + '\n';
}
