// A Kiln tick split into its stages, for the six scenes of the physics experiment
// (docs/EXP-PHYSBACKEND-2026-12-18.ko.md), one process per run. Each stage is a line in the
// efficiency audit's shape (scripts/audit.ts, kind 'tick'): start and end in ms from the start of
// the tick (means), ms its median per tick, p95, its share of the tick (mean over mean), tokens and usd 0.
//
//   node bench/physbench/stages.ts run --case pyramid [--backend rapier|box2d] [--steps S]   one run, lines on stdout
//   node bench/physbench/stages.ts all [--repeats 3] [--backend B] [--out FILE]              every case, fresh process each, shuffled order
//   node bench/physbench/stages.ts report FILE [FILE2]                                     median of runs per stage; with FILE2, before -> after
//
// Stages are the marks `step` makes for `profile` (src/sim.ts STAGES): input .. sync (bodies brought in line
// with the entities) .. index, move (fixed-point movers) .. feed (kinematic bodies, pushes) .. solver (the
// backend's step) .. read (the backend's result written back into the components) .. rules. With the Rapier
// backend in a 2D scene `solver` also holds src/flat.ts putting bodies back on the plane; it is split out
// here as `flatfix` (the backend's raw step is timed by wrapping it, as kiln.ts does). The tick itself is
// timed around `step`; what no mark covers (after the last) is `rest`.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const mode = argv[0];
const opt = (k: string): string | undefined => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };

export const CASES: Record<string, { scene: string; base?: number; envs?: number; steps?: number }> = {
  pyramid: { scene: 'large_pyramid', base: 100 },
  many_pyramids: { scene: 'many_pyramids' },
  smash: { scene: 'smash' },
  spinner: { scene: 'spinner' },
  tumbler: { scene: 'tumbler' },
  'small-e100': { scene: 'small', envs: 100, steps: 100 },
};

const pct = (xs: ArrayLike<number>, p: number): number => {
  const a = Array.from(xs).sort((x, y) => x - y);
  return a[Math.max(0, Math.ceil(p * a.length) - 1)];
};
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;

async function runOne(id: string, backendName: string): Promise<void> {
  const c = CASES[id];
  if (!c) throw new Error(`unknown case ${id}`);
  const { STAGES, probe, step } = await import('../../src/sim.ts');
  const { parseScene } = await import('../../src/scene.ts');
  const { loadBackend, freeLink } = await import('../../src/physics.ts');
  await import('../../src/round.ts');
  const { SCENES } = await import('./kiln-scenes.ts');
  const spec = SCENES[c.scene];
  const built = spec.build(c.base ?? spec.base ?? 0);
  const text = built.text.replace(/physics=rapier/, `physics=${backendName}`);
  await loadBackend(backendName);
  // The backend's raw step, timed (before src/flat.ts wraps the world, as kiln.ts times it).
  let raw = 0;
  const be = (await import(`../../backends/${backendName}/index.ts`)).default;
  const create = be.create.bind(be);
  be.create = (g: number[], dt: number) => {
    const w = create(g, dt), s = w.step.bind(w);
    w.step = (): void => { const t = performance.now(); s(); raw += performance.now() - t; };
    return w;
  };
  const envs = c.envs ?? 1, steps = c.steps ?? spec.steps, warm = 1;
  const worlds = Array.from({ length: envs }, () => parseScene(text).world);
  for (const w of worlds) step(w);
  const timed = steps - warm, NS = STAGES.length;
  const names = [...STAGES, 'flatfix', 'rest'];
  const dur = new Float64Array(timed * names.length), startAt = new Float64Array(names.length), endAt = new Float64Array(names.length);
  const tick = new Float64Array(timed);
  const idx = new Map(STAGES.map((s, i) => [s, i]));
  let t = 0, last = 0, t0 = 0;
  probe.at = (stage: string): void => {
    const now = performance.now(), i = idx.get(stage)!;
    dur[t * names.length + i] += now - last;
    startAt[i] += last - t0; endAt[i] += now - t0;
    last = now;
  };
  const si = idx.get('solver')!, row = names.length;
  for (t = 0; t < timed; t++) {
    let total = 0;
    for (const w of worlds) {
      const rawBefore = raw, solverBefore = dur[t * row + si];
      t0 = last = performance.now();
      step(w);
      const end = performance.now();
      dur[t * row + NS + 1] += end - last;
      total += end - t0;
      // The solver stage is the backend's raw step plus what wraps it (src/flat.ts putting bodies back on the plane).
      const fix = Math.max(0, dur[t * row + si] - solverBefore - (raw - rawBefore));
      dur[t * row + si] -= fix;
      dur[t * row + NS] += fix;
    }
    tick[t] = total;
  }
  probe.at = undefined;
  const lines: string[] = [];
  const meanTick = tick.reduce((a, b) => a + b, 0) / timed;
  // The slowest tenth of the ticks (those that set p95): each stage's mean over them is `slow`.
  const cut = pct(Array.from(tick), 0.9), slowTicks = Array.from({ length: timed }, (_, k) => k).filter((k) => tick[k] >= cut);
  for (let i = 0; i < names.length; i++) {
    const col = Array.from({ length: timed }, (_, k) => dur[k * names.length + i]);
    const mean = col.reduce((a, b) => a + b, 0) / timed;
    if (i < NS && mean === 0 && !startAt[i]) continue;
    lines.push(JSON.stringify({
      kind: 'tick', card: 'physpipe', case: id, backend: backendName, stage: names[i],
      start: r4(startAt[i] / (timed * envs)), end: r4(endAt[i] / (timed * envs)),
      ms: r4(pct(col, 0.5)), p95: r4(pct(col, 0.95)), mean: r4(mean), share: r4(mean / meanTick),
      slow: r4(slowTicks.reduce((a, k) => a + col[k], 0) / slowTicks.length),
      calls: 0, tokensIn: 0, tokensOut: 0, usd: 0,
    }));
  }
  lines.push(JSON.stringify({
    kind: 'tick', card: 'physpipe', case: id, backend: backendName, stage: 'TICK', start: 0, end: r4(meanTick),
    ms: r4(pct(tick, 0.5)), p95: r4(pct(tick, 0.95)), mean: r4(meanTick), share: 1,
    slow: r4(slowTicks.reduce((a, k) => a + tick[k], 0) / slowTicks.length), calls: 0, tokensIn: 0, tokensOut: 0, usd: 0,
  }));
  for (const w of worlds) if (w.link) freeLink(w);
  // --ticks: every timed tick's total and its three largest stages, to see what sets p95.
  if (process.argv.includes('--ticks')) for (let k = 0; k < timed; k++) {
    const top = names.map((nm, i) => [nm, dur[k * names.length + i]] as const).sort((a, b) => b[1] - a[1]).slice(0, 7);
    console.error(`tick ${k + 1} ${tick[k].toFixed(2)} ms: ${top.map(([nm, v]) => `${nm} ${v.toFixed(2)}`).join(', ')}`);
  }
  console.log(lines.join('\n'));
}

