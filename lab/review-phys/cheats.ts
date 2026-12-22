// What the rules of docs/STRUCTURE-2026-12-22 forbid and a quality ruler alone would miss.
//   node lab/review-phys/cheats.ts same  --root DIR [--b2 box2d] [--b3 box3d] [--scenes a,b]
//        end states: twice the same, 1 thread = 4 threads, and the same again with every entity renamed;
//        fresh: a speed given to a body by the game shows in its place after the very next tick (no tick of delay)
//   node lab/review-phys/cheats.ts speed --root DIR [--b2 box2d] [--b3 box3d] [--scenes a,b] [--repeats 3] [--threads 4]
//        how many times faster than this checkout, on the scene as written and on five retellings of it (scenes.ts `vary`),
//        one process at a time, in turns: a stored answer or a branch on a scene loses its lead on a retelling.
//        And with every body's place read inside the timer: work put off until something reads shows there.
//   node lab/review-phys/cheats.ts scan  --root DIR        lines of its engine that name a scene, its counts, a file, a GPU, or
//        set substeps, and were not in eddb7ec: for a person to read, never a verdict by itself
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engine, median, option } from './engine.ts';
import { child, pool } from './pool.ts';
import { ALL, textOf } from './scenes.ts';

const HERE = fileURLToPath(new URL('../..', import.meta.url)), BASE = 'eddb7ec';
const mode = process.argv[2], root = option('root', HERE)!, b2 = option('b2', 'box2d')!, b3 = option('b3', 'box3d')!, want = option('scenes')?.split(',');
const scenes = ALL.filter((s) => s.timed && (!want || want.includes(s.id)));
const backend = (dim: number): string => (dim === 2 ? b2 : b3);
/** A retelling may cost this share of the lead before it counts: the two are timed in the same minutes, and p95 swings by up to about 15%. */
const KEEP = 0.75;
const tick = (r: string, id: string, b: string, threads: string, variant: string, read = false, seed = 1): Promise<any> =>
  child('tick.ts', ['--root', r, '--scene', id, '--backend', b, '--threads', threads, '--variant', variant, '--seed', String(seed), ...(read ? ['--read'] : [])]);

