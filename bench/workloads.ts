// W1 (docs/AMBITION-2026-12-08.ko.md): the engine as it is, under six kinds of work, measured the
// same way each time. Nothing here changes the engine; it is the baseline every later change is
// compared with. A workload is one or more scenes:
//   movement   drift                     things that only move
//   agents     agents                    many patrolling agents, none touching anything (background)
//   queries    coins, trig3d             triggers asked about what enters them (spatial queries)
//   collision  fall, floor3d, round      bodies that stop on, slide along and bounce off solids
//   dense      dense                     many bouncing bodies packed in a small walled arena
//   mixed      mixed                     a wide background of agents plus a dense active corner
//   world      sparse                    a world of scenery, a hundredth of it moving, a despawn every tick
// Every (scene, size) is run `--runs` times, each in a fresh process. A run reports the world's
// entity count, how many move (have `vel`), what the tick asked per tick (probe.n: index queries,
// trigger tests, pairs, solids), heap bytes per entity after building, bytes allocated per tick,
// and tick time over 60 chunks (median, P95, worst chunk). Runs of one (scene, size) must end on
// one hash; a second hash fails the run. The numbers are simulation only: no drawing, no input,
// no frame. A tick that fits 16.6 ms here says nothing about a game's frame rate.
//   node bench/workloads.ts [--sizes 10000,100000] [--only drift,dense] [--runs 5] [--ticks 300] [--json FILE] [--write]
// --write puts the table in bench/WORKLOADS.md. Numbers from a shared cloud machine are preliminary.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { GCProfiler } from 'node:v8';
import { parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { SCENES } from './scaling.ts';

const rng = (): ((n: number) => number) => {
  let seed = 4242;
  return (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
};

/** Agents that patrol: each walks to and fro along x or y between its own two ends. Nothing collides. */
function agents(n: number): World {
  const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 6), out = ['world hz=60'];
  for (let i = 0; i < n; i++) out.push(agent(`a${i}`, rnd(width - 12), rnd(width - 12), rnd));
  return parseScene(out.join('\n') + '\n').world;
}

function agent(name: string, x: number, y: number, rnd: (n: number) => number): string {
  const axis = rnd(2) ? 'x' : 'y', from = axis === 'x' ? x : y, speed = 1 + rnd(3);
  return `entity ${name}\n  pos ${x} ${y}\n  box 0.5 0.5\n  vel ${axis === 'x' ? speed : 0} ${axis === 'y' ? speed : 0}\n  pace ${axis} ${from} ${from + 4 + rnd(8)} ${speed}`;
}

/** Many round bodies bouncing in a walled arena about seven times as crowded as `round`, among pegs. */
function dense(n: number): World {
  const rnd = rng(), width = Math.ceil(Math.sqrt(n) * 1.5), out = ['world hz=60 gravity=0,30'];
  out.push(`entity floor\n  pos 0 ${width}\n  box ${width} 2\n  solid`, `entity left\n  pos -2 0\n  box 2 ${width + 2}\n  solid`, `entity right\n  pos ${width} 0\n  box 2 ${width + 2}\n  solid`);
  for (let i = 0; i < n / 10; i++) out.push(`entity p${i}\n  pos ${rnd(width - 2)} ${4 + rnd(Math.max(1, width - 6))}\n  box 1 1\n  round\n  solid`);
  for (let i = 0; i < n; i++) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(width - 2)}.${rnd(9)}\n  box 0.5 0.5\n  vel ${rnd(9) - 4} 0\n  round\n  bounce 0.6\n  body`);
  return parseScene(out.join('\n') + '\n').world;
}

/**
 * A world mostly at rest from the player's point of view: nine tenths of it are agents patrolling a
 * wide plain far from the player, one tenth are bodies falling and sliding in a small corner with
 * pegs and triggers that look for them. What a game with a living background and a busy place
 * around the player asks of the engine today, when everything is simulated at full rate.
 */
function mixed(n: number): World {
  const rnd = rng(), active = Math.max(10, Math.floor(n / 10)), corner = Math.ceil(Math.sqrt(active) * 3);
  const plain = Math.ceil(Math.sqrt(n - active) * 6), out = ['world hz=60 gravity=0,30'];
  out.push(`entity floor\n  pos 0 ${corner}\n  box ${corner} 2\n  solid`);
  for (let i = 0; i < active / 10; i++) out.push(`entity p${i}\n  pos ${rnd(corner - 2)} ${4 + rnd(Math.max(1, corner - 6))}\n  box 1 1\n  solid`);
  for (let i = 0; i < active / 20; i++) out.push(`entity t${i}\n  pos ${rnd(corner - 1)} ${corner - 1}\n  box 1 1\n  trigger #near hit`);
  for (let i = 0; i < active; i++) out.push(`entity m${i}\n  pos ${rnd(corner - 1)}.${rnd(9)} ${rnd(corner - 2)}.${rnd(9)}\n  box 0.6 0.6\n  vel ${rnd(5) - 2} 0\n  body\n  tag near`);
  // The plain lies to the right of the corner, well apart from it. Its agents have no `body`, so gravity does not touch them.
  for (let i = 0; i < n - active; i++) out.push(agent(`a${i}`, corner + 50 + rnd(plain), -plain - 50 + rnd(plain), rnd));
  return parseScene(out.join('\n') + '\n').world;
}

