// One run of one KilnBench case, in a process of its own: bench/kilnbench.ts starts this once per
// run and case, so that every run's "cold" part is truly the first time this process does it.
//   node bench/kilnrun.ts '{"scene":"crowd-drift","entities":10000}'
// Prints one JSON object: { counts, cold, warm, bytesPerTick? }. Nothing is imported before the
// clock starts: B1's cold time includes loading the engine's modules.
import { fileURLToPath } from 'node:url';

export interface Case {
  /** tiny | crowd-drift | crowd-fall | solids | build-bytes | solve-examples */
  scene: string;
  entities?: number;
  /** solids: the grid of the solid index off (every box tested by every query). */
  flat?: boolean;
  /** Also measure the bytes allocated per tick (the first run of a crowd case). */
  alloc?: boolean;
  /** Small sizes: a check that it works. */
  quick?: boolean;
}
export interface Run { counts: Record<string, number | string>; cold: number; warm: number; bytesPerTick?: number }

const root = new URL('..', import.meta.url);
const at = (p: string): string => fileURLToPath(new URL(p, root));

export async function runCase(c: Case): Promise<Run> {
  if (c.scene === 'tiny') {
    // B1: from asking for the engine to the end of the first tick of a small scene, then again with all of it loaded.
    const t0 = performance.now();
    const { read } = await import('../src/run.ts');
    const { step, hash } = await import('../src/sim.ts');
    const { readFileSync } = await import('node:fs');
    const file = at('examples/bounce.kiln'), text = readFileSync(file, 'utf8');
    const w = read(text, file).world;
    step(w);
    const cold = performance.now() - t0;
    for (let i = 1; i < 900; i++) step(w);
    const counts = { entities: w.names.length, ticks: 900, hash: hash(w) };
    const again: number[] = [];
    for (let k = 0; k < 11; k++) {
      const t1 = performance.now();
      step(read(text, file).world);
      again.push(performance.now() - t1);
    }
    return { counts, cold, warm: again.sort((a, b) => a - b)[5] };
  }
  if (c.scene === 'crowd-drift' || c.scene === 'crowd-fall' || c.scene === 'solids') {
    // B2: ms per tick over the first 120 ticks of a world just made (cold) and over the 300 after (warm).
    const { crowd } = await import('./crowd.ts');
    const { step, hash, probe } = await import('../src/sim.ts');
    if (c.flat) probe.flat = true;
    const n = c.entities!;
    const w = c.scene === 'solids' ? crowd(n, 'statics') : crowd(n, c.scene === 'crowd-drift' ? 'drift' : 'fall');
    let t = performance.now();
    for (let i = 0; i < 120; i++) step(w);
    const cold = (performance.now() - t) / 120;
    t = performance.now();
    for (let i = 0; i < 300; i++) step(w);
    const warm = (performance.now() - t) / 300;
    const run: Run = { counts: { entities: n, ticks: 420, hash: hash(w) }, cold, warm };
    if (c.alloc) {
      const { median } = await import('./alloc.ts');
      run.bytesPerTick = median(() => { for (let i = 0; i < 20; i++) step(w); }, 20, c.quick ? 3 : 11);
    }
    return run;
  }
  if (c.scene === 'build-bytes') {
    // B5: ms to build a 2D Lite, a 3D Lite and (with the Rapier backend) a Standard game; the first build in this process is cold.
    const { build } = await import('../src/build.ts');
    const { copyFileSync, existsSync, mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const made: string[] = [];
    const temp = (stem: string): string => { const d = mkdtempSync(join(tmpdir(), stem)); made.push(d); return d; };
    const game = (files: string[]): string => {
      const d = temp('kilnbench-game-');
      for (const f of files) copyFileSync(at(`examples/${f}`), join(d, f));
      return d;
    };
    const games: [string, string, string][] = [['lite2d', game(['maze.kiln', 'platformer.kiln', 'hero.svg']), 'maze.kiln'], ['lite3d', game(['arena3d.kiln', 'gem.obj']), 'arena3d.kiln']];
    if (existsSync(at('backends/rapier/node_modules'))) games.push(['standard', at('examples'), 'tumble3d.kiln']);
    const counts: Record<string, number | string> = {};
    const all = (): number => {
      const t = performance.now();
      for (const [name, dir, scene] of games) {
        const b = build(join(dir, scene), temp('kilnbench-out-'));
        counts[`${name}.bytes`] = b.engineBytes;
        counts[`${name}.gzip`] = b.engineGzip;
        counts[`${name}.manifest`] = b.manifest;
      }
      return performance.now() - t;
    };
    try {
      const cold = all(), warm = all();
      return { counts, cold, warm };
    } finally {
      for (const d of made) rmSync(d, { recursive: true, force: true });
    }
  }
  if (c.scene === 'solve-examples') {
    // B6: seconds for `solve` on every example from nothing, in one thread; the first pass in this process is cold.
    const { command } = await import('../src/commands.ts');
    const { existsSync, readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = at('examples');
    let names = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort();
    const rapier = existsSync(at('backends/rapier/node_modules'));
    if (!rapier) names = names.filter((f) => !/physics=rapier/.test(readFileSync(join(dir, f), 'utf8')));
    if (c.quick) names = names.slice(0, 3);
    const counts: Record<string, number | string> = { examples: names.length, rapier: rapier ? 'yes' : 'no' };
    const pass = async (): Promise<number> => {
      const t = performance.now();
      let solved = 0, states = 0;
      for (const f of names) {
        const res = await command('solve', { file: join(dir, f), threads: 1 });
        const won = /ok solved tick=(\d+) states=(\d+)/.exec(res.text);
        if (won) { solved++; states += Number(won[2]); }
        counts[`states.${f.slice(0, -5)}`] = won ? Number(won[2]) : 'unsolved';
      }
      counts.solved = solved;
      counts.statesTotal = states;
      return (performance.now() - t) / 1000;
    };
    const cold = await pass(), warm = await pass();
    return { counts, cold, warm };
  }
  throw new Error(`kilnrun: no scene ${c.scene}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(await runCase(JSON.parse(process.argv[2]) as Case)) + '\n');
}
