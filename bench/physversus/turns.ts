// What a change to the physics costs, on a machine that is not quiet: two checkouts step the same scene in one process, a tick of the
// one and a tick of the other in turn, so that whatever else the machine does falls on both. A checkout against itself comes out within 1 to 2%
// a run, where processes in turn come out within 10 to 20 (#409).
//   node bench/physversus/turns.ts CHECKOUT_A CHECKOUT_B [--physics box3d|box2d] [--threads 1] [--runs 8] [--scene heap10000; in 2D yard10000]     B's times over A's
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { textOf } from './kiln.ts';
import { sceneOf } from './scenes.ts';

const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]!; };
const physics = opt('physics', 'box3d'), threads = opt('threads', '1'), runs = Number(opt('runs', '8')), scene = opt('scene', physics === 'box2d' ? 'yard10000' : 'heap10000'), [a, b] = args as [string, string];
if (process.env.TURNS) {
  const from = async (root: string): Promise<() => number> => {
    const at = (p: string): string => pathToFileURL(resolve(root, p)).href, { parseScene } = await import(at('src/scene.ts')), { step } = await import(at('src/sim.ts')), { loadBackend } = await import(at('src/physics.ts'));
    await loadBackend(physics);
    const w = parseScene(textOf(sceneOf(scene), physics)).world;
    return () => { const t = performance.now(); step(w); return performance.now() - t; };
  };
  const one = await from(a), two = await from(b), ms: [number[], number[]] = [[], []];
  for (let i = 0; i < 300; i++) if (i % 4 === 0 || i % 4 === 3) { ms[0].push(one()); ms[1].push(two()); } else { ms[1].push(two()); ms[0].push(one()); }
  process.stdout.write(JSON.stringify(ms), () => process.exit(0));
} else {
  if (!a || !b) { console.error('node bench/physversus/turns.ts CHECKOUT_A CHECKOUT_B [--physics box3d|box2d] [--threads 1] [--runs 8] [--scene heap10000]'); process.exit(2); }
  const got: [number[], number[]][] = [], at = (x: number[], p: number): number => x.slice().sort((m, n) => m - n)[Math.ceil(p * x.length) - 1]!;
  for (let i = 0; i < runs; i++) {
    // The one that is loaded first changes from run to run.
    const [p, q] = i % 2 ? [b, a] : [a, b], r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), p, q, '--physics', physics, '--scene', scene], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, TURNS: '1', KILN_PHYS_THREADS: threads } });
    if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
    // The first tick makes the world.
    const [x, y] = (JSON.parse(r.stdout) as [number[], number[]]).map((m) => m.slice(1)) as [number[], number[]];
    got.push(i % 2 ? [y, x] : [x, y]);
  }
  console.log(`${physics}, ${threads} thread(s), ${scene}, 300 ticks, ${runs} runs: B over A, the middle run and all`);
  for (const [name, f] of [['all ticks', (x: number[]) => x.reduce((m, n) => m + n, 0)], ['p50', (x: number[]) => at(x, 0.5)], ['p95', (x: number[]) => at(x, 0.95)]] as const) {
    const over = got.map(([x, y]) => f(y) / f(x)).sort((m, n) => m - n);
    console.log(`  ${name.padEnd(9)} ${over[runs >> 1]!.toFixed(3)}   ${over.map((x) => x.toFixed(2)).join(' ')}`);
  }
}
