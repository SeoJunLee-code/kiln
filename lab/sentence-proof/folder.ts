// What is wrong with a game folder that can be said without its spec: its own checks (`kiln check`,
// `kiln test`, the mesh files), then what a person would trip over in a few short plays: a thing
// that is not seen, keys that do nothing or go the wrong way, a thing that leaves the level, a goal
// shut in a wall, and a play that does not come out the same twice.
// Every signal is said of the game as it is, never against a record of the right one.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../../src/commands.ts';
import { bounds, keysOf } from '../../src/fuzz.ts';
import { ONE } from '../../src/fx.ts';
import { loadMods } from '../../src/load.ts';
import { checkMesh } from '../../src/meshcheck.ts';
import { freeLink, loadBackend, physicsHash, physicsOf } from '../../src/physics.ts';
import { imageLook } from '../../src/prove.ts';
import type { Mods } from '../../src/run.ts';
import { splitInput } from '../../src/run.ts';
import { parseScene, serialize } from '../../src/scene.ts';
import { boundsOf } from '../../src/screen.ts';
import type { Screen } from '../../src/screen.ts';
import { hash, parseInput, step, tileRows } from '../../src/sim.ts';
import type { InputScript } from '../../src/sim.ts';
import type { World } from '../../src/world.ts';
import { drawn, paint } from './draw.ts';
import { SAME, SMALL, lookAt } from './see.ts';
import type { Look } from './see.ts';

export interface Said { signals: string[]; ms: Record<string, number> }
const VIEW = { width: 960, height: 540 };
/** Frames looked at in one play, ticks a play lasts at most, ticks a key is held in a probe. */
const FRAMES = 24, LONG = 900, HOLD = 24;

interface Scene { file: string; text: string; mods: Mods; scripts: string }
type Key = { key: string; names: string[] };

/** `quick`: without `kiln check`, the meshes and the game's own expects (who calls has them) and one short play of each input, not two long ones. */
export async function folder(dir: string, only?: string, quick = false): Promise<Said> {
  const ms: Record<string, number> = {}, signals: string[] = [];
  const part = async (name: string, f: () => Promise<string[]> | string[]): Promise<void> => {
    const t = performance.now();
    try { signals.push(...(await f()).map((s) => `${name} ${s}`)); } catch (e) { signals.push(`${name} threw: ${(e as Error).message.split('\n')[0]}`); }
    ms[name] = (ms[name] ?? 0) + performance.now() - t;
  };
  const files = readdirSync(dir);
  if (!quick) await part('check', async () => { const r = await command('check', { file: dir }); const n = new Map<string, number>(); return [...r.text.matchAll(/(?:^| )([EW] K\d+)\b/gm)].map((m) => { const k = (n.get(m[1]) ?? 0) + 1; n.set(m[1], k); return k > 1 ? `${m[1]} #${k}` : m[1]; }); });
  // `kiln done` runs the expects and asks whether the game holds together (every scene reached, nothing left out).
  if (!quick) await part('test', async () => { const r = await command('done', { file: dir, bare: true }); return [...(r.code ? [`exit ${r.code}`] : []), ...[...r.text.matchAll(/^FAIL (\S+):/gm)].map((m) => m[1])]; });
  if (!quick) await part('mesh', async () => {
    const out: string[] = [];
    for (const f of files.filter((x) => /\.(glb|gltf|obj)$/.test(x))) {
      const m = await checkMesh(new Uint8Array(readFileSync(join(dir, f))), f, async (uri) => new Uint8Array(readFileSync(join(dir, uri))));
      out.push(...m.errors.map((d) => `${f} ${d.code}`), ...m.warnings.map((d) => `${f} ${d.code}`));
    }
    return out;
  });
  const looks = new Map<string, ReturnType<typeof imageLook>>();
  const look = (p: string): ReturnType<typeof imageLook> => { if (!looks.has(p)) looks.set(p, imageLook(join(dir, p))); return looks.get(p); };
  const scenes: Scene[] = [];
  for (const file of files.filter((f) => f.endsWith('.kiln') && (!only || f === only)).sort()) {
    let s: Scene | undefined;
    await part('open', async () => {
      const text = readFileSync(join(dir, file), 'utf8');
      await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
      const scripts = [...text.matchAll(/^use\s+(\S+)/gm)].map((m) => { try { return readFileSync(join(dir, m[1]), 'utf8'); } catch { return ''; } }).join('\n');
      s = { file, text, mods: await loadMods(text, join(dir, file)), scripts };
      parseScene(text, file);
      return [];
    });
    if (!s || signals.some((x) => x.startsWith('open threw'))) continue;
    const scene = s;
    scenes.push(scene);
    const stem = file.replace(/\.kiln$/, ''), inputs = files.filter((f) => f === `${stem}.input` || (f.startsWith(`${stem}.`) && f.endsWith('.input') && !existsSync(join(dir, f.replace(/\.input$/, '.kiln'))))).map((f) => splitInput(readFileSync(join(dir, f), 'utf8')).input);
    await part('see', () => plays(scene, inputs, look, quick));
    await part('keys', () => keys(scene));
    await part('level', () => level(scene));
  }
  // A title says the keys of the scene it opens: a key is dead only when it is dead in every scene.
  const alive = (x: string): boolean => { const m = /^keys the screen names (\w+), and it does nothing$/.exec(x); return !!m && scenes.some((s) => works(s, m[1]) === 'yes'); };
  return { signals: [...new Set(signals)].filter((x) => !alive(x)), ms };
}

