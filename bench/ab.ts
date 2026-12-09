// One scene of bench/scaling.ts, timed on two versions of the engine taken in turns: A is a git ref
// (default origin/main), checked out in a worktree of its own; B is this checkout. Both make the scene
// from this checkout's bench/scaling.ts and bench/crowd.ts (copied into A's), so a scene added here runs on A too. Every run is a fresh
// process pinned to one core (taskset, where there is one), A and B one after the other, `rounds`
// times. Each run times 60 chunks of its ticks; the chunks of all runs of a side are pooled and their
// 10th percentile and median compared, and so is each round's pair of medians. A one-sided noise
// (another tenant of the machine) lands on both sides, and a run that went slow throughout does not
// decide it. Each side's hashes are printed too: a change meant to keep results must print one hash.
//   node bench/ab.ts SCENE N [--ref origin/main] [--rounds 8] [--ticks 300] [--core 2] [--flags "..."]
// Same code on both sides (--ref HEAD with nothing changed) shows the noise of the machine: on a
// shared cloud machine the medians came within 2% of each other and the 10th percentiles within 7%.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));

/** The chunk times (ms per tick) and the final hash of one run of `scene` at `n`, from the engine at `root`. */
async function run(root: string, scene: string, n: number, ticks: number): Promise<{ ms: number[]; hash: string }> {
  const { SCENES } = await import(join(root, 'bench/scaling.ts'));
  const { step, hash } = await import(join(root, 'src/sim.ts'));
  const w = SCENES[scene](n);
  for (let i = 0; i < 120; i++) step(w);
  const chunk = Math.max(1, Math.round(ticks / 60)), ms: number[] = [];
  for (let c = 0; c < 60; c++) {
    const t0 = performance.now();
    for (let i = 0; i < chunk; i++) step(w);
    ms.push((performance.now() - t0) / chunk);
  }
  return { ms, hash: hash(w) };
}

const pct = (xs: number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))];

if (process.argv[2] === '--child') {
  const [root, scene, n, ticks] = process.argv.slice(3);
  process.stdout.write(JSON.stringify(await run(root, scene, Number(n), Number(ticks))));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (name: string, or: string): string => (args.includes(name) ? args[args.indexOf(name) + 1] : or);
  const [scene, n] = args;
  if (!scene || !n) {
    console.error('usage: node bench/ab.ts SCENE N [--ref origin/main] [--rounds 8] [--ticks 300] [--core 2] [--flags "..."]');
    process.exit(2);
  }
  const ref = opt('--ref', 'origin/main'), rounds = Number(opt('--rounds', '8')), ticks = opt('--ticks', '300'), core = opt('--core', '2');
  const flags = opt('--flags', '').split(' ').filter(Boolean);
  const base = mkdtempSync(join(tmpdir(), 'kiln-ab-'));
  execFileSync('git', ['worktree', 'add', '--detach', base, ref], { cwd: here, stdio: 'ignore' });
  try {
    for (const f of ['bench/scaling.ts', 'bench/crowd.ts']) copyFileSync(join(here, f), join(base, f));
    const pin = existsSync('/usr/bin/taskset') ? ['taskset', '-c', core] : [];
    const side = (root: string): { ms: number[]; hash: string } => {
      const cmd = [...pin, process.execPath, ...flags, fileURLToPath(import.meta.url), '--child', root, scene, n, ticks];
      const r = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8', maxBuffer: 1 << 24 });
      if (r.status !== 0) throw new Error(`${root}: ${r.stderr}`);
      return JSON.parse(r.stdout);
    };
    const all = { A: [] as number[], B: [] as number[] }, hashes = { A: new Set<string>(), B: new Set<string>() }, pairs: number[] = [];
    for (let i = 0; i < rounds; i++) {
      const a = side(base), b = side(here);
      all.A.push(...a.ms); all.B.push(...b.ms); hashes.A.add(a.hash); hashes.B.add(b.hash);
      pairs.push(pct(b.ms, 0.5) / pct(a.ms, 0.5));
      console.error(`round ${i + 1}: A ${pct(a.ms, 0.5).toFixed(3)} B ${pct(b.ms, 0.5).toFixed(3)} ms`);
    }
    const row = (p: number): string => `A ${pct(all.A, p).toFixed(4)} B ${pct(all.B, p).toFixed(4)} B/A ${(pct(all.B, p) / pct(all.A, p)).toFixed(3)}`;
    console.log(`${scene} ${n}, ${rounds} rounds, A ${ref}, B this checkout`);
    console.log(`  p10  ${row(0.1)}`);
    console.log(`  p50  ${row(0.5)}`);
    console.log(`  rounds B/A: median ${pct(pairs, 0.5).toFixed(3)}, ${Math.min(...pairs).toFixed(3)}..${Math.max(...pairs).toFixed(3)}`);
    console.log(`  hashes A ${[...hashes.A].join(' ')}, B ${[...hashes.B].join(' ')}`);
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', base], { cwd: here, stdio: 'ignore' });
    rmSync(base, { recursive: true, force: true });
  }
}
