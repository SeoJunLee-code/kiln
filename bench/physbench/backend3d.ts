// 3D physics backend experiment (docs/EXP-PHYS3D-2026-12-19.ko.md): Rapier 3D deterministic (Kiln's backend today,
// the baseline) vs Box3D and Jolt compiled to WASM (build3d.sh), at 1 and 4 threads, on the four scenes of
// scenes3d.ts. Every run is a fresh process of phys3d.ts (or of a native reference driver); this file schedules them
// and reduces their per-step times to p95, as backend.ts does for the 2D experiment.
//
//   node bench/physbench/backend3d.ts run [--repeats 5] [--out FILE] [--engines a,b] [--cases a,b] [--native]
//   node bench/physbench/backend3d.ts report FILE.jsonl [--base kiln-rapier]  markdown report on stdout (ratios against --base)
//   node bench/physbench/backend3d.ts gate [--out FILE] [--timeout S] [--engines a,b] [--cases a,b]  hashes only, one run
//        per (engine, case) (CI, every OS); a run that has not exited in S seconds (default 180) is killed, reported
//        with its last tick, and the gate exits 1 (child.ts, as the 2D gate)
//   node bench/physbench/backend3d.ts compare FILE.json...        exit 1 unless every file has the same hashes and each
//                                                                 candidate's 1-thread and 4-thread hashes are equal
//
// p95 = nearest-rank 95th percentile of one process's timed steps (all but the first). Reported = median of the
// per-process p95 over repeats. Win (decided before measuring, §1 of the ledger): gate passed and the 1-thread p95 of
// every scene at least 10x below Rapier 3D's; differences under 15% (noise) do not count either way.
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

export const CASES3 = ['dummy1000', 'dummy2000', 'large_pyramid', 'many_pyramids'];
interface Engine { name: string; candidate: boolean; threads: number; native?: boolean; cmd(c: string): [string, string[]] }
const harness = (engine: string, threads: number) => (c: string): [string, string[]] =>
  [NODE, [join(HERE, 'phys3d.ts'), '--engine', engine, '--scene', c, '--threads', String(threads)]];
const SPEC = (c: string) => join(HERE, '.deps', `phys3d-${c}.bin`);
const native = (engine: string, substeps: number) => (c: string): [string, string[]] =>
  [join(HERE, '.deps', `phys3d-${engine}-native`), [SPEC(c), '1', String(substeps)]];
const ENGINES: Engine[] = [
  { name: 'rapier3d', candidate: false, threads: 1, cmd: harness('rapier3d', 1) },
  { name: 'box3d-t1', candidate: true, threads: 1, cmd: harness('box3d', 1) },
  { name: 'box3d-t4', candidate: true, threads: 4, cmd: harness('box3d', 4) },
  { name: 'jolt-t1', candidate: true, threads: 1, cmd: harness('jolt', 1) },
  { name: 'jolt-t4', candidate: true, threads: 4, cmd: harness('jolt', 4) },
  // Reference rows only: the same drivers compiled natively (Kiln ships WASM, so these are not candidates).
  { name: 'box3d-native', candidate: false, threads: 1, native: true, cmd: native('box3d', 4) },
  { name: 'jolt-native', candidate: false, threads: 1, native: true, cmd: native('jolt', 1) },
  { name: 'box3d-native-t4', candidate: false, threads: 4, native: true, cmd: (c) => { const [b, a] = native('box3d', 4)(c); a[1] = '4'; return [b, a]; } },
  // docs/EXP-TICK3D-2026-12-19.ko.md: Kiln's whole tick today (Rapier 3D + Kiln's layer) on the same four scenes as Kiln
  // scene texts (kiln-scenes.ts), the baseline of the "whole tick 10x" card.
  { name: 'kiln-rapier', candidate: false, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), '--scene', KILN_SCENE[c], '--json']] },
  // The candidate: Kiln's whole tick on the box3d backend (backends/box3d) and the 3D block mirror (src/rigid.ts `space`).
  { name: 'kiln-box3d-t1', candidate: true, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), '--scene', KILN_SCENE[c], '--json', '--backend', 'box3d', '--threads', '1']] },
  { name: 'kiln-box3d-t4', candidate: true, threads: 4, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), '--scene', KILN_SCENE[c], '--json', '--backend', 'box3d', '--threads', '4']] },
  // What a built 3D game runs (src/build.ts ships Box3D's compat build only, 2026-12-19): one thread, no shared memory.
  { name: 'kiln-box3d-compat', candidate: false, threads: 1, cmd: (c) => [NODE, [join(HERE, 'kiln.ts'), '--scene', KILN_SCENE[c], '--json', '--backend', 'box3d', '--build', 'compat']] },
];
const KILN_SCENE: Record<string, string> = { dummy1000: 'dummy1000', dummy2000: 'dummy2000', large_pyramid: 'large_pyramid3', many_pyramids: 'many_pyramids3' };