const fresh = (s: Scene): World => { const w = parseScene(s.text, s.file).world; w.pre = s.mods.pre; w.post = s.mods.post; return w; };
const u = (n: unknown): number => ((n as number) ?? 0) / ONE;

// ---- what is seen over the recorded plays, and whether they come out the same twice

/**
 * Things are told apart by kind, not by name: one coin out of view is a level, no coin ever seen is
 * a fault. A kind is what looks and acts alike: the same components, picture, colour and size.
 */
interface Kind { name: string; best: Look; text: boolean; pinned: boolean; plays: boolean; n: number; shown: number; plain: number }

function plays(s: Scene, inputs: string[], look: (p: string) => ReturnType<typeof imageLook>, quick = false): string[] {
  const out: string[] = [], kinds = new Map<string, Kind>(), over = new Map<string, number>(), both = new Map<string, number>();
  let fixed = true, lay = '', heroSeen = 0, heroFrames = 0;
  for (const input of inputs.length ? inputs.slice(0, quick ? 2 : 4) : ['']) {
    const script = parseInput(input, s.file), last = Math.max(0, ...script.keys()), ticks = Math.min(quick ? LONG / 3 : LONG, Math.max(last + 60, 180)), ends: string[] = [];
    for (let round = 0; round < (quick ? 1 : 2); round++) {
      const w = fresh(s), b = boundsOf(w), box = bounds(w), start = w.tick, every = Math.max(1, Math.floor(ticks / (quick ? FRAMES / 3 : FRAMES)));
      const hero = w.names[w.query('ctrl')[0] ?? w.query('drive')[0] ?? w.query('car')[0] ?? -1];
      while (w.tick < start + ticks) {
        if (!round && (w.tick - start) % every === 1) frame(w, drawn(w, b, VIEW, look), hero ?? undefined, quick);
        const from = w.events.length;
        step(w, script);
        if (!round && box) for (const id of w.query('pos', 'vel')) { const p = w.get(id, 'pos')!, a = [p.x, p.y, p.z] as number[]; if (a.some((v, i) => v < box.lo[i] || v > box.hi[i])) out.push(`${w.names[id]} left the level`); }
        if (w.events.slice(from).some((e) => e.name === 'load' && e.a)) break;
      }
      if (!quick) ends.push(hash(w));
      if (w.physics) freeLink(w);
    }
    if (!quick && ends[0] !== ends[1]) out.push('two plays of one input end differently');
  }
  function frame(w: World, f: Screen, hero?: string, quick = false): void {
    const key = f.mode === '3d' ? f.camera!.eye.join() : `${f.layout?.scale},${f.layout?.ox},${f.layout?.oy}`;
    if (lay && lay !== key) fixed = false;
    lay = key;
    const p = paint(f, quick && f.mode === '3d' ? 12 : undefined), root = new Map<number, number>();
    // What is carried by another (a car's body on its frame) is part of it.
    const of = (id: number): number => { let r = root.get(id); if (r === undefined) { r = id; for (let k = 0; k < 8; k++) { const to = w.ids.get(w.get(r, 'parent')?.to as string); if (to === undefined) break; r = to; } root.set(id, r); } return r; };
    const add = (id: number, text: boolean, l: Look, pinned: boolean): void => {
      const sp = w.get(id, 'sprite'), bx = w.get(id, 'box');
      const k = text ? `text ${w.names[id]}` : [[...w.comps].filter(([, t]) => t.has(id)).map(([c]) => c).join(), sp?.image, sp?.color, sp?.mesh, bx?.w, bx?.h, bx?.d].join('|');
      let was = kinds.get(k);
      if (!was) kinds.set(k, (was = { name: `${w.names[id]}${text ? ' text' : ''}`, best: { on: 0, top: 0, apart: 0, size: 0 }, text, pinned, plays: text || (!!sp && ['trigger', 'ctrl', 'vel', 'button', 'drive', 'car', 'push'].some((c) => w.has(id, c))), n: 0, shown: 0, plain: 0 }));
      was.n++;
      if (l.top > 0.1 && l.on > 0.5) { was.shown++; if (l.apart < SAME) was.plain++; }
      for (const x of ['on', 'top', 'apart', 'size'] as const) was.best[x] = Math.max(was.best[x], l[x]);
    };
    const listed = new Set<number>();
    for (const it of f.items) {
      if (it.id < 0 || it.color === 'transparent' || w.names[it.id] == null || w.has(it.id, 'menu')) continue;
      // A thing without a size and without a look (a camera that stands by itself) is not there to be seen.
      if (it.kind !== 'text' && !(it.w > 0 && it.h > 0) && !w.has(it.id, 'sprite')) continue;
      if (it.kind === 'text') { if (w.has(it.id, 'label') && it.text !== w.get(it.id, 'sprite')?.glyph && it.text!.trim()) add(it.id, true, lookAt(p, it), !!it.pinned); continue; }
      const mine = of(it.id), l = lookAt(p, it, (id) => id >= 0 && of(id) === mine);
      listed.add(it.id);
      add(it.id, false, l, !!it.pinned);
      if (w.names[it.id] === hero && l.on > 0.3 && l.top > 0.1) heroSeen++;
    }
    // The one the keys move, when it was given a look of its own.
    if (hero !== undefined && w.ids.has(hero) && w.has(w.ids.get(hero)!, 'box') && w.has(w.ids.get(hero)!, 'sprite')) heroFrames++;
    // In 3D what is outside the view is not in the list at all.
    if (f.mode === '3d') for (const id of w.query('pos', 'box')) if (!listed.has(id) && w.get(id, 'sprite')?.color !== 'transparent') add(id, false, { on: 0, top: 0, apart: 0, size: 0 }, false);
    const texts = f.items.filter((i) => i.kind === 'text' && i.id >= 0 && w.has(i.id, 'label') && i.text!.trim() && !w.has(i.id, 'menu'));
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], c = texts[j], k = `${w.names[a.id]}, ${w.names[c.id]}`;
      both.set(k, (both.get(k) ?? 0) + 1);
      const ow = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x), oh = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
      if (ow > 0 && oh > 0 && (ow * oh) / Math.min(a.w * a.h, c.w * c.h) > 0.25) over.set(k, (over.get(k) ?? 0) + 1);
    }
  }
  for (const { name, best: l, text, pinned, plays: acts, shown, plain } of kinds.values()) {
    if (!l.on) { if (pinned || fixed) out.push(`${name} is never on the screen`); continue; }
    if (text && (pinned || fixed) && l.on < 0.8) out.push(`${name} runs off the screen`);
    // Scenery may hide behind scenery and be the colour of its neighbours; what is played with, or read, may not.
    if (!acts) continue;
    if (l.size < SMALL) out.push(`${name} is too small to see`);
    else if (l.top < 0.02) out.push(`${name} is always covered`);
    else if (l.apart < SAME || plain > shown / 2) out.push(`${name} has the colour of what is around it`);
  }
  for (const [k, n] of over) if (n === both.get(k)) out.push(`${k}: one text over the other`);
  if (heroFrames && heroSeen < heroFrames / 2) out.push('the one the keys move is out of sight');
  return out;
}

