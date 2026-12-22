// The Standard proof game built by an isolated agent from SPEC.md alone (the Kiln side), the way
// the Lite one was (proof/lite/RUN.md, proof/compare/README.md "The command"). It prepares what a
// run is given and hands the run to scripts/agentrun.ts, which spawns the agent, keeps its log,
// asks the engine's `done` and writes a line in the ledger.
//
//   node proof/standard-agent/run.ts                 what would run, nothing spent (agentrun --dry)
//   node proof/standard-agent/run.ts --go            the real runs: they cost money (owner's decision)
//        [--rev REV] [--out DIR] [--repeat 3] [--models sonnet55:medium] [--budget 8] [--timeout 3600]
//
// After the runs, each run's game/ and its log are copied into this repository, as
// proof/standard-agent/runN/ (the next free N), so that what was built can be judged later: the
// first run of 2026-12-16 was left in a scratch folder and lost.
//
// What a run is given, and nothing more:
// - a new folder holding SPEC.md and game/, where game/ is what `kiln new` writes (a starter scene,
//   kiln.json, AGENTS.md, CLAUDE.md, .mcp.json) plus the one file the spec hands over, hero.glb;
// - the Kiln MCP server (one tool, `kiln`) of an engine copy at REV (`git archive`), with proof/ taken
//   out of the copy: proof/standard/game is a finished answer to this spec. examples/ stay: `guide
//   recipes` points at them, as it does for any game;
// - the file tools Read, Write, Edit, Glob; no shell, no skills, memory or project instructions
//   (`--setting-sources ""`), nobody to ask (agentrun's argv).
// The rapier backend is installed in the copy (npm ci): the spec's crate needs Standard physics.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main as agentrun } from '../../scripts/agentrun.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SPEC = join(ROOT, 'proof', 'standard-agent', 'SPEC.md');
export const HERO = 'proof/standard/game/hero.glb';
export const NAME = 'standard-agent';

/** The contract agentrun is given: the spec, the files of game/, the engine copy, the ceilings. */
export function contract(o: { out: string; engine: string; fresh: string; hero: string; models: string; repeat: number; budget: number; timeout: number }): Record<string, unknown> {
  const files: Record<string, string> = { 'game/hero.glb': o.hero };
  for (const f of existsSync(o.fresh) ? readdirSync(o.fresh) : ['game.kiln', 'kiln.json', 'AGENTS.md', 'CLAUDE.md', '.mcp.json']) files[`game/${f}`] = join(o.fresh, f);
  return { spec: SPEC, name: NAME, out: join(o.out, 'runs'), engine: o.engine, files, models: o.models, route: 'auto', repeat: o.repeat, parallel: 1, budget: o.budget, timeout: o.timeout };
}

export async function main(argv: string[], log: (s: string) => void = console.log): Promise<number> {
  const flag = (k: string, d: string): string => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const go = argv.includes('--go');
  const rev = execFileSync('git', ['rev-parse', '--short', flag('--rev', 'HEAD')], { cwd: ROOT, encoding: 'utf8' }).trim();
  const out = resolve(flag('--out', join(ROOT, '..', 'kiln-runs', NAME)));
  const engine = join(out, `engine-${rev}`), fresh = join(out, 'new'), hero = join(out, 'given', 'hero.glb');
  const opts = { out, engine, fresh, hero, models: flag('--models', 'sonnet55:medium'), repeat: Number(flag('--repeat', '3')), budget: Number(flag('--budget', '8')), timeout: Number(flag('--timeout', '3600')) };
  const prep = [
    `git -C ${ROOT} archive ${rev} | tar -x -C ${engine}`,
    `cp ${engine}/${HERO} ${hero}`,
    `rm -rf ${engine}/proof`,
    `npm ci --prefix ${engine}/backends/rapier`,
    `node ${engine}/src/cli.ts new ${fresh}`,
  ];
  if (!go) {
    log(`engine ${rev}; would prepare:\n${prep.map((s) => `  ${s}`).join('\n')}`);
    const dir = mkdtempSync(join(tmpdir(), 'kiln-standard-agent-')), file = join(dir, 'contract.json');
    writeFileSync(file, JSON.stringify(contract(opts), null, 2) + '\n');
    try { return await agentrun(['--contract', file, '--dry'], log); } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (existsSync(engine) || existsSync(fresh)) { log(`E K006 ${engine} or ${fresh} exists: a series gets a new --out`); return 2; }
  mkdirSync(engine, { recursive: true });
  mkdirSync(dirname(hero), { recursive: true });
  execFileSync('sh', ['-c', `git archive ${rev} | tar -x -C '${engine}'`], { cwd: ROOT, stdio: 'inherit' });
  copyFileSync(join(engine, HERO), hero);
  rmSync(join(engine, 'proof'), { recursive: true, force: true });
  execFileSync('npm', ['ci', '--prefix', join(engine, 'backends', 'rapier')], { stdio: 'inherit' });
  execFileSync(process.execPath, [join(engine, 'src', 'cli.ts'), 'new', fresh], { stdio: 'inherit' });
  const file = join(out, 'contract.json');
  writeFileSync(file, JSON.stringify(contract(opts), null, 2) + '\n');
  const code = await agentrun(['--contract', file], log);
  for (const at of kept(join(out, 'runs'), join(ROOT, 'proof', 'standard-agent'))) log(`kept ${at}`);
  return code;
}

/** Each run folder's game/ (and its log, if there is one) copied to HOME/runN, the next free N; the places written. */
export function kept(runs: string, home: string): string[] {
  const done: string[] = [];
  for (const r of existsSync(runs) ? readdirSync(runs).sort() : []) {
    if (!existsSync(join(runs, r, 'game'))) continue;
    let n = 1;
    while (existsSync(join(home, `run${n}`))) n++;
    const to = join(home, `run${n}`);
    cpSync(join(runs, r, 'game'), join(to, 'game'), { recursive: true });
    for (const f of readdirSync(join(runs, r))) if (f !== 'game' && !f.startsWith('.')) cpSync(join(runs, r, f), join(to, f), { recursive: true });
    done.push(to);
  }
  return done;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
