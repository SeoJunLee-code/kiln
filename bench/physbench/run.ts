// Runner: node bench/physbench/run.ts [--quick] [--repeats R] [--engines a,b,...] [--cases x,y] [--out FILE]
// Runs every engine harness on every case, R repeats (default 5), each run a fresh process, and writes
// raw JSON lines to results/<date>-<shortsha>.jsonl (first line: machine info). Aggregate with report.ts.
// Engines: box2d-native, box2d-ref (Box2D's own benchmark app, timing cross-check), box2d-wasm,
// rapier, rapier-det, kiln (spawns kiln.ts; skipped if missing). Run setup.sh first.

import { spawnSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync, writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const quick = argv.includes('--quick');
const repeats = Number(opt('--repeats') ?? (quick ? 2 : 5));
const engineFilter = opt('--engines')?.split(',');
const caseFilter = opt('--cases')?.split(',');

interface Case { id: string; scene: string; base?: number; envs?: number; steps?: number }

// Full matrix. Step counts are Box2D's (main.c:158-167) except the multi-env cases, which are
// shortened so the slowest engine stays inside the time budget (documented in SCENES.md / report).
const FULL: Case[] = [
  ...[10, 20, 40, 70, 100].map((b) => ({ id: `pyramid-b${b}`, scene: 'large_pyramid', base: b })),
  { id: 'many_pyramids', scene: 'many_pyramids' },
  { id: 'joint_grid', scene: 'joint_grid' },
  { id: 'smash', scene: 'smash' },
  { id: 'spinner', scene: 'spinner' },
  { id: 'tumbler', scene: 'tumbler' },
  { id: 'rain', scene: 'rain' },
  { id: 'small-e1', scene: 'small', envs: 1, steps: 500 },
  { id: 'small-e100', scene: 'small', envs: 100, steps: 100 },
  { id: 'small-e1000', scene: 'small', envs: 1000, steps: 30 },
];
const QUICK: Case[] = [
  ...[10, 40, 100].map((b) => ({ id: `pyramid-b${b}`, scene: 'large_pyramid', base: b, steps: 60 })),
  { id: 'joint_grid', scene: 'joint_grid', steps: 30 },
  { id: 'tumbler', scene: 'tumbler', steps: 60 },
  { id: 'small-e1', scene: 'small', envs: 1, steps: 100 },
  { id: 'small-e100', scene: 'small', envs: 100, steps: 20 },
  { id: 'small-e1000', scene: 'small', envs: 1000, steps: 6 },
];
const cases = (quick ? QUICK : FULL).filter((c) => !caseFilter || caseFilter.includes(c.id));

const NODE = process.execPath;
const NATIVE = join(HERE, '.deps/box2d_bench');
const REF = join(HERE, '.deps/box2d-build/bin/benchmark');
const REF_SCENES = new Set(['large_pyramid', 'many_pyramids', 'joint_grid', 'smash', 'spinner', 'tumbler', 'rain']);

interface Engine { name: string; available(): string | null; cmd(c: Case): [string, string[]] | null }
const caseArgs = (c: Case) => [
  '--scene', c.scene,
  ...(c.base !== undefined ? ['--base', String(c.base)] : []),
  ...(c.envs !== undefined ? ['--envs', String(c.envs)] : []),
  ...(c.steps !== undefined ? ['--steps', String(c.steps)] : []),
  '--json',
];
const nodeEngine = (name: string, file: string, extra: string[] = [], supports?: (c: Case) => boolean): Engine => ({
  name,
  available: () => (existsSync(join(HERE, file)) ? null : `${file} missing`),
  cmd: (c) => (supports && !supports(c) ? null : [NODE, [join(HERE, file), ...caseArgs(c), ...extra]]),
});
const RAPIER_SCENES = new Set(['large_pyramid', 'small', 'many_pyramids', 'joint_grid', 'smash', 'spinner', 'tumbler']);
const WASM_SCENES = new Set(['large_pyramid', 'small', 'many_pyramids', 'joint_grid', 'smash', 'spinner', 'tumbler']);

const ENGINES: Engine[] = [
  { name: 'box2d-native', available: () => (existsSync(NATIVE) ? null : 'run setup.sh'), cmd: (c) => [NATIVE, caseArgs(c)] },
  {
    // Box2D's own benchmark app; only the unmodified scenes at Box2D's own step counts, single thread.
    name: 'box2d-ref', available: () => (existsSync(REF) ? null : 'run setup.sh'),
    cmd: (c) => (!quick && REF_SCENES.has(c.scene) && (c.scene !== 'large_pyramid' || c.base === 100) && c.envs === undefined
      ? [REF, [`--benchmark=${c.scene}`, '-t=1', '-w=1', '-r=1']] : null),
  },
  nodeEngine('box2d-wasm', 'box2d-wasm.ts', [], (c) => WASM_SCENES.has(c.scene) && (c.envs ?? 1) <= 128),
  nodeEngine('rapier', 'rapier.ts', [], (c) => RAPIER_SCENES.has(c.scene)),
  nodeEngine('rapier-det', 'rapier.ts', ['--det'], (c) => RAPIER_SCENES.has(c.scene)),
  nodeEngine('kiln', 'kiln.ts'),
].filter((e) => !engineFilter || engineFilter.includes(e.name));

function sh(cmd: string) { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } }
function pkgVersion(p: string) { try { return JSON.parse(readFileSync(join(HERE, 'node_modules', p, 'package.json'), 'utf8')).version; } catch { return null; } }