export function pct(xs: number[], p: number) {
  const a = xs.slice().sort((x, y) => x - y);
  return a[Math.max(0, Math.ceil(p * a.length) - 1)];
}
const median = (xs: number[]) => pct(xs, 0.5);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
function sh(cmd: string) { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } }

function once(e: Engine, c: string, timeoutMs = 0) {
  const [bin, args] = e.cmd(c);
  const r = runChild(bin, args, timeoutMs);
  const line = r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop();
  if (r.timedOut) return { engine: e.name, case: c, ok: false, status: r.status, timedOut: true, why: timeoutLine(`${e.name}/${c}`, e.threads, r, timeoutMs), err: stderrTail(r), wallS: r.wallS };
  if (r.status !== 0 || !line) return { engine: e.name, case: c, ok: false, status: r.status, err: stderrTail(r), wallS: r.wallS };
  const o = JSON.parse(line);
  const steps: number[] = o.stepMs;
  return {
    engine: e.name, case: c, ok: true, threads: e.threads, bodies: o.bodies, steps: o.steps, hash: o.hash, awake: o.awake, meanY: o.meanY,
    p95: r3(pct(steps, 0.95)), p50: r3(median(steps)), mean: r3(steps.reduce((s, x) => s + x, 0) / steps.length),
    max: r3(Math.max(...steps)), wallS: r.wallS,
  };
}

function machine() {
  return {
    host: os.hostname(), cpu: os.cpus()[0]?.model, cpus: os.cpus().length, platform: `${os.platform()} ${os.arch()}`,
    node: process.version, commit: sh('git rev-parse --short HEAD'), load: os.loadavg().map(r3),
  };
}

function writeSpecs(cases: string[]) {
  mkdirSync(join(HERE, '.deps'), { recursive: true });
  for (const c of cases) if (!existsSync(SPEC(c))) spawnSync(NODE, [join(HERE, 'phys3d.ts'), '--spec', c, SPEC(c)], { stdio: 'inherit' });
}