function report(files: string[]): void {
  const load = (f: string) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'tick');
  const sets = files.map(load);
  const med = (xs: number[]) => pct(xs, 0.5);
  const agg = (rows: any[]) => {
    const m = new Map<string, Map<string, any[]>>();
    for (const r of rows) {
      const byStage = m.get(r.case) ?? new Map();
      m.set(r.case, byStage);
      byStage.set(r.stage, [...(byStage.get(r.stage) ?? []), r]);
    }
    return m;
  };
  const [a, b] = sets.map(agg);
  for (const id of Object.keys(CASES)) {
    const sa = a.get(id);
    if (!sa) continue;
    const tickA = med(sa.get('TICK')!.map((r) => r.p95));
    const tickB = b?.get(id) ? med(b.get(id)!.get('TICK')!.map((r) => r.p95)) : NaN;
    console.log(`\n### ${id}: tick p95 ${tickA.toFixed(2)} ms (median of ${sa.get('TICK')!.length} runs)${b ? ` -> ${tickB.toFixed(2)} ms (${(tickA / tickB).toFixed(1)}x)` : ''}`);
    console.log(b ? '| stage | before ms (median) | before share | after ms | after share |' : '| stage | ms (median/tick) | p95 | share |');
    console.log(b ? '|---|---:|---:|---:|---:|' : '|---|---:|---:|---:|');
    const stages = [...new Set([...sa.keys(), ...(b?.get(id)?.keys() ?? [])])].filter((s) => s !== 'TICK');
    const shareA = (s: string) => sa.get(s) ? med(sa.get(s)!.map((r) => r.share)) : 0;
    stages.sort((x, y) => shareA(y) - shareA(x));
    for (const s of stages) {
      const ra = sa.get(s), rb = b?.get(id)?.get(s);
      const f = (rs: any[] | undefined, k: string) => rs ? med(rs.map((r) => r[k])).toFixed(3) : '-';
      const pc = (rs: any[] | undefined) => rs ? (100 * med(rs.map((r) => r.share))).toFixed(1) + '%' : '-';
      console.log(b ? `| ${s} | ${f(ra, 'ms')} | ${pc(ra)} | ${f(rb, 'ms')} | ${pc(rb)} |` : `| ${s} | ${f(ra, 'ms')} | ${f(ra, 'p95')} | ${pc(ra)} |`);
    }
  }
}

if (mode === 'run') {
  await runOne(opt('--case') ?? 'pyramid', opt('--backend') ?? 'rapier');
} else if (mode === 'all') {
  const repeats = +(opt('--repeats') ?? 3), backendName = opt('--backend') ?? 'rapier';
  const out = opt('--out') ?? join(HERE, 'results', `stages-${backendName}-${new Date().toISOString().slice(0, 10)}.jsonl`);
  writeFileSync(out, '');
  const only = opt('--cases')?.split(',') ?? Object.keys(CASES);
  for (let rep = 0; rep < repeats; rep++) {
    // A fixed shuffle per repeat (rotate), so no case always runs first.
    const order = only.map((_, i) => only[(i + rep) % only.length]);
    for (const id of order) {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'run', '--case', id, '--backend', backendName], { encoding: 'utf8', maxBuffer: 1 << 26 });
      if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
      const tagged = r.stdout.trim().split('\n').map((l) => JSON.stringify({ ...JSON.parse(l), repeat: rep })).join('\n');
      appendFileSync(out, tagged + '\n');
      const tick = JSON.parse(r.stdout.trim().split('\n').pop()!);
      console.error(`rep ${rep} ${id}: tick p95 ${tick.p95} ms`);
    }
  }
  console.error(`wrote ${out}`);
} else if (mode === 'report') {
  report(argv.slice(1));
} else {
  console.error('usage: stages.ts run|all|report ...');
  process.exit(2);
}
