// Measures what src/feel.ts counts, over saved games: node bench/feel.ts [--plays N] [--seed S] [--json FILE] SCENE.kiln ...
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { SHORT, feel, sceneOf } from '../src/feel.ts';
import type { Feel, Scene } from '../src/feel.ts';
import { loadMods } from '../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../src/physics.ts';
import { raceTry, raced } from '../src/racer.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { solve } from '../src/solve.ts';

export interface Row { scene: string; from: string; why?: string; ticks?: number; hero?: string; feel?: Feel; ms: number }

/** The scene with the play it is measured by: of its input files the longest whose expects hold, else what solve finds. */
export async function open(file: string): Promise<{ scene?: Scene; from: string; why?: string }> {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), dir = dirname(resolve(file)), stem = basename(file, '.kiln'), mods = await loadMods(text, file);
  await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
  const uses = parseScene(text, file).uses, scripts = uses.map((u) => readFileSync(join(dir, u), 'utf8')).join('\n');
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
  if (!best && !short) {
    try {
      const r = raced(text, file) ? raceTry(text, file, mods, { seed: 1, drives: 60 }) : solve(text, { file, mods, scripts, maxStates: 3000 });
      if (r.ok && r.tick >= SHORT) best = { input: r.input, ticks: r.tick, from: 'solve' }; else if (r.ok) short = true;
    } catch { /* nothing to solve */ }
  }
  if (!best && short) return { from: '', why: 'short' };
  const scene = sceneOf(text, file, mods, scripts, best?.input);
  return scene ? { scene, from: best?.from ?? 'none' } : { from: '', why: 'no hero' };
}

async function row(file: string, plays: number, seed: number): Promise<Row> {
  const t = performance.now();
  try {
    const o = await open(file);
    if (!o.scene) return { scene: file, from: o.from, why: o.why, ms: 0 };
    const { all, ...f } = feel(o.scene, plays, seed);
    // The way is a play that comes to the end. A hand that makes no mistake and does not get there says nothing of the game.
    if (o.scene.way && !f.won[0]) return { scene: file, from: o.from, why: 'lost its way', ticks: o.scene.way.ticks, ms: Math.round(performance.now() - t) };
    return { scene: file, from: o.from, ticks: o.scene.way?.ticks, hero: o.scene.hero, feel: f, ms: Math.round(performance.now() - t) };
  } catch (e) { return { scene: file, from: '', why: `error ${(e as Error).message.split('\n')[0]}`, ms: Math.round(performance.now() - t) }; }
}

export async function rows(files: string[], plays: number, seed: number, threads = 4, told?: (r: Row) => void): Promise<Row[]> {
  const out: Row[] = [];
  let next = 0;
  // A thread for each scene: what a game's scripts define would be there still for the next.
  const one = (i: number): Promise<void> => new Promise((ok, no) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: 'feel' });
    w.on('message', ({ r }: { r: Row }) => { out[i] = r; told?.(r); void w.terminate(); ok(); });
    w.on('error', no);
    w.postMessage({ i, file: files[i], plays, seed });
  });
  await Promise.all(Array.from({ length: Math.min(threads, files.length) }, async () => { while (next < files.length) await one(next++); }));
  return out;
}

const n = (x: number | undefined): string => (x === undefined || Number.isNaN(x) ? '-' : x.toFixed(2));
export const line = (r: Row): string => (r.feel ? `${r.scene} from=${r.from} ticks=${r.ticks ?? '-'} hero=${r.hero} empty=${n(r.feel.empty.share)} [${r.feel.empty.spans.map((s) => `${s.from}-${s.to}`).join(' ') ?? ''}] far=${r.feel.far.map(n).join('/')} won=${r.feel.won.map((w, i) => `${w}/${r.feel!.plays[i]}`).join(' ')} gap=${n(r.feel.gap)} spot=${n(r.feel.spot)}@${r.feel.spotAt} rise=${n(r.feel.rise)} stuck=${r.feel.stuck} lost=${r.feel.parts.map((p) => `${p.lost}/${p.came}`).join(' ')} ${r.ms}ms` : `${r.scene} not measured: ${r.why}`);

if (workerData === 'feel') parentPort!.on('message', async (j: { i: number; file: string; plays: number; seed: number }) => parentPort!.postMessage({ i: j.i, r: await row(j.file, j.plays, j.seed) }));
else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), flag = (k: string, d: string): string => (args.includes(k) ? args.splice(args.indexOf(k), 2)[1] : d);
  const plays = +flag('--plays', '40'), seed = +flag('--seed', '1'), json = flag('--json', ''), r = await rows(args, plays, seed, 4, (x) => console.log(line(x)));
  if (json) writeFileSync(json, `${JSON.stringify(r.map(({ ms, ...x }) => x), null, 1)}\n`);
}
