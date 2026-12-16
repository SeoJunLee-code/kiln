// How game/race.input was found: it holds the arrow keys a person would to
// take the player's car through `path` (x,z points, as `car path=` reads them), tick by tick from
// what it sees, and writes down what it held as an input file. Replayed with `kiln run`, that
// input plays the same race: the input is the evidence, this is only how it was found.
import { readFileSync } from 'node:fs';
import { ONE, mul, sinCos } from '../../../src/fx.ts';
import { loadBackend, physicsOf } from '../../../src/physics.ts';
import '../../../src/run.ts';
import { parseScene } from '../../../src/scene.ts';
import { step } from '../../../src/sim.ts';
import type { World } from '../../../src/world.ts';

/** Drive `car` of the scene in `file` through `points` (in units) for `ticks`; `wait`: ticks before the keys start. */
export async function drive(file: string, car: string, points: [number, number][], ticks: number, opts: { wait?: number; until?: (w: World) => boolean } = {}): Promise<{ input: string; world: World }> {
  const text = readFileSync(file, 'utf8');
  await loadBackend(physicsOf(text), file);
  const w = parseScene(text, file).world, id = w.ids.get(car)!, lines: string[] = [];
  let aim = 0;
  for (let t = 0; t < ticks; t++) {
    const want = new Set<string>();
    if (t >= (opts.wait ?? 0)) {
      const c = w.get(id, 'car')!, p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
      const mx = (p.x as number) + ((b.w as number) >> 1), mz = (p.z as number) + ((b.d as number) >> 1);
      let [tx, tz] = points[aim % points.length].map((n) => n * ONE);
      if (Math.abs(tx - mx) + Math.abs(tz - mz) < 2.5 * ONE) { aim++; [tx, tz] = points[aim % points.length].map((n) => n * ONE); }
      const [s, k] = sinCos(c.dir as number), dx = tx - mx, dz = tz - mz;
      const ahead = mul(s, dx) - mul(k, dz), side = mul(k, dx) + mul(s, dz);
      if (Math.abs(side) * 12 > Math.abs(dx) + Math.abs(dz)) want.add(side > 0 ? 'right' : 'left');
      want.add(ahead < Math.abs(side) && (c.speed as number) > 6 * ONE ? 'down' : 'up');
    }
    for (const k of ['up', 'down', 'left', 'right']) {
      if (want.has(k) && !w.pressed.has(k)) { w.pressed.add(k); lines.push(`${t} ${k} down`); }
      if (!want.has(k) && w.pressed.has(k)) { w.pressed.delete(k); lines.push(`${t} ${k} up`); }
    }
    step(w);
    if (opts.until?.(w)) break;
  }
  return { input: lines.join('\n') + '\n', world: w };
}