/**
 * A world that is mostly scenery (W0, docs/W0-SCALE-2026-12-09.ko.md: active 1% of the world, and the world
 * size should not matter): a hundredth of it patrols, the rest stands (pos, box, a sprite: no vel), and a
 * hero runs along a line of coins, picking one up about every tick (each a despawn). What a game with a
 * large saved world and a small busy part asks when things come and go every tick.
 */
function sparse(n: number): World {
  const rnd = rng(), active = Math.max(10, Math.floor(n / 100)), width = Math.ceil(Math.sqrt(n) * 6), out = ['world hz=60'];
  out.push('entity hero\n  pos 0 -20\n  box 0.5 0.5\n  vel 6 0');
  for (let i = 0; i < 400; i++) out.push(`entity c${i}\n  pos ${(1 + i / 10).toFixed(1)} -20\n  box 0.05 0.5\n  trigger hero got despawn-self`);
  for (let i = 0; i < active; i++) out.push(agent(`a${i}`, rnd(width - 12), rnd(width - 12), rnd));
  for (let i = 0; i < n - active; i++) out.push(`entity s${i}\n  pos ${rnd(width)}.${rnd(9)} ${rnd(width)}.${rnd(9)}\n  box 1 1\n  sprite glyph=t color=green`);
  return parseScene(out.join('\n') + '\n').world;
}

export const WORKLOADS: Record<string, string[]> = {
  movement: ['drift'],
  agents: ['agents'],
  queries: ['coins', 'trig3d'],
  collision: ['fall', 'floor3d', 'round'],
  dense: ['dense'],
  mixed: ['mixed'],
  world: ['sparse'],
};

export const MAKE: Record<string, (n: number) => World> = { ...SCENES, agents, dense, mixed, sparse };

export interface Run {
  scene: string; n: number; entities: number; moving: number;
  perTick: Record<string, number>; heapPerEntity: number; allocPerTick: number;
  median: number; p95: number; worst: number; hash: string;
}

const COUNTS = ['queries', 'triggers', 'pairs', 'solids', 'moved', 'rebuilt'] as const;

const pick = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];

/** One run in this process: build, warm, count one stretch, time 60 chunks, then allocation untimed. */
export function runOne(scene: string, n: number, ticks: number): Run {
  const gcNow = (globalThis as { gc?: () => void }).gc;
  gcNow?.();
  const before = process.memoryUsage().heapUsed;
  const w = MAKE[scene](n);
  gcNow?.();
  const heapPerEntity = Math.round((process.memoryUsage().heapUsed - before) / Math.max(1, w.ids.size));
  for (let i = 0; i < 120; i++) step(w);
  for (const k of COUNTS) probe.n[k] = 0;
  const counted = 60;
  for (let i = 0; i < counted; i++) step(w);
  const perTick: Record<string, number> = {};
  for (const k of COUNTS) perTick[k] = Math.round((probe.n[k] / counted) * 10) / 10;
  const chunk = Math.max(1, Math.round(ticks / 60)), ms: number[] = [];
  for (let c = 0; c < 60; c++) {
    const t0 = performance.now();
    for (let i = 0; i < chunk; i++) step(w);
    ms.push((performance.now() - t0) / chunk);
  }
  // Allocation: heap growth plus what the collector freed meanwhile, as `profile` measures it.
  const gc = new GCProfiler(), at = 30;
  let freed = 0;
  gc.start();
  const h0 = process.memoryUsage().heapUsed;
  for (let i = 0; i < at; i++) step(w);
  const h1 = process.memoryUsage().heapUsed;
  for (const s of gc.stop().statistics) freed += s.beforeGC.heapStatistics.usedHeapSize - s.afterGC.heapStatistics.usedHeapSize;
  return {
    scene, n, entities: w.ids.size, moving: w.comps.get('vel')?.size ?? 0, perTick, heapPerEntity,
    allocPerTick: Math.round((h1 - h0 + freed) / at), median: pick(ms, 0.5), p95: pick(ms, 0.95), worst: Math.max(...ms), hash: hash(w),
  };
}

