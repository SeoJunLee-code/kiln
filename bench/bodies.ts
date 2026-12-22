// 10,000 rigid bodies at 60 Hz (IMPOSSIBLE.md): the scene of bench/physics.ts, N crates and balls dropped in four
// layers on a walled floor with four movers pacing through the pile, on the backends that came after its table.
//
//   node bench/bodies.ts                        box3d and box2d, 1,000 to 10,000 bodies, 1 and 4 threads, 5 runs each
//   node bench/bodies.ts --sizes 10000 --threads 4 --backends box3d --runs 9 --out FILE.jsonl
//   node bench/bodies.ts report FILE.jsonl ...  the table again; two files side by side: --against FILE2.jsonl
//
// Nothing to install for box3d and box2d (rapier: npm ci --prefix backends/rapier). Close other programs first.
//
// Every run is a new process, and the runs go round the cases in turn, so that a slow minute of the machine is
// shared by all of them. A run warms up for 60 ticks and times 240, as bench/physics.ts does. A tick is `step`: the
// whole of Kiln's tick and the backend's, nothing drawn. Of the 60 ticks left out, the first makes every body in the
// backend (`make`), and in the rest the pile falls and lands (`land`: the slowest of ticks 2 to 60). One loop of integer work is timed before and after every run (`loop`):
// where it differs between runs, the machine was not equally fast. Stages come from a second pass over the same
// scene in the same process (`probe.at`, the marks of `kiln profile`), and the two passes must end in the same state.
//
// box2d is 2D only, so its scene is the same recipe on a line instead of a floor: N crates and balls in four layers
// between two walls, four movers pacing along it. It is another scene, not a faster way to run the 3D one.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

export const MOVERS = 4, WARM = 60, TICKS = 240;
const MS = 1000 / 60;

/** `n` rigid bodies in four layers above a walled floor, and movers pacing along x under them. */
export function scene(n: number, backend = 'rapier'): string {
  let seed = 4242;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const side = Math.ceil(Math.sqrt(n / 4)), width = side * 1.25 + 2;
  const out = [`world hz=60 gravity=0,30 physics=${backend}`,
    `entity floor\n  pos 0 0 0\n  box ${width} 1 ${width}\n  solid`,
    `entity west\n  pos -1 -8 0\n  box 1 8 ${width}\n  solid`, `entity east\n  pos ${width} -8 0\n  box 1 8 ${width}\n  solid`,
    `entity north\n  pos 0 -8 -1\n  box ${width} 8 1\n  solid`, `entity south\n  pos 0 -8 ${width}\n  box ${width} 8 1\n  solid`];
  for (let i = 0; i < MOVERS; i++) {
    const z = ((i + 0.5) * width) / MOVERS;
    out.push(`entity mover${i}\n  pos ${1 + i} -1 ${z.toFixed(2)}\n  box 0.8 1 0.8\n  vel\n  body\n  pace x 0.5 ${(width - 1.5).toFixed(2)} 3`);
  }
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / (side * side)), cell = i % (side * side);
    const x = 1 + (cell % side) * 1.25 + rnd(20) / 100, z = 1 + Math.floor(cell / side) * 1.25 + rnd(20) / 100;
    out.push(`entity r${i}\n  pos ${x.toFixed(2)} ${(-2.5 - layer * 1.25).toFixed(2)} ${z.toFixed(2)}\n  box 0.8 0.8 0.8\n  rigid ${i % 3 === 0 ? 'ball' : 'box'}`);
  }
  return out.join('\n') + '\n';
}

/** The same recipe in 2D: four layers of `n / 4` between two walls, movers spread along the line. */
export function scene2(n: number, backend = 'box2d'): string {
  let seed = 4242;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const side = Math.ceil(n / 4), width = side * 1.25 + 2;
  const out = [`world hz=60 gravity=0,30 physics=${backend}`, `entity floor\n  pos 0 0\n  box ${width} 1\n  solid`,
    `entity west\n  pos -1 -8\n  box 1 8\n  solid`, `entity east\n  pos ${width} -8\n  box 1 8\n  solid`];
  for (let i = 0; i < MOVERS; i++) {
    const x = 1 + (i * (width - 4)) / MOVERS;
    out.push(`entity mover${i}\n  pos ${x.toFixed(2)} -1\n  box 0.8 1\n  vel\n  body\n  pace x 0.5 ${(width - 1.5).toFixed(2)} 3`);
  }
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / side), x = 1 + (i % side) * 1.25 + rnd(20) / 100;
    out.push(`entity r${i}\n  pos ${x.toFixed(2)} ${(-2.5 - layer * 1.25).toFixed(2)}\n  box 0.8 0.8\n  rigid ${i % 3 === 0 ? 'ball' : 'box'}`);
  }
  return out.join('\n') + '\n';
}

