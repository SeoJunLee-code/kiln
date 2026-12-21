// One game folder through every checker that needs no browser, on a worker thread (measure.ts
// starts several). A checker's answer is a set of signals: what it complained of, without the
// numbers that move (ticks, line numbers, times), so a mutant is caught when a signal is there
// that the right game does not give.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort } from 'node:worker_threads';
import { command } from '../../src/commands.ts';
import { checkMesh } from '../../src/meshcheck.ts';
import { playtestCommand } from '../../src/playtest.ts';

/** In the order they run. `hashes` alone is held to a record of the right game; the others need only the game. */
export const CHECKERS = ['check', 'test', 'done', 'solve', 'fuzz', 'synctest', 'playtest', 'assets', 'hashes'] as const;
export type Checker = (typeof CHECKERS)[number];
/** What was asked of the searches and the players: counted in states and plays, never in seconds. */
export const EFFORT = { solveStates: 2000, fuzzRuns: 20, playtestRuns: 1, playtestPolicies: 'random,explorer,exploit', rewind: 2 };
export interface Job { n: number; dir: string; scene: string; skip: Checker[] }
/** signals: null when the checker has nothing to do here (no goal to solve, no key to fuzz, no recorded input). */
export interface Said { n: number; checker: Checker; signals: string[] | null; ms: number }

const LONG = 3600; // seconds: no search here is ended by the clock
/** Each code as often as it is said: `E K104`, `E K104 #2`. */
const codes = (text: string): string[] => {
  const n = new Map<string, number>();
  return [...text.matchAll(/(?:^| )([EW] K\d+)\b/gm)].map((m) => { const k = (n.get(m[1]) ?? 0) + 1; n.set(m[1], k); return k > 1 ? `${m[1]} #${k}` : m[1]; });
};
const failed = (r: { text: string; code: number }): string[] => (r.code ? [`exit ${r.code}`] : []);

/** A search or a player that looks ahead takes up to a minute in a Rapier scene (three examples): not asked there. */
const rapier = (dir: string, scene: string): boolean => /^world .*physics=rapier/m.test(readFileSync(join(dir, scene), 'utf8'));

const RUN: Record<Checker, (dir: string, scene: string) => Promise<string[] | null>> = {
  check: async (dir) => { const r = await command('check', { file: dir }); return [...failed(r), ...codes(r.text)]; },
  test: async (dir) => failed(await command('test', { file: dir })),
  done: async (dir) => { const r = await command('done', { file: dir, bare: true }); return [...failed(r), ...[...r.text.matchAll(/^FAIL (\S+):/gm)].map((m) => m[1])]; },
  solve: async (dir, scene) => {
    if (rapier(dir, scene) || !/^expect (reach|gone|event) /m.test(readFileSync(join(dir, scene), 'utf8'))) return null;
    return failed(await command('solve', { file: join(dir, scene), bare: true, threads: 1, maxStates: EFFORT.solveStates, budget: LONG }));
  },
  fuzz: async (dir, scene) => {
    const r = await command('fuzz', { file: join(dir, scene), runs: EFFORT.fuzzRuns, seed: 1, threads: 1, budget: LONG });
    if (/^fail nothing to fuzz/m.test(r.text)) return ['nothing to fuzz'];
    return [...failed(r), ...[...r.text.matchAll(/^([EW] K\d+) (?:\S+:\d+ (.+?) broken|(\S+) left the level)?/gm)].map((m) => `${m[1]} ${m[2] ?? m[3] ?? ''}`.trim())];
  },
  synctest: async (dir, scene) => failed(await command('synctest', { file: join(dir, scene), rewind: EFFORT.rewind })),
  playtest: async (dir, scene) => {
    if (rapier(dir, scene)) return null;
    const r = await playtestCommand([join(dir, scene), '--runs', String(EFFORT.playtestRuns), '--seed', '1', '--policies', EFFORT.playtestPolicies]);
    if (/^fail nothing to play/m.test(r.text)) return ['nothing to play'];
    return [...(r.code === 2 ? ['exit 2'] : []), ...[...r.text.matchAll(/^W (\w+) (\S+)/gm)].map((m) => `${m[1]} ${m[2]}`), ...(/NOT reproduced/.test(r.text) ? ['not reproduced'] : [])];
  },
  assets: async (dir) => {
    const out: string[] = [], parts = readdirSync(dir).filter((f) => /\.(glb|gltf|obj)$/.test(f)).sort();
    for (const f of parts) {
      const m = await checkMesh(new Uint8Array(readFileSync(join(dir, f))), f, async (uri) => new Uint8Array(readFileSync(join(dir, uri))));
      out.push(...codes([...m.errors.map((d) => `E ${d.code}`), ...m.warnings.map((d) => `W ${d.code}`)].join('\n')).map((c) => `${f} ${c}`));
    }
    return parts.length ? out : null;
  },
  hashes: async (dir, scene) => {
    const input = join(dir, scene.replace(/\.kiln$/, '.input'));
    const r = await command('run', { file: join(dir, scene), inputFile: existsSync(input) ? input : undefined });
    return [/tick=\d+ hash=\w+/.exec(r.text)?.[0] ?? `exit ${r.code}`];
  },
};

parentPort?.on('message', async (j: Job) => {
  for (const checker of CHECKERS) {
    if (j.skip.includes(checker)) continue;
    const t0 = performance.now();
    let signals: string[] | null;
    // The engine failing is an answer too: whoever ran the command would see it.
    try { signals = await RUN[checker](j.dir, j.scene); } catch (e) { signals = [`threw ${(e as Error).name}`]; }
    parentPort!.postMessage({ n: j.n, checker, signals, ms: performance.now() - t0 } satisfies Said);
  }
  parentPort!.postMessage({ n: j.n });
});