// ---- keys: each does something, arrows go the way they say, and the keys the screen names are taken

const SAID: Key[] = [
  { key: 'enter', names: ['enter', 'return'] }, { key: 'space', names: ['space', 'spacebar'] }, { key: 'escape', names: ['esc', 'escape'] },
];
const LETTER: Record<string, string> = { w: 'up', a: 'left', s: 'down', d: 'right', z: 'a', x: 'b' };

/** The game after `ticks` with these actions held from the start, and a way to see where things are. */
function held(s: Scene, actions: string[], ticks: number, settle: number): World {
  const w = fresh(s), script: InputScript = new Map([[w.tick + settle, actions.map((a) => [a, true] as [string, boolean])]]);
  const end = w.tick + settle + ticks;
  while (w.tick < end) step(w, script);
  return w;
}

function keys(s: Scene): string[] {
  const out: string[] = [], base = fresh(s), done = (w: World): void => { if (w.physics) freeLink(w); };
  // A body falls onto its floor first: a jump or a push means nothing in the air.
  const settle = base.gy || base.gx || base.physics ? 30 : 2, idle = held(s, [], HOLD, settle), still = state(idle);
  const movers = [...base.query('ctrl')].filter((id) => ((base.get(id, 'ctrl')!.player as number) || 1) === 1);
  const cam = drawn(base, boundsOf(base), VIEW);
  const place = (w: World, id: number): [number, number] | undefined => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    if (!p) return undefined;
    const x = u(p.x) + u(b?.w) / 2, y = u(p.y) + u(b?.h) / 2, z = u(p.z) + u(b?.d) / 2;
    if (cam.mode === '2d') return [x, y];
    const m = cam.camera!.vp, v = [x, -y, z], k = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
    return k > 0.1 ? [(20 * (m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12])) / k, (-20 * (m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13])) / k] : undefined;
  };
  // Arrows: against the same time with no key, the body goes the way the key says on the screen.
  if (movers.length) {
    let moved = 0;
    for (const [key, axis, sign] of [['right', 0, 1], ['left', 0, -1], ['down', 1, 1], ['up', 1, -1]] as const) {
      const w = held(s, [key], HOLD, settle);
      for (const id of movers) {
        const a = place(idle, id), b = place(w, id);
        if (!a || !b) continue;
        const d = b[axis] - a[axis], side = b[1 - axis] - a[1 - axis];
        if (Math.hypot(d, side) > 0.05) moved++;
        if (d * sign < -0.25 && Math.abs(d) > Math.abs(side)) out.push(`${key} moves ${base.names[id]} the other way`);
      }
      done(w);
    }
    if (!moved) out.push('no arrow key moves anything');
  } else if (!keysOf(s.text, s.file, s.scripts).moves.length && !base.query('button').length && base.query('trigger').length && !base.query('rigid').length && s.text.includes('\nexpect event win')) out.push('no key does anything');
  // The keys the game itself names on its screen. One that needs a moment of the game (a pause while
  // playing, a jump from the ground) has had the settling time.
  const words = [...new Set(cam.items.filter((i) => i.kind === 'text' && i.id >= 0 && base.has(i.id, 'label')).map((i) => i.text!))];
  const told = new Set<string>();
  for (const t of words) {
    for (const k of SAID) if (k.names.some((n) => new RegExp(`(^|[^a-z])${n}([^a-z]|$)`, 'i').test(t))) told.add(k.key);
    for (const m of t.matchAll(/(?:^|[^A-Za-z])(?:press |hit )?([A-Z])(?=:| to |$)/g)) if (/press |hit /i.test(m[0]) || t[m.index + m[0].length] === ':') told.add(m[1].toLowerCase());
  }
  for (const k of told) { const r = works(s, k, idle, still, settle); if (r !== 'yes') out.push(r === 'dead' ? `${NAMES}${k}, and it does nothing` : `the screen names ${k}, and it is no key`); }
  done(idle); done(base);
  return out;
}
const NAMES = 'the screen names ';
/** Does the key, as the page gives it (as its action and by its own name, web/player.ts), change anything in this scene? */
function works(s: Scene, k: string, idle?: World, still?: string, settle?: number): 'yes' | 'dead' | 'no key' {
  const base = fresh(s), wait = settle ?? (base.gy || base.gx || base.physics ? 30 : 2), was = still ?? state(idle ?? held(s, [], HOLD, wait));
  const acts = k === 'enter' ? ['enter'] : k === 'space' ? ['a', 'space'] : LETTER[k] ? [LETTER[k], k].filter((x, i) => !i || /^[c-z0-9]$/.test(x)) : [k];
  try { const w = held(s, acts, HOLD, wait), same = state(w) === was; if (w.physics) freeLink(w); return same ? 'dead' : 'yes'; } catch { return 'no key'; } finally { if (base.physics) freeLink(base); }
}
/** What a key changed, but for the key itself being down (the state records that). */
const state = (w: World): string => `${serialize(w).replace(/^state .*\n?/gm, (l) => l.replace(/ ?pressed=\S*/, '').replace(/^state\s*$/, ''))} ${physicsHash(w)} ${w.events.map((e) => `${e.name} ${e.a ?? ''}`).join()} ${w.paused}`;

