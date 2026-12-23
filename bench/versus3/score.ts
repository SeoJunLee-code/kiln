// Plays a finished game and says which parts of the request it keeps. No model, no money, and the checks do not know the way.
//   node bench/versus3/score.ts GAME WAY DIR [--only 3,5] [--rate 120] [--shots DIR]
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng, type Picture } from '../../src/png.ts';
import { install, type Installed, NoTool, WAYS, type Tools, type Way } from './player.ts';
import { tools as ours } from './kit.ts';
import { GAMES } from './pool.ts';
import { Stage, Unreached, type Check } from './stage.ts';

export interface Kept { n: number; says: string; v: 'pass' | 'fail' | 'unreached'; why?: string; seconds: number }
export interface Score { starts: boolean; kept: number; of: number; checks: Kept[]; errors: string[] }

export const checksOf = async (game: string): Promise<Check[]> => (await import(new URL(`checks/${game}.ts`, GAMES).href)).checks;

/** `shot` is handed every picture a check looks at. `jobs` checks go at once, each in a game and a home of its own; the clock is stepped, so how many does not matter to the answer. */
export async function score(game: string, way: Way, dir: string, o: { tools?: Tools; /** Pictures a second of the player's screen: 60. */ rate?: number; only?: number[]; jobs?: number; /** Begin no more checks once one is not kept. */ untilFail?: boolean; shot?: (check: number, p: Picture) => void } = {}): Promise<Score> {
  const checks = (await checksOf(game)).map((c, i) => ({ ...c, n: i + 1 })).filter((c) => !o.only || o.only.includes(c.n)), out: Kept[] = [], errors = new Set<string>();
  let starts = false, installed: Installed;
  try { installed = await install(way, dir, o.tools, o.rate); } catch (e) { if (e instanceof NoTool) throw e; const why = (e as Error).message.split('\n')[0]; return { starts, kept: 0, of: checks.length, checks: checks.map((c) => ({ n: c.n, says: c.says, v: 'unreached', why, seconds: 0 })), errors: [why] }; }
  // What was not reached is tried twice more: food or a car in a bad place is the script's bad luck, not the game's fault. A fail stands.
  const one = async (c: typeof checks[number], again = o.untilFail ? 0 : 2): Promise<void> => {
    const began = performance.now(), stage = new Stage(installed, `check-${c.n}-${again}`, (p) => { starts = true; if (o.untilFail || again === 2) o.shot?.(c.n, p); }, o.untilFail ? 0 : (2 - again) * 37);
    let v: Kept['v'] = 'pass', why: string | undefined;
    try { why = await c.run(stage) || undefined; if (why) v = 'fail'; } catch (e) { if (e instanceof ReferenceError) throw e; /* the checker's own fault, never the game's */ v = e instanceof Unreached ? 'unreached' : 'fail'; why = (e as Error).message.split('\n')[0]; }
    try { await stage.close(); } catch { /* the check's own answer stands */ }
    for (const e of stage.errors) errors.add(e.slice(0, 300));
    if (v === 'unreached' && again && starts) return one(c, again - 1);
    out.push({ n: c.n, says: c.says, v, ...(why ? { why } : {}), seconds: Math.round((performance.now() - began) / 100) / 10 });
  };
  try { const left = [...checks]; await Promise.all(Array.from({ length: Math.min(o.jobs ?? availableParallelism(), left.length) }, async () => { for (let c; !(o.untilFail && out.some((k) => k.v !== 'pass')) && (c = left.shift());) await one(c); })); } finally { await installed.close(); }
  out.sort((a, b) => a.n - b.n);
  return { starts, kept: out.filter((k) => k.v === 'pass').length, of: out.length, checks: out, errors: [...errors].slice(0, 20) };
}

/** Whether the game goes as fast on a screen of 120 pictures a second as on one of 60: its pace on both, in steps. Told apart from the checks: the request says how fast, not on which screen. */
export async function sameSpeed(game: string, way: Way, dir: string, tools?: Tools): Promise<{ at60: number; at120: number; same: boolean } | { why: string }> {
  const { pace } = await import(new URL(`checks/${game}.ts`, GAMES).href) as { pace: (s: Stage) => Promise<number> }, out: number[] = [];
  for (const rate of [60, 120]) {
    let it: Installed | undefined;
    try { it = await install(way, dir, tools, rate); const stage = new Stage(it, 'pace'); try { out.push(Math.round(await pace(stage) * 10) / 10); } finally { try { await stage.close(); } catch { /* the number stands */ } } } catch (e) { if (e instanceof NoTool || e instanceof ReferenceError) throw e; return { why: (e as Error).message.split('\n')[0] }; } finally { await it?.close(); }
  }
  return { at60: out[0], at120: out[1], same: Math.abs(out[1] / out[0] - 1) < 0.2 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), of = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a.splice(i, 2)[1]; }, only = of('--only')?.split(',').map(Number), rate = Number(of('--rate') ?? 60), shots = of('--shots'), [game, way, dir] = a;
  if (!dir || !WAYS.includes(way as Way)) { console.log('node bench/versus3/score.ts GAME web|godot|kiln DIR [--only 3,5] [--rate 120] [--shots DIR]'); process.exit(2); }
  let n = 0;
  if (shots) mkdirSync(shots, { recursive: true });
  const r = await score(game, way as Way, dir, { only, rate, tools: ours, shot: shots ? (c, p) => writeFileSync(join(shots, `${c}-${String(n++).padStart(4, '0')}.png`), encodePng(p)) : undefined });
  for (const k of r.checks) console.log(`${k.v.padEnd(9)} ${k.n} ${k.says}${k.why ? ` -- ${k.why}` : ''} (${k.seconds} s)`);
  for (const e of r.errors) console.log(`said      ${e}`);
  console.log(`${r.kept} of ${r.of}`);
  process.exitCode = r.kept === r.of ? 0 : 1;
}
