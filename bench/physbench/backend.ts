// Physics backend choice experiment (docs/EXP-PHYSBACKEND-2026-12-18.ko.md): Kiln's rigid physics today vs
// Rapier 2D (deterministic build) vs Box2D v3 (WASM, 1 and 4 threads; native C as a reference row only), on six
// scenes of SCENES.md. Every run is a fresh process of the existing harnesses (kiln.ts, rapier.ts, box2d-wasm.ts,
// .deps/box2d_bench); this file only schedules them and reduces their per-step times to p95.
//
//   node bench/physbench/backend.ts run [--repeats 5] [--out FILE] [--engines a,b] [--cases a,b] [--base DIR]  (kiln-base: DIR's Kiln)
//        [--prev DIR]  (kiln-prev-box2d, kiln-prev-box2d-t4: DIR's Kiln on its box2d backend, the start of a box2d change)
//   node bench/physbench/backend.ts report FILE.jsonl            markdown report on stdout
//   node bench/physbench/backend.ts gate [--out FILE] [--timeout S]  one run per (candidate, case): hashes only (CI, every OS);
//        a run that has not exited in S seconds (default 180) is killed, reported with its last tick, and the gate exits 1
//   node bench/physbench/backend.ts compare FILE.json...          exit 1 unless every file has the same hashes
//   node bench/physbench/backend.ts layer [--repeats 3] [--out FILE]  Kiln's tick split: Rapier 3D solver vs Kiln's own layer
//   node bench/physbench/backend.ts layerreport LAYER.jsonl RUN.jsonl  the layer's p95 against the 10x budget (Kiln p95 / 10)
//
// p95 = nearest-rank 95th percentile of the timed step times of one process (first step untimed, as SCENES.md).
// Reported value = median over repeats of the per-process p95.
import { spawnSync, execSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { runChild, stderrTail, timeoutLine } from './child.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const NODE = process.execPath;
const argv = process.argv.slice(2);
const mode = argv[0];
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };

export interface Case { id: string; scene: string; base?: number; envs?: number; steps?: number; kilnTarget?: number }
// The six scenes fixed in the ledger before any measurement (section 1).
export const CASES: Case[] = [
  { id: 'pyramid', scene: 'large_pyramid', base: 100 },
  { id: 'many_pyramids', scene: 'many_pyramids' },
  { id: 'smash', scene: 'smash' },
  { id: 'spinner', scene: 'spinner' },
  { id: 'tumbler', scene: 'tumbler' },
  { id: 'small-e100', scene: 'small', envs: 100, steps: 100 },
];
const caseArgs = (c: Case) => [
  '--scene', c.scene,
  ...(c.base !== undefined ? ['--base', String(c.base)] : []),
  ...(c.envs !== undefined ? ['--envs', String(c.envs)] : []),
  ...(c.steps !== undefined ? ['--steps', String(c.steps)] : []),
  '--json',
];