// ---- the level as it is laid out

function level(s: Scene): string[] {
  const out: string[] = [], w = fresh(s), three = w.query('eye').length > 0 || /plane=xz/.test(s.text), n = three ? 3 : 2;
  const boxOf = (id: number): { lo: number[]; hi: number[] } => { const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, lo = [u(p.x), u(p.y), u(p.z)]; return { lo, hi: [lo[0] + u(b.w), lo[1] + u(b.h), lo[2] + u(b.d)] }; };
  const solids = w.query('pos', 'box', 'solid').filter((id) => !w.has(id, 'poly') && !w.has(id, 'rot') && !w.has(id, 'quat') && !w.has(id, 'round'));
  const within = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>): boolean => a.lo.slice(0, n).every((v, i) => v >= b.lo[i] - 0.001 && a.hi[i] <= b.hi[i] + 0.001);
  for (const id of w.query('pos', 'box')) {
    if (w.has(id, 'solid') || w.has(id, 'parent')) continue;
    const touch = w.has(id, 'trigger') || w.has(id, 'ctrl') || w.has(id, 'vel');
    if (!touch) continue;
    const a = boxOf(id), shut = solids.find((o) => o !== id && within(a, boxOf(o)));
    if (shut !== undefined) out.push(`${w.names[id]} is shut inside ${w.names[shut]}`);
  }
  // A thing that stands alone, further from everything else than all the rest is wide.
  const all = w.query('pos', 'box').filter((id) => !w.has(id, 'parent') && !(w.has(id, 'camera') || w.has(id, 'eye'))).map((id) => ({ id, b: boxOf(id) }));
  for (const id of w.query('pos', 'tiles')) {
    const t = w.get(id, 'tiles')!, p = w.get(id, 'pos')!, rows = tileRows(t), z = u(t.size), lo = [u(p.x), u(p.y), u(p.z)], wide = Math.max(...rows.map((r) => r.length)) * z, long = rows.length * z;
    all.push({ id, b: { lo, hi: t.plane === 'xz' ? [lo[0] + wide, lo[1] + u(t.depth), lo[2] + long] : [lo[0] + wide, lo[1] + long, lo[2] + z] } });
  }
  if (all.length > 3) for (const { id, b } of all) {
    const rest = all.filter((x) => x.id !== id);
    for (let i = 0; i < n; i++) {
      const lo = Math.min(...rest.map((x) => x.b.lo[i])), hi = Math.max(...rest.map((x) => x.b.hi[i])), gap = Math.max(lo - b.hi[i], b.lo[i] - hi);
      if (gap > Math.max(8, (hi - lo) / 2)) out.push(`${w.names[id]} stands far from everything`);
    }
  }
  if (w.physics) freeLink(w);
  return out;
}