const sha = sh(`git -C ${JSON.stringify(HERE)} rev-parse --short HEAD`) || 'nogit';
const date = new Date().toISOString().slice(0, 10);
const outFile = opt('--out') ?? join(HERE, 'results', `${date}-${sha}${quick ? '-quick' : ''}.jsonl`);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, '');
const emit = (o: unknown) => appendFileSync(outFile, JSON.stringify(o) + '\n');

emit({
  type: 'machine', date: new Date().toISOString(), kilnSha: sha, quick, repeats,
  cpu: os.cpus()[0]?.model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30 * 10) / 10,
  load1: os.loadavg()[0], os: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, gcc: sh('cc --version').split('\n')[0],
  avx2: /\bavx2\b/.test(sh('grep -m1 flags /proc/cpuinfo')),
  box2d: { tag: 'v3.2.0', sha: sh(`git -C ${JSON.stringify(join(HERE, '.deps/box2d'))} rev-parse HEAD`), build: sh(`cat ${JSON.stringify(join(HERE, '.deps/box2d-build-info.txt'))}`) },
  versions: {
    'box2d3-wasm': pkgVersion('box2d3-wasm'), '@dimforge/rapier2d-compat': pkgVersion('@dimforge/rapier2d-compat'),
    '@dimforge/rapier2d-deterministic-compat': pkgVersion('@dimforge/rapier2d-deterministic-compat'),
  },
  cases,
});

const refCwd = mkdtempSync(join(os.tmpdir(), 'physbench-ref-'));
const t0 = Date.now();
for (const e of ENGINES) {
  const why = e.available();
  if (why) { console.log(`skip ${e.name}: ${why}`); emit({ type: 'skip', engine: e.name, reason: why }); }
}
const live = ENGINES.filter((e) => !e.available());

// Interleave: repeat → case → engine, so slow drift hits all engines alike.
for (let r = 0; r < repeats; r++) {
  for (const c of cases) {
    for (const e of live) {
      const cmd = e.cmd(c);
      if (!cmd) continue;
      const started = Date.now();
      const p = spawnSync(cmd[0], cmd[1], { encoding: 'utf8', cwd: e.name === 'box2d-ref' ? refCwd : HERE, timeout: 900_000, maxBuffer: 64 << 20 });
      const wall = Date.now() - started;
      let rec: any;
      if (e.name === 'box2d-ref' && p.status === 0) {
        const m = /run 0 : ([\d.e+]+) \(ms\)/.exec(p.stdout);
        const steps = Number(/steps = (\d+)/.exec(p.stdout)?.[1]);
        const bodies = Number(/body (\d+) \//.exec(p.stdout)?.[1]);
        rec = m ? { engine: 'box2d-ref', scene: c.scene, base: c.base ?? -1, envs: 1, steps, warm: 1, bodies, totalMs: Number(m[1]), msPerStep: Number(m[1]) / (steps - 1), hash: null } : null;
      } else if (p.status === 0) {
        try { rec = JSON.parse(p.stdout.trim().split('\n').pop()!); } catch { rec = null; }
      }
      if (rec && rec.ported === false) {
        if (r === 0) { emit({ type: 'unported', case: c.id, engine: e.name, missing: rec.missing }); console.log(`r0 ${c.id} ${e.name} not ported: ${String(rec.missing).slice(0, 120)}`); }
      } else if (rec) {
        emit({ type: 'run', case: c.id, repeat: r, wallMs: wall, load1: os.loadavg()[0], ...rec });
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] r${r} ${c.id.padEnd(14)} ${e.name.padEnd(13)} ${rec.msPerStep.toFixed(3)} ms/step  hash ${rec.hash}`);
      } else {
        const err = (p.error?.message ?? '') + (p.stderr ?? '').trim().split('\n').slice(-3).join(' | ');
        emit({ type: 'error', case: c.id, repeat: r, engine: e.name, status: p.status, signal: p.signal, cmd: [cmd[0], ...cmd[1]].join(' '), error: err.slice(0, 2000) });
        console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] r${r} ${c.id.padEnd(14)} ${e.name.padEnd(13)} ERROR status=${p.status} ${err.slice(0, 200)}`);
      }
    }
  }
}
console.log(`wrote ${outFile} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