if (mode === 'run') {
  const repeats = Number(opt('--repeats') ?? 5);
  const out = opt('--out') ?? join(HERE, 'results', `phys3d-${new Date().toISOString().slice(0, 10)}.jsonl`);
  const want = opt('--engines')?.split(',');
  const cases = opt('--cases')?.split(',') ?? CASES3;
  const engines = ENGINES.filter((e) => (want ? want.includes(e.name) : !e.native || argv.includes('--native')));
  if (engines.some((e) => e.native)) writeSpecs(cases);
  appendFileSync(out, JSON.stringify({ kind: 'machine', at: new Date().toISOString(), ...machine() }) + '\n');
  // Interleaved (repeat -> scene -> engine) so a slow minute of the machine hits every engine alike.
  for (let r = 0; r < repeats; r++) for (const c of cases) for (const e of engines) {
    const res = { kind: 'run', repeat: r, at: new Date().toISOString(), load1: r3(os.loadavg()[0]), ...once(e, c) };
    appendFileSync(out, JSON.stringify(res) + '\n');
    process.stderr.write(`${r} ${c} ${e.name} ${res.ok ? `p95 ${(res as any).p95} ms ${(res as any).hash}` : `FAILED ${(res as any).err}`}\n`);
  }
  process.stderr.write(`wrote ${out}\n`);
} else if (mode === 'report') {
  const rows = readFileSync(argv[1], 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const runs = rows.filter((r) => r.kind === 'run');
  const m = rows.find((r) => r.kind === 'machine');
  const cases = CASES3.filter((c) => runs.some((r) => r.case === c));
  const names = ENGINES.map((e) => e.name).filter((n) => runs.some((r) => r.engine === n));
  const cell = (e: string, c: string) => {
    const xs = runs.filter((r) => r.engine === e && r.case === c && r.ok);
    if (!xs.length) return null;
    return { p95: median(xs.map((r) => r.p95)), lo: Math.min(...xs.map((r) => r.p95)), hi: Math.max(...xs.map((r) => r.p95)),
      n: xs.length, hashes: [...new Set(xs.map((r) => r.hash))], bodies: xs[0].bodies, meanY: xs[0].meanY };
  };
  const lines: string[] = [];
  lines.push(`# 3D backend p95 step (ms), median of ${Math.max(...runs.map((r) => r.repeat)) + 1} fresh processes`, '');
  lines.push(`machine: ${m?.cpu} x${m?.cpus}, ${m?.platform}, node ${m?.node}, commit ${m?.commit}`, '');
  lines.push(`| engine | ${cases.join(' | ')} |`, `|---|${cases.map(() => '---:').join('|')}|`);
  for (const e of names) lines.push(`| ${e} | ${cases.map((c) => { const x = cell(e, c); return x ? `${x.p95.toFixed(2)} (${x.lo.toFixed(2)}–${x.hi.toFixed(2)})` : '—'; }).join(' | ')} |`);
  const BASE = opt('--base') ?? 'rapier3d';
  lines.push('', `## ${BASE} p95 / candidate p95 (x times faster)`, '');
  lines.push(`| engine | ${cases.join(' | ')} | all >= 10x |`, `|---|${cases.map(() => '---:').join('|')}|---|`);
  const verdict: Record<string, boolean> = {};
  for (const e of names.filter((n) => n !== BASE)) {
    const xs = cases.map((c) => { const b = cell(BASE, c), x = cell(e, c); return b && x ? b.p95 / x.p95 : NaN; });
    verdict[e] = xs.every((x) => x >= 10);
    lines.push(`| ${e} | ${xs.map((x) => `${x.toFixed(1)}x`).join(' | ')} | ${verdict[e] ? 'yes' : 'no'} |`);
  }
  lines.push('', '## Hashes (one per engine and scene means every repeat agreed)', '');
  lines.push(`| engine | ${cases.join(' | ')} |`, `|---|${cases.map(() => '---').join('|')}|`);
  for (const e of names) lines.push(`| ${e} | ${cases.map((c) => cell(e, c)?.hashes.join(', ') ?? '—').join(' | ')} |`);
  // Kiln's harness (kiln-*) reports neither; only the engines of phys3d.ts do.
  lines.push('', `mean y of the dynamic bodies at the end (same scene check): ${cases.map((c) => `${c}: ${names.filter((e) => cell(e, c)?.meanY !== undefined).map((e) => `${e} ${cell(e, c)?.meanY}`).join(', ') || '—'}`).join('; ')}`);
  lines.push('', `bodies: ${cases.map((c) => `${c} ${names.map((e) => cell(e, c)?.bodies).find((b) => b !== undefined)}`).join(', ')}; load1 median ${median(runs.map((r) => r.load1))}`);
  process.stdout.write(lines.join('\n') + '\n');
} else if (mode === 'gate') {
  const out = opt('--out') ?? 'gate3d.json';
  const timeoutMs = Number(opt('--timeout') ?? 180) * 1000;
  const want = opt('--engines')?.split(','), cases = opt('--cases')?.split(',') ?? CASES3;
  const hashes: Record<string, Record<string, string>> = {};
  const stuck: string[] = [];
  for (const e of ENGINES.filter((x) => (want ? want.includes(x.name) : !x.native))) for (const c of cases) {
    const r = once(e, c, timeoutMs);
    if ((r as any).timedOut) {
      // Not retried: a run that sticks is the finding. The rest of the gate still runs, then it exits 1.
      stuck.push((r as any).why);
      (hashes[e.name] ??= {})[c] = (r as any).why;
      process.stderr.write(`${(r as any).why}\n--- its stderr (tail) ---\n${(r as any).err}\n---\n`);
      continue;
    }
    if (!r.ok) { process.stderr.write(`${e.name} ${c} failed: ${(r as any).err}\n`); process.exit(1); }
    (hashes[e.name] ??= {})[c] = (r as any).hash;
    process.stderr.write(`${e.name} ${c} ${(r as any).hash}\n`);
  }
  mkdirSync(dirname(out) || '.', { recursive: true });
  writeFileSync(out, JSON.stringify({ ...machine(), hashes }, null, 1) + '\n');
  if (stuck.length) { process.stderr.write(`gate: ${stuck.length} run(s) did not exit:\n${stuck.join('\n')}\n`); process.exit(1); }
} else if (mode === 'compare') {
  const files = argv.slice(1).map((f) => ({ f, j: JSON.parse(readFileSync(f, 'utf8')) }));
  let bad = 0;
  const lines = ['| engine | scene | ' + files.map((x) => x.j.platform).join(' | ') + ' | same |', '|---|---|' + files.map(() => '---').join('|') + '|---|'];
  for (const e of Object.keys(files[0].j.hashes)) for (const c of CASES3) {
    const hs = files.map((x) => x.j.hashes[e]?.[c]);
    const same = hs.every((h) => h && h === hs[0]);
    if (!same) bad++;
    lines.push(`| ${e} | ${c} | ${hs.join(' | ')} | ${same ? 'yes' : '**NO**'} |`);
  }
  for (const x of files) for (const k of ['box3d', 'jolt', 'kiln-box3d']) for (const c of CASES3) {
    if (x.j.hashes[`${k}-t1`]?.[c] !== x.j.hashes[`${k}-t4`]?.[c]) { bad++; lines.push(`${x.j.platform}: ${k} ${c} 1 thread != 4 threads`); }
  }
  lines.push('', bad ? `**gate failed: ${bad} mismatches**` : 'gate passed: every OS the same, 1 thread = 4 threads for Box3D, Jolt and Kiln on box3d');
  process.stdout.write(lines.join('\n') + '\n');
  process.exit(bad ? 1 : 0);
} else {
  process.stderr.write('usage: backend3d.ts run|report|gate|compare (see the header)\n');
  process.exit(2);
}