const pct = (xs: number[], p: number): number => { const a = xs.slice().sort((x, y) => x - y); return a[Math.max(0, Math.ceil(p * a.length) - 1)]; };
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

interface Row {
  backend: string; n: number; threads: number; run: number; hash: string; awake: number;
  p50: number; p95: number; max: number; make: number; land: number;
  /** Median and p95 of each stage over the timed ticks, in ms. */
  stages: Record<string, [number, number]>;
  loop: [number, number]; node: string; cpu: string; cores: number; when: string;
}

/** One case in this process: a clean pass, then one with a mark at every stage. */
async function one(backend: string, n: number, threads: number, run: number): Promise<Row> {
  const { parseScene } = await import('../src/scene.ts');
  const { hash, probe, step } = await import('../src/sim.ts');
  const { freeLink, loadBackend } = await import('../src/physics.ts');
  const { pace } = await import('./settle.ts');
  const text = (backend === 'box2d' ? scene2 : scene)(n, backend);
  await loadBackend(backend, 'bodies', text);
  pace();
  const before = pace();
  const w = parseScene(text).world, ticks: number[] = [];
  for (let i = 0; i < WARM + TICKS; i++) { const t = performance.now(); step(w); ticks.push(performance.now() - t); }
  const link = w.link as import('../src/physics.ts').Link, h = hash(w);
  let awake = 0;
  for (const [id, kind] of link.kinds) if (kind === 'dynamic' && !link.world.asleep(id)) awake++;
  freeLink(w);
  const after = pace();
  const timed = ticks.slice(WARM);

  const w2 = parseScene(text).world, seen: Record<string, number[]> = {};
  let last = 0, on = false;
  probe.at = (stage: string): void => { const t = performance.now(); if (on) (seen[stage] ??= []).push(t - last); last = performance.now(); };
  for (let i = 0; i < WARM + TICKS; i++) { on = i >= WARM; last = performance.now(); step(w2); }
  probe.at = undefined;
  if (hash(w2) !== h) throw new Error('timing the stages changed the result');
  freeLink(w2);
  const stages: Row['stages'] = {};
  for (const [k, xs] of Object.entries(seen)) stages[k] = [r3(pct(xs, 0.5)), r3(pct(xs, 0.95))];
  return {
    backend, n, threads, run, hash: h, awake, p50: r3(pct(timed, 0.5)), p95: r3(pct(timed, 0.95)), max: r3(Math.max(...timed)), make: r3(ticks[0]), land: r3(Math.max(...ticks.slice(1, WARM))),
    stages, loop: [r3(before), r3(after)], node: process.version, cpu: cpus()[0]?.model.trim() ?? '?', cores: availableParallelism(), when: new Date().toISOString(),
  };
}

const rowsOf = (file: string): Row[] => readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as Row);
const med = (xs: number[]): number => pct(xs, 0.5);