interface Engine { name: string; candidate: boolean; threads: number; cmd(c: Case): [string, string[]] }
const NATIVE = join(HERE, '.deps/box2d_bench');
const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : '';
const PREV = process.argv.includes('--prev') ? process.argv[process.argv.indexOf('--prev') + 1] : '';
const ENGINES: Engine[] = [
  { name: 'kiln', candidate: false, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c)]] },
  { name: 'rapier-det', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'rapier.ts'), ...caseArgs(c), '--det']] },
  { name: 'box2d-wasm-t1', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'box2d-wasm.ts'), ...caseArgs(c), '--threads', '1']] },
  { name: 'box2d-wasm-t4', candidate: true, threads: 4, cmd: (c) => [NODE, [join(HERE, 'box2d-wasm.ts'), ...caseArgs(c), '--threads', '4']] },
  { name: 'box2d-native', candidate: false, threads: 1, cmd: (c) => [NATIVE, caseArgs(c)] },
  // The new pipeline (docs/EXP-PHYSPIPE-2026-12-18.ko.md): Kiln's whole tick on the box2d backend and the 2D mirror.
  { name: 'kiln-box2d', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--backend', 'box2d']] },
  { name: 'kiln-box2d-t4', candidate: true, threads: 4, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--backend', 'box2d', '--threads', '4']] },
  // The default since 2026-12-19 (docs/BOX2D-DEFAULT-2026-12-19.ko.md): the scene with no backend named, which runs on box2d;
  // -compat: the build a page that is not cross-origin isolated runs.
  { name: 'kiln-default', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--backend', 'default']] },
  { name: 'kiln-default-t4', candidate: true, threads: 4, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--backend', 'default', '--threads', '4']] },
  { name: 'kiln-default-compat', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--backend', 'default', '--build', 'compat']] },
  // Kiln as it was before (a checkout of the commit compared with, named by --base DIR): the baseline of a before/after run.
  { name: 'kiln-base', candidate: false, threads: 1, cmd: (c) => [NODE, [join(BASE, 'bench/physbench/kiln.ts'), ...caseArgs(c)]] },
  { name: 'kiln-prev-box2d', candidate: false, threads: 1, cmd: (c) => [NODE, [join(PREV, 'bench/physbench/kiln.ts'), ...caseArgs(c), '--backend', 'box2d']] },
  { name: 'kiln-prev-box2d-t4', candidate: false, threads: 4, cmd: (c) => [NODE, [join(PREV, 'bench/physbench/kiln.ts'), ...caseArgs(c), '--backend', 'box2d', '--threads', '4']] },
];

export function pct(xs: number[], p: number) {
  const a = xs.slice().sort((x, y) => x - y);
  return a[Math.max(0, Math.ceil(p * a.length) - 1)];
}
const median = (xs: number[]) => pct(xs, 0.5);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
function sh(cmd: string) { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } }

function once(e: Engine, c: Case, timeoutMs = 0) {
  const [bin, args] = e.cmd(c);
  const r = runChild(bin, args, timeoutMs);
  const line = r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop();
  if (r.timedOut) return { engine: e.name, case: c.id, ok: false, status: r.status, timedOut: true, why: timeoutLine(`${e.name}/${c.id}`, e.threads, r, timeoutMs), err: stderrTail(r), wallS: r.wallS };
  if (r.status !== 0 || !line) return { engine: e.name, case: c.id, ok: false, status: r.status, err: stderrTail(r), wallS: r.wallS };
  const o = JSON.parse(line);
  const steps: number[] = o.stepMs;
  return {
    engine: e.name, case: c.id, ok: true, threads: e.threads, bodies: o.bodies, steps: o.steps, warm: o.warm, hash: o.hash,
    kilnHash: o.kilnHash, p95: r3(pct(steps, 0.95)), p50: r3(median(steps)), mean: r3(steps.reduce((s, x) => s + x, 0) / steps.length),
    max: r3(Math.max(...steps)), wallS: r.wallS,
  };
}

function machine() {
  return {
    type: 'machine', date: new Date().toISOString(), kilnSha: sh(`git -C ${JSON.stringify(HERE)} rev-parse --short HEAD`),
    cpu: os.cpus()[0]?.model, cores: os.cpus().length, os: `${os.type()} ${os.release()} ${os.arch()}`, platform: process.platform,
    node: process.version, load1: os.loadavg()[0],
  };
}

const pick = <T extends { id?: string; name?: string }>(xs: T[], key: string | undefined, f: (x: T) => string) =>
  key ? xs.filter((x) => key.split(',').includes(f(x))) : xs;

if (mode === 'run') {
  const repeats = Number(opt('--repeats') ?? 5);
  const out = opt('--out') ?? join(HERE, 'results', `backend-${new Date().toISOString().slice(0, 10)}.jsonl`);
  const engines = pick(ENGINES, opt('--engines'), (e) => e.name).filter((e) => (e.name !== 'box2d-native' || existsSync(NATIVE)) && (e.name !== 'kiln-base' || BASE) && (!e.name.startsWith('kiln-prev') || PREV));
  const cases = pick(CASES, opt('--cases'), (c) => c.id);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ ...machine(), repeats, engines: engines.map((e) => e.name), cases }) + '\n');
  // repeat -> case -> engine, so slow drift on a shared machine falls on every engine alike
  for (let rep = 0; rep < repeats; rep++) for (const c of cases) for (const e of engines) {
    const r = { type: 'run', repeat: rep, ...once(e, c), load1: os.loadavg()[0] };
    appendFileSync(out, JSON.stringify(r) + '\n');
    console.error(`[${new Date().toISOString().slice(11, 19)}] rep ${rep} ${c.id} ${e.name}: ${r.ok ? `p95 ${(r as any).p95} ms` : `FAILED ${(r as any).status}`}`);
  }
  console.error(`wrote ${out}`);
} else if (mode === 'gate') {
  const out = opt('--out') ?? join(HERE, 'results', `gate-${process.platform}.json`);
  const timeoutMs = Number(opt('--timeout') ?? 180) * 1000;
  const res: Record<string, string> = {};
  const stuck: string[] = [];
  for (const c of CASES) for (const e of pick(ENGINES, opt('--engines'), (x) => x.name).filter((x) => x.candidate)) {
    const r = once(e, c, timeoutMs);
    if ((r as any).timedOut) {
      // Not retried: a run that sticks is the finding. The rest of the gate still runs, then it exits 1.
      stuck.push((r as any).why);
      res[`${e.name}/${c.id}`] = (r as any).why;
      console.error(`${(r as any).why}\n--- its stderr (tail) ---\n${(r as any).err}\n---`);
      continue;
    }
    res[`${e.name}/${c.id}`] = r.ok ? (r as any).hash : `FAILED ${(r as any).status}: ${(r as any).err?.slice(-300)}`;
    if (r.ok && (r as any).kilnHash) res[`${e.name}/${c.id}/kiln`] = (r as any).kilnHash; // Kiln's own fixed-point state hash
    console.error(`${e.name}/${c.id} ${res[`${e.name}/${c.id}`]}`);
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ ...machine(), hashes: res }, null, 1) + '\n');
  if (stuck.length) { console.error(`gate: ${stuck.length} run(s) did not exit:\n${stuck.join('\n')}`); process.exit(1); }
} else if (mode === 'layer') {
  // What a Kiln tick costs outside the physics backend (syncing, fixed-point mirrors, src/flat.ts). A new backend
  // under Kiln keeps (most of) this, so it bounds the tick a backend swap alone can reach.
  const repeats = Number(opt('--repeats') ?? 3);
  const out = opt('--out') ?? join(HERE, 'results', `backend-layer-${new Date().toISOString().slice(0, 10)}.jsonl`);
  writeFileSync(out, JSON.stringify({ ...machine(), repeats, cases: CASES }) + '\n');
  for (let rep = 0; rep < repeats; rep++) for (const c of CASES) {
    const r = spawnSync(NODE, [join(HERE, 'kiln.ts'), ...caseArgs(c), '--solver-steps'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const o = JSON.parse(r.stdout.trim().split('\n').pop()!);
    const layer = o.stepMs.map((t: number, i: number) => t - o.solverStepMs[i]);
    const row = { type: 'layer', repeat: rep, case: c.id, tickP95: r3(pct(o.stepMs, 0.95)), solverP95: r3(pct(o.solverStepMs, 0.95)), layerP95: r3(pct(layer, 0.95)), layerP50: r3(median(layer)), layerMean: r3(layer.reduce((s: number, x: number) => s + x, 0) / layer.length) };
    appendFileSync(out, JSON.stringify(row) + '\n');
    console.error(JSON.stringify(row));
  }
} else if (mode === 'layerreport') {
  const L = readFileSync(argv[1], 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.type === 'layer');
  const R = readFileSync(argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.type === 'run' && r.ok);
  const fmt = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  console.log('| scene | Kiln tick p95 | Rapier 3D solver p95 | Kiln layer p95 | 10× budget (Kiln p95 / 10) | layer > budget |');
  console.log('|---|---:|---:|---:|---:|---|');
  for (const c of CASES) {
    const ls = L.filter((r) => r.case === c.id);
    const k = median(R.filter((r) => r.engine === 'kiln' && r.case === c.id).map((r) => r.p95));
    const lay = median(ls.map((r) => r.layerP95));
    console.log(`| ${c.id} | ${fmt(median(ls.map((r) => r.tickP95)))} | ${fmt(median(ls.map((r) => r.solverP95)))} | ${fmt(lay)} | ${fmt(k / 10)} | ${lay > k / 10 ? 'yes' : 'no'} |`);
  }
} else if (mode === 'compare') {
  const files = argv.slice(1).map((f) => ({ f, j: JSON.parse(readFileSync(f, 'utf8')) }));
  const keys = [...new Set(files.flatMap((x) => Object.keys(x.j.hashes)))].sort();
  let bad = 0;
  console.log(`| case | ${files.map((x) => x.j.platform).join(' | ')} | same |`);
  console.log(`|---|${files.map(() => '---').join('|')}|---|`);
  for (const k of keys) {
    const hs = files.map((x) => x.j.hashes[k] ?? 'missing');
    const same = hs.every((h) => h === hs[0]) && !hs[0].startsWith('FAILED') && hs[0] !== 'missing';
    if (!same) bad++;
    console.log(`| ${k} | ${hs.join(' | ')} | ${same ? 'yes' : '**NO**'} |`);
  }
  // 1 thread vs 4 threads (Box2D WASM, and Kiln on box2d) on every OS; the default (no backend named) is box2d, in either build
  const PAIRS = [['box2d-wasm-t1', 'box2d-wasm-t4'], ['kiln-box2d', 'kiln-box2d-t4'], ['kiln-default', 'kiln-default-t4'], ['kiln-default', 'kiln-default-compat'], ['kiln-box2d', 'kiln-default']];
  for (const x of files) for (const c of CASES) for (const [one, four] of PAIRS) {
    const a = x.j.hashes[`${one}/${c.id}`], b = x.j.hashes[`${four}/${c.id}`];
    if (a === undefined && b === undefined) continue;
    if (a !== b) { bad++; console.log(`${x.j.platform} ${c.id}: ${one} ${a} != ${four} ${b}`); }
  }
  console.log(bad ? `\n${bad} mismatches` : '\nall hashes equal across files, and t1 = t4');
  process.exit(bad ? 1 : 0);
} else if (mode === 'report') {
  const lines = readFileSync(argv[1], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const m = lines[0];
  const runs = lines.filter((l) => l.type === 'run');
  const engines: string[] = m.engines;
  // The reference: Kiln as it was (kiln-base) when the run has it, else the working tree's Kiln.
  const REF = engines.includes('kiln-base') ? 'kiln-base' : 'kiln';
  const cell = (e: string, c: string) => runs.filter((r) => r.engine === e && r.case === c);
  const p95 = (e: string, c: string) => { const rs = cell(e, c).filter((r) => r.ok); return rs.length ? median(rs.map((r) => r.p95)) : NaN; };
  const fmt = (x: number) => (Number.isNaN(x) ? '—' : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  const out: string[] = [];
  out.push(`Machine: ${m.cpu}, ${m.cores} cores, ${m.os}, Node ${m.node}, Kiln ${m.kilnSha}, ${m.date}. Repeats ${m.repeats}, each a fresh process.`, '');
  out.push('### p95 tick time (ms): median of per-process p95 [min–max]; (×) = Kiln p95 / this p95', '');
  out.push(`| scene | bodies | ${engines.join(' | ')} |`, `|---|---:|${engines.map(() => '---:').join('|')}|`);
  for (const c of m.cases as Case[]) {
    const k = p95(REF, c.id);
    const bodies = cell(engines[1] ?? 'kiln', c.id).find((r) => r.ok)?.bodies ?? '';
    out.push(`| ${c.id} | ${bodies} | ${engines.map((e) => {
      const rs = cell(e, c.id).filter((r) => r.ok).map((r) => r.p95);
      if (!rs.length) return '—';
      const v = median(rs);
      return `${fmt(v)} [${fmt(Math.min(...rs))}–${fmt(Math.max(...rs))}]${e === REF ? '' : ` (${(k / v).toFixed(1)}×)`}`;
    }).join(' | ')} |`);
  }
  out.push('', `### Win check: every scene ≥ 10× faster than ${REF} at p95 (1-thread value)`, '');
  out.push(`| engine | ${(m.cases as Case[]).map((c) => c.id).join(' | ')} | all ≥ 10× |`, `|---|${(m.cases as Case[]).map(() => '---:').join('|')}|---|`);
  for (const e of engines.filter((x) => x !== REF)) {
    const xs = (m.cases as Case[]).map((c) => p95(REF, c.id) / p95(e, c.id));
    out.push(`| ${e} | ${xs.map((x) => `${x.toFixed(1)}×`).join(' | ')} | ${xs.every((x) => x >= 10) ? 'yes' : 'no'} |`);
  }
  out.push('', '### Determinism on this machine: distinct final hashes over repeats (1 = all repeats equal)', '');
  out.push(`| scene | ${engines.join(' | ')} | wasm t1 = t4 |`, `|---|${engines.map(() => '---').join('|')}|---|`);
  for (const c of m.cases as Case[]) {
    const hs = (e: string) => [...new Set(cell(e, c.id).filter((r) => r.ok).map((r) => r.hash))];
    const t1 = hs('box2d-wasm-t1'), t4 = hs('box2d-wasm-t4');
    out.push(`| ${c.id} | ${engines.map((e) => { const h = hs(e); return h.length ? `${h.length} (${h[0].slice(0, 8)})` : '—'; }).join(' | ')} | ${t1.length === 1 && t4.length === 1 ? (t1[0] === t4[0] ? 'yes' : '**no**') : '—'} |`);
  }
  const failed = runs.filter((r) => !r.ok);
  if (failed.length) out.push('', `Failed runs: ${failed.map((r) => `${r.engine}/${r.case} rep ${r.repeat} (exit ${r.status})`).join(', ')}`);
  const loads = runs.map((r) => r.load1);
  out.push('', `Load average (1 min) during runs: median ${median(loads).toFixed(2)}, max ${Math.max(...loads).toFixed(2)}.`);
  console.log(out.join('\n'));
} else {
  console.error('usage: backend.ts run|report|gate|compare (see header)');
  process.exit(2);
}