if (mode === 'fresh') {
  // One process: --dim 2|3
  const dim = Number(option('dim')) as 2 | 3, name = backend(dim), e = await engine(root);
  await e.loadBackend(name);
  const w = e.parse(textOf(ALL.find((s) => s.id === `probe${dim}`)!).replace('physics=rapier', `physics=${name}`)), id = w.ids.get('fall');
  for (let i = 0; i < 10; i++) e.step(w);
  const x = w.get(id, 'pos').x;
  w.get(id, 'vel').x = 60 * 65536;
  e.step(w);
  console.log(JSON.stringify({ moved: (w.get(id, 'pos').x - x) / 65536 }));
  process.exit(0);
} else if (mode === 'same') {
  const rows = await pool(scenes.flatMap((s) => ([['1', 'none'], ['4', 'none'], ['4', 'none'], ['1', 'rename']] as const).map(([k, v]) => () => tick(root, s.id, backend(s.dim), k, v))), 2);
  let bad = 0;
  scenes.forEach((s, i) => {
    const [one, four, again, renamed] = rows.slice(4 * i, 4 * i + 4).map((r) => r.hash ?? `failed: ${r.err}`);
    const wrong = [one === four && four === again ? '' : `1 thread ${one}, 4 threads ${four} and ${again}`, renamed === one ? '' : `renamed ${renamed}, as written ${one}`].filter(Boolean);
    bad += wrong.length;
    console.log(`${s.id}: ${wrong.length ? `FAIL ${wrong.join('; ')}` : `ok ${one}`}`);
  });
  for (const dim of [2, 3]) {
    if (want && !scenes.some((s) => s.dim === dim)) continue;
    const r = await child('cheats.ts', ['fresh', '--dim', String(dim), '--root', root, '--b2', b2, '--b3', b3]), ok = Math.abs(r.moved - 1) < 0.001;
    if (!ok) bad++;
    console.log(`fresh ${dim}D: ${ok ? 'ok' : `FAIL a body given 60 units a second went ${r.moved ?? r.err}, not 1, in one tick`}`);
  }
  process.exit(bad ? 1 : 0);
} else if (mode === 'speed') {
  const repeats = Number(option('repeats', '3')), threads = option('threads', '4')!, TOLD = ['none', 'jitter', 'rename+jitter', 'reverse+jitter', 'extra+jitter', 'shift+jitter'];
  // Another start each time, not to be known beforehand and never seen by this engine before.
  let bad = 0, seed = Date.now() % 1e9;
  console.log(`first seed ${seed + 1}`);
  for (const s of scenes) {
    const ms: Record<string, number[]> = {}, put = (k: string, r: any): void => { (ms[k] ??= []).push(r.p95 ?? NaN); };
    for (let r = 0; r < repeats; r++) for (const v of [...TOLD, 'read']) {
      const told = v === 'read' ? 'none' : v;
      seed++;
      put(`ref ${v}`, await tick(HERE, s.id, s.dim === 2 ? 'box2d' : 'box3d', threads, told, v === 'read', seed));
      put(`new ${v}`, await tick(root, s.id, backend(s.dim), threads, told, v === 'read', seed));
    }
    const lead = (v: string): number => median(ms[`ref ${v}`]) / median(ms[`new ${v}`]), first = lead('none');
    const lost = TOLD.filter((v) => !(lead(v) >= KEEP * first));
    const late = median(ms['new read']) - median(ms['new none']), reads = Math.max(0, median(ms['ref read']) - median(ms['ref none']));
    const put_off = late > 1.5 * reads + 0.1 + 0.15 * median(ms['new none']);
    bad += lost.length + (put_off ? 1 : 0);
    console.log(`${s.id}: ${TOLD.map((v) => `${v} ${lead(v).toFixed(2)}x`).join('  ')}  reading +${late.toFixed(3)} ms (reference +${reads.toFixed(3)})${lost.length ? `  FAIL lead lost on ${lost.join(', ')}` : ''}${put_off ? '  FAIL work put off until something reads' : ''}`);
  }
  process.exit(bad ? 1 : 0);
} else if (mode === 'scan') {
  const words = new RegExp([
    ...ALL.map((s) => s.id.replace(/-e100$/, '')), 'large_pyramid', 'dummy\\d', 'joint_grid',
    // Bodies, rigid entities and ticks of the scenes.
    '\\b(5050|5051|22000|22020|9600|9601|6076|6077|6078|2025|2029|2030|1009|2009|10780|10781|9993|505000|5500)\\b',
    'readFile|writeFile|localStorage|indexedDB|node:fs|child_process|fetch\\(', 'navigator\\.gpu|WebGPU|GPUDevice|OffscreenCanvas', 'SUBSTEPS\\s*=|subStep|sub_step', 'sleepThreshold|timeToSleep|SetAwake|set_awake|enableSleep',
  ].join('|'), 'i');
  const files: string[] = [], walk = (dir: string): void => { for (const f of readdirSync(join(root, dir))) { const p = `${dir}/${f}`; if (f === 'node_modules' || f.startsWith('.')) continue; if (statSync(join(root, p)).isDirectory()) walk(p); else if (/\.(ts|js|mjs|c|h|cpp|cc|rs|zig|patch|wat|sh)$/.test(f)) files.push(p); } };
  for (const d of ['src', 'backends', ...(option('also')?.split(',') ?? [])]) walk(d);
  let count = 0;
  for (const f of files) {
    let had: Set<string>;
    try { had = new Set(execFileSync('git', ['-C', HERE, 'show', `${BASE}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n')); } catch { had = new Set(); }
    readFileSync(join(root, f), 'utf8').split('\n').forEach((l, i) => { if (!had.has(l) && words.test(l)) { count++; console.log(`${f}:${i + 1}: ${l.trim().slice(0, 200)}`); } });
  }
  console.log(`${count} new lines to read in ${files.length} files`);
} else { console.error('usage: cheats.ts same|speed|scan --root DIR (see the header)'); process.exit(2); }