/** One line a case: the median over the runs of each run's p95, with the lowest and highest run beside it. */
export function table(rows: Row[], against?: Row[]): string {
  const key = (r: Row): string => `${r.backend} ${r.n} ${r.threads}`, by = new Map<string, Row[]>();
  for (const r of rows) by.set(key(r), [...(by.get(key(r)) ?? []), r]);
  const all = rows.flatMap((r) => r.loop);
  const out = [`${rows[0].cpu}, ${rows[0].cores} cores, Node ${rows[0].node}. The loop of integer work: ${Math.min(...all).toFixed(0)} to ${Math.max(...all).toFixed(0)} ms over all runs.`, '',
    `| Backend | Bodies | Threads | p95 ms (lowest to highest run) | median ms | worst tick | tick 1 (bodies made) | slowest of ticks 2 to 60 (falls, lands) | solver p95 | Kiln p95 | p95 within ${MS.toFixed(1)} ms | runs | awake at the end | hash |${against ? ' p95 before | change |' : ''}`,
    `|---|---|---|---|---|---|---|---|---|---|---|---|---|---|${against ? '---|---|' : ''}`];
  const cases = [...by.values()].sort((a, b) => a[0].backend.localeCompare(b[0].backend) || a[0].n - b[0].n || a[0].threads - b[0].threads);
  for (const rs of cases) {
    // (A row without `make` and `land` is from before they were told apart: a dash.)
    const r = rs[0], p95 = rs.map((x) => x.p95), of = (f: (x: Row) => number): string => med(rs.map(f))?.toFixed(2) ?? '-';
    const hashes = new Set(rows.filter((x) => x.backend === r.backend && x.n === r.n).map((x) => x.hash));
    const kiln = (x: Row): number => Object.entries(x.stages).reduce((s, [k, v]) => s + (k === 'solver' ? 0 : v[1]), 0);
    let line = `| ${r.backend} | ${r.n} | ${r.threads} | ${med(p95).toFixed(2)} (${Math.min(...p95).toFixed(2)} to ${Math.max(...p95).toFixed(2)}) | ${of((x) => x.p50)} | ${of((x) => x.max)} | ${of((x) => x.make)} | ${of((x) => x.land)} | ${of((x) => x.stages.solver?.[1] ?? 0)} | ${of(kiln)} | ${p95.filter((x) => x <= MS).length} of ${rs.length} | ${rs.length} | ${r.awake} | ${hashes.size === 1 ? r.hash : `DIFFER: ${[...hashes].join(' ')}`} |`;
    if (against) {
      const old = against.filter((x) => key(x) === key(r)).map((x) => x.p95);
      line += old.length ? ` ${med(old).toFixed(2)} (${Math.min(...old).toFixed(2)} to ${Math.max(...old).toFixed(2)}) | ${((med(p95) / med(old) - 1) * 100).toFixed(0)}% |` : ' - | - |';
    }
    out.push(line);
  }
  out.push('', '"Kiln p95" is the sum of the other stages\' own p95, an upper bound. Stages above 0.05 ms, median / p95 in ms:', '');
  for (const rs of cases) {
    const names = Object.keys(rs[0].stages).map((k) => [k, med(rs.map((x) => x.stages[k]?.[0] ?? 0)), med(rs.map((x) => x.stages[k]?.[1] ?? 0))] as const);
    out.push(`- ${key(rs[0])} threads: ${names.filter(([, , b]) => b > 0.05).sort((a, b) => b[2] - a[2]).map(([k, a, b]) => `${k} ${a.toFixed(2)} / ${b.toFixed(2)}`).join(', ')}`);
  }
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = (k: string): string | undefined => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  if (argv[0] === 'one') console.log(JSON.stringify(await one(argv[1], +argv[2], +argv[3], +argv[4])));
  else if (argv[0] === 'report') {
    const old = opt('--against'), files = argv.slice(1).filter((a, i, l) => a !== '--against' && l[i - 1] !== '--against');
    console.log(table(files.flatMap(rowsOf), old ? rowsOf(old) : undefined));
  } else {
    const list = (k: string, or: string): string[] => (opt(k) ?? or).split(',');
    const cases = list('--backends', 'box3d,box2d').flatMap((b) => list('--sizes', '1000,2000,5000,10000').flatMap((n) => (b === 'rapier' ? ['1'] : list('--threads', '1,4')).map((t) => [b, n, t])));
    const runs = +(opt('--runs') ?? 5), file = opt('--out') ?? 'bodies.jsonl', rows: Row[] = [];
    writeFileSync(file, '');
    for (let run = 1; run <= runs; run++) for (const [b, n, t] of cases) {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'one', b, n, t, `${run}`], { encoding: 'utf8', env: { ...process.env, KILN_PHYS_THREADS: t }, timeout: 600_000 });
      if (r.status !== 0) { console.error(`${b} ${n} ${t} threads, run ${run} failed: ${r.error?.message ?? r.stderr.trim()}`); continue; }
      const row = JSON.parse(r.stdout) as Row;
      rows.push(row);
      appendFileSync(file, JSON.stringify(row) + '\n');
      console.error(`run ${run}/${runs}  ${b} ${n} bodies, ${t} thread${t === '1' ? '' : 's'}: p95 ${row.p95.toFixed(2)} ms, median ${row.p50.toFixed(2)}`);
    }
    if (!rows.length) process.exit(1);
    console.log(table(rows));
    console.error(`every run: ${file}`);
  }
}
