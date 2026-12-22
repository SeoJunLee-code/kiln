// How many of the planted bugs of proof/mutation the checks that need no spec see (folder.ts), and
// what they say of the right games. The mutants are proof/mutation's own, by the same rule and seed.
//   node lab/sentence-proof/mutation.ts [--seeds 1,2] [--per 8] [--list]
// "caught" as proof/mutation counts it: a signal the right game does not give.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { KINDS, games, mutants } from '../../proof/mutation/mutants.ts';
import type { Game, Mutant } from '../../proof/mutation/mutants.ts';
import type { Said } from './folder.ts';

const args = process.argv.slice(2), opt = (k: string, d: string): string => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const ROOT = fileURLToPath(new URL('../../', import.meta.url)), seeds = opt('--seeds', '1').split(',').map(Number), per = +opt('--per', '8');
interface Run { game: Game; m?: Mutant; seed: number; said?: Said; ms: number }
const all = games(ROOT), runs: Run[] = all.map((game) => ({ game, seed: 0, ms: 0 }));
for (const seed of seeds) for (const m of mutants(all, seed, per)) runs.push({ game: m.game, m, seed, ms: 0 });
const tmp = mkdtempSync(join(tmpdir(), 'kiln-proof-')), t0 = performance.now();
let next = 0;
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  const start = (): Worker => new Worker(new URL('./worker.ts', import.meta.url), { execArgv: ['--no-warnings'] });
  let w = start();
  while (next < runs.length) {
    const n = next++, r = runs[n], dir = join(tmp, String(n));
    mkdirSync(dir);
    for (const f of r.game.files) if (r.m?.put[f] === undefined) copyFileSync(join(r.game.from, f), join(dir, f));
    for (const [f, text] of Object.entries({ ...r.game.add, ...r.m?.put })) if (text !== null) writeFileSync(join(dir, f), text);
    const t = performance.now();
    r.said = await new Promise<Said>((done, fail) => {
      const timer = setTimeout(() => { void w.terminate(); w = start(); done({ signals: ['hangs'], ms: {} }); }, 30_000);
      w.removeAllListeners();
      w.on('error', fail);
      w.on('message', (s: Said) => { clearTimeout(timer); done(s); });
      w.postMessage({ dir });
    });
    r.ms = performance.now() - t;
    rmSync(dir, { recursive: true, force: true });
  }
  await w.terminate();
}));
rmSync(tmp, { recursive: true, force: true });

const base = new Map(runs.filter((r) => !r.m).map((r) => [r.game, r.said!]));
/** The proof has five seconds: a game not done by then has failed it, and that is said apart. */
const LATE = 5000;
for (const r of runs) if (r.ms > LATE && !r.said!.signals.includes('hangs')) r.said!.signals.push('late');
const fresh = (r: Run): string[] => r.said!.signals.filter((s) => !base.get(r.game)!.signals.includes(s));
const has = (r: Run, parts: string[]): boolean => fresh(r).some((s) => parts.includes(s.split(' ')[0]) || s === 'hangs');
const OLD = ['check', 'test', 'mesh', 'open', 'late'], NEW = ['see', 'keys', 'level'];
const pct = (a: number, b: number): string => `${a}/${b} (${Math.round((100 * a) / b)}%)`;
const med = (x: number[], q = 0.5): number => [...x].sort((a, b) => a - b)[Math.floor(x.length * q)] ?? 0;
for (const seed of seeds) {
  const rs = runs.filter((r) => r.m && r.seed === seed);
  const late = rs.filter((r) => fresh(r).length && fresh(r).every((s) => s === 'late' || s === 'hangs'));
  console.log(`seed ${seed}: caught ${pct(rs.filter((r) => fresh(r).length).length, rs.length)}, ${late.length} of them only by not being done in 5 s${late.length ? ` (${late.map((r) => `${r.m!.id} ${r.game.name} ${(r.ms / 1000).toFixed(1)} s`).join(', ')})` : ''}; by the engine's own checks ${rs.filter((r) => has(r, OLD)).length}, only by the plays ${rs.filter((r) => has(r, NEW) && !has(r, OLD)).length}`);
}
const ms = runs.filter((r) => r.m);
console.log(`\n| kind | n | caught | own checks | plays |\n|---|---|---|---|---|`);
for (const k of Object.keys(KINDS)) { const rs = ms.filter((r) => r.m!.kind === k); console.log(`| ${k} | ${rs.length} | ${rs.filter((r) => fresh(r).length).length} | ${rs.filter((r) => has(r, OLD)).length} | ${rs.filter((r) => has(r, NEW)).length} |`); }
console.log(`| all | ${ms.length} | ${pct(ms.filter((r) => fresh(r).length).length, ms.length)} | ${ms.filter((r) => has(r, OLD)).length} | ${ms.filter((r) => has(r, NEW)).length} |`);
const alarms = [...base].flatMap(([g, s]) => s.signals.filter((x) => NEW.includes(x.split(' ')[0])).map((x) => `  ${g.name}: ${x}`));
console.log(`\nsaid of the ${base.size} right games by the plays (${alarms.length}):\n${alarms.join('\n')}`);
console.log(`right games over 5 s: ${runs.filter((r) => !r.m && r.ms > LATE).map((r) => r.game.name).join(', ') || 'none'}`);
const t = runs.map((r) => r.ms), parts: Record<string, number> = {};
for (const r of runs) for (const [k, v] of Object.entries(r.said!.ms)) parts[k] = (parts[k] ?? 0) + v / runs.length;
console.log(`\none game, one thread, ms: median ${med(t).toFixed(0)}, p95 ${med(t, 0.95).toFixed(0)}, slowest ${Math.max(...t).toFixed(0)} (${runs.find((r) => r.ms === Math.max(...t))!.game.name}); mean by part ${Object.entries(parts).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')}; all ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (args.includes('--list')) for (const r of ms) console.log(`${fresh(r).length ? 'caught' : 'MISSED'} ${r.seed} ${r.m!.id} ${r.game.name}: ${r.m!.what.slice(0, 150)} [${fresh(r).slice(0, 4).join('; ')}]`);
