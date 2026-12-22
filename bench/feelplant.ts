// Do the measures of src/feel.ts see what is put into a game on purpose? node bench/feelplant.ts [--plays N] SCENE.kiln ...
// Each scene with a way through is played as it is and with one thing changed, by a system added to its own:
//   still  for five seconds from the middle of the way nothing changes, whatever is pressed: `empty` must find that span
//   early  (its own dangers taken out) in part 3 of 12 whoever is more than 0.15 units off the way is out: part 3 must be the spot, and `rise` fall
//   late   the same in part 10: part 10 must be the spot, and `rise` go up
//   safe   the hero can neither be moved back nor taken away: the gap between the hands must get smaller
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { ONE } from '../src/fx.ts';
import { PARTS, empties, feel } from '../src/feel.ts';
import type { Feel, Scene } from '../src/feel.ts';
import { restore, save } from '../src/net.ts';
import type { Snapshot } from '../src/net.ts';
import type { Mods } from '../src/run.ts';
import type { World } from '../src/world.ts';
import { open } from './feel.ts';

/** It counts only where it took hold: a plant that ended so many of the twenty plays, a game made safe in which no more than a fifth of the losses are left. */
const HIT = 4, LEFT = 0.2;

const with_ = (s: Scene, post: (w: World) => void): Mods => ({ pre: s.mods.pre, post: [...s.mods.post, post] });
const middle = (w: World, name: string): number[] | undefined => { const id = w.ids.get(name), p = id === undefined ? undefined : w.get(id, 'pos'), b = id === undefined ? undefined : w.get(id, 'box'); return p && [(p.x as number) + ((b?.w as number) ?? 0) / 2, (p.y as number) + ((b?.h as number) ?? 0) / 2, (p.z as number) + ((b?.d as number) ?? 0) / 2]; };

function bridge(s: Scene, part: number): Scene {
  const at = s.way!.at, total = at.length - 2, lo = Math.ceil((part * total) / PARTS), hi = Math.floor(((part + 1) * total) / PARTS);
  return { ...s, mods: with_(s, (w) => {
    const h = middle(w, s.hero);
    if (!h) return;
    let d = Infinity, to = 0;
    // The way is a line between its points, a little apart: how far off the line.
    for (let j = 0; j < at.length; j++) { const x = Math.sqrt((h[0] - at[j][0]) ** 2 + (h[1] - at[j][1]) ** 2 + (h[2] - at[j][2]) ** 2) / ONE; if (x < d) { d = x; to = j; } }
    if (to >= lo && to < hi && d > 0.15 + step_(at, to) && d < 2) { w.emit('planted', s.hero); w.despawn(w.ids.get(s.hero)!); }
  }) };
}
/** Half of how far the way goes between two points here. */
const step_ = (at: Scene['way'] extends infer W ? W extends { at: infer A } ? A : never : never, j: number): number => { const a = at[j], b = at[Math.min(j + 1, at.length - 1)]; return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / ONE / 2; };

function still(s: Scene, from: number, ticks: number): Scene {
  let kept: Snapshot | undefined;
  const post = (w: World): void => {
    const t = w.tick - s.start;
    if (t === from) kept = save(w);
    else if (t > from && t <= from + ticks && kept) { const tick = w.tick, keys = w.pressed; restore(w, kept); w.tick = tick; w.pressed = keys; }
  };
  // The play waits as long.
  const input = s.way!.input.split('\n').map((l) => { const m = /^(\d+)( .*)$/.exec(l); return m && +m[1] >= from + s.start ? `${+m[1] + ticks}${m[2]}` : l; }).join('\n');
  return { ...s, mods: with_(s, post), way: { ...s.way!, input, ticks: s.way!.ticks + ticks, news: s.way!.news.map((n) => (n > from ? n + ticks : n)) } };
}

/** Is the place told as the spot the one planted? By where it is: a way may stand still, or come by a place twice. */
function there(s: Scene, f: Feel, part: number): boolean {
  const at = s.way!.at, total = at.length - 2, zone = at.slice(Math.ceil((part * total) / PARTS), Math.floor(((part + 1) * total) / PARTS)), lost = f.parts[f.spotAt].of.map((l) => Math.min(...zone.map((z) => Math.sqrt((z[0] - l.where[0]) ** 2 + (z[1] - l.where[1]) ** 2 + (z[2] - l.where[2]) ** 2) / ONE)));
  return lost.length > 0 && lost.sort((a, b) => a - b)[lost.length >> 1] < 1;
}