const FLAGS = ['--expose-gc', '--min-semi-space-size=128', '--max-semi-space-size=128'];

/** `runs` fresh processes of one (scene, n). */
export function runFresh(scene: string, n: number, runs: number, ticks: number): Run[] {
  const out: Run[] = [];
  for (let r = 0; r < runs; r++) {
    const p = spawnSync(process.execPath, [...FLAGS, fileURLToPath(import.meta.url), '--one', scene, String(n), String(ticks)], { encoding: 'utf8', maxBuffer: 1 << 24 });
    if (p.status !== 0) throw new Error(`${scene} ${n}: ${p.stderr.trim().split('\n').slice(-3).join(' ')}`);
    out.push(JSON.parse(p.stdout.trim().split('\n').pop()!));
  }
  return out;
}

const f = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));

export function row(work: string, runs: Run[]): string {
  const r = runs[0], hashes = [...new Set(runs.map((x) => x.hash))];
  const med = pick(runs.map((x) => x.median), 0.5), p95 = pick(runs.map((x) => x.p95), 0.5), worst = Math.max(...runs.map((x) => x.worst));
  const spread = Math.max(...runs.map((x) => x.median)) - Math.min(...runs.map((x) => x.median));
  const asked = COUNTS.filter((k) => r.perTick[k]).map((k) => `${k} ${r.perTick[k]}`).join(', ') || '-';
  return `| ${work} | ${r.scene} | ${r.entities} | ${r.moving} | ${asked} | ${r.heapPerEntity} | ${pick(runs.map((x) => x.allocPerTick), 0.5)} | ${f(med)} | ${f(p95)} | ${f(worst)} | ${f(spread)} | ${runs.length} | ${hashes.length === 1 ? hashes[0] : `DIFFERS ${hashes.join(' ')}`} |`;
}

export const HEAD = '| workload | scene | entities | moving | asked per tick | heap bytes per entity | bytes allocated per tick | ms per tick, median | P95 | worst chunk | spread of run medians | runs | hash |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv, opt = (k: string): string | undefined => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  if (a[2] === '--one') {
    console.log(JSON.stringify(runOne(a[3], Number(a[4]), Number(a[5]))));
  } else {
    const sizes = (opt('--sizes') ?? '10000,100000').split(',').map(Number), runs = Number(opt('--runs') ?? 5), ticks = Number(opt('--ticks') ?? 300);
    const only = opt('--only')?.split(','), rows: string[] = [], all: Run[] = [];
    let differs = false;
    console.log(HEAD);
    for (const [work, scenes] of Object.entries(WORKLOADS)) for (const scene of scenes) {
      if (only && !only.includes(scene) && !only.includes(work)) continue;
      for (const n of sizes) {
        const rs = runFresh(scene, n, runs, ticks);
        all.push(...rs);
        const line = row(work, rs);
        if (line.includes('DIFFERS')) differs = true;
        console.log(line);
        rows.push(line);
      }
    }
    if (opt('--json')) writeFileSync(opt('--json')!, JSON.stringify(all, null, 1));
    if (a.includes('--write')) writeFileSync(new URL('WORKLOADS.md', import.meta.url), `# Six workloads (W1)

Generated by \`node bench/workloads.ts --sizes ${sizes.join(',')} --runs ${runs} --ticks ${ticks} --write\`.
Node ${process.version.split('.')[0]}, ${cpus()[0]?.model.trim() ?? 'a machine that does not say what it is'}, ${cpus().length} cores seen, one thread used, no rendering.
**Preliminary** unless this line names the reference PC of \`bench/PROTOCOL.md\`: a shared machine's
times move by tens of percent between runs (\`bench/ab.ts\` measured ±2% on medians only with
alternating runs pinned to one core). Each run is a fresh process; the times are the median over
runs of each run's median (and P95) of 60 chunks; "worst chunk" is the slowest chunk of any run.
"moving" counts entities with \`vel\`; "asked per tick" is what the tick asked of the index
(\`queries\`), of triggers (\`triggers\`), pairs that met, solids indexed and moved, index rebuilds.
Simulation only: a tick under 16.6 ms here is not a frame rate.

${HEAD}
${rows.join('\n')}
`);
    if (differs) { console.error('a scene ended on more than one hash across runs'); process.exit(1); }
  }
}