export interface Planted { scene: string; what: string; was: number; now: number; ok: boolean; /** plays, of the ordinary and the clumsy hand, that what was planted ended */ hit?: number; /** it took hold, so that `ok` says something */ counts: boolean }
function took(f: ReturnType<typeof feel>): { hit: number; counts: boolean } {
  const hit = f.all.filter((p) => p.hand !== 'exact' && p.lost.some((l) => l.what.some((x) => x.startsWith('planted')))).length;
  return { hit, counts: hit >= HIT };
}
async function planted(file: string, plays: number): Promise<Planted[]> {
  const o = await open(file), s = o.scene;
  if (!s?.way) return [];
  const base = feel(s, plays, 1), out: Planted[] = [], say = (what: string, was: number, now: number, ok: boolean, f?: ReturnType<typeof feel>): void => { out.push({ scene: file, what, was, now, ok, counts: true, ...(f ? took(f) : {}) }); };
  // A tick in which nothing just happened.
  const from = Math.floor(s.way.ticks / 2), e = empties(still(s, from, 300)), hit = e.spans.find((x) => x.from - s.start <= from + 60 && x.to - s.start >= from + 240 - 180);
  say('still', base.empty.share, e.share, !!hit && e.share > base.empty.share);
  // Every entity a lost play names, but the hero, does nothing any more.
  const names = new Set(base.all.flatMap((p) => p.lost).flatMap((l) => l.what).flatMap((x) => x.split(' ').slice(1)).filter((n) => n && n !== s.hero));
  const safe: Scene = names.size ? { ...s, mods: { pre: [(w) => { for (const n of names) { const id = w.ids.get(n); if (id !== undefined && w.has(id, 'trigger')) w.drop(id, 'trigger'); } }, ...s.mods.pre], post: s.mods.post } } : s;
  const calm = names.size ? feel(safe, plays, 1) : base;
  if (base.gap > 0.1 && names.size) {
    const losses = (f: typeof base): number => f.all.reduce((n, p) => n + p.lost.length, 0);
    say('safe gap', base.gap, calm.gap, calm.gap < base.gap);
    out[out.length - 1].counts = losses(calm) <= losses(base) * LEFT && calm.stuck <= base.stuck;
  }
  // Into the game without its own dangers, so that what is put in is the one there is.
  const early = feel(bridge(safe, 2), plays, 1), late = feel(bridge(safe, 9), plays, 1);
  say('early spot', calm.spotAt, early.spotAt, there(s, early, 2), early);
  say('early rise', calm.rise, early.rise, early.rise < calm.rise, early);
  say('late spot', calm.spotAt, late.spotAt, there(s, late, 9), late);
  say('late rise', calm.rise, late.rise, late.rise > calm.rise, late);
  return out;
}

if (!isMainThread) parentPort!.on('message', async (j: { file: string; plays: number }) => { try { parentPort!.postMessage(await planted(j.file, j.plays)); } catch (e) { parentPort!.postMessage([{ scene: j.file, what: `error ${(e as Error).message.split('\n')[0]}`, was: 0, now: 0, ok: false, counts: true }]); } });
else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), i = args.indexOf('--plays'), plays = i < 0 ? 20 : +args.splice(i, 2)[1], all: Planted[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, args.length) }, () => new Promise<void>((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url)), give = (): void => { if (next < args.length) w.postMessage({ file: args[next++], plays }); else { ok(); void w.terminate(); } };
    w.on('message', (r: Planted[]) => { all.push(...r); for (const x of r) console.log(`${x.ok ? 'ok  ' : 'MISS'} ${x.what.padEnd(11)} ${x.was.toFixed(2)} -> ${x.now.toFixed(2)} ${x.scene}${x.hit === undefined ? '' : ` hit=${x.hit}`}${x.counts ? '' : ' (took no hold)'}`); give(); });
    w.on('error', no);
    give();
  })));
  for (const k of [...new Set(all.map((x) => x.what))].sort()) { const of = all.filter((x) => x.what === k); const on = of.filter((x) => x.counts); console.log(`${k}: ${of.filter((x) => x.ok).length}/${of.length}, of those that took hold ${on.filter((x) => x.ok).length}/${on.length}`); }
}
