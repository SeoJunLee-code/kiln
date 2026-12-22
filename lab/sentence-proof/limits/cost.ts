// What one tick, one draw list, one copy and one state hash cost, per game. Reads only.
const t00 = performance.now();
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { games } from '../../../proof/mutation/mutants.ts';
import { Game } from '../../../src/prove.ts';
import { cloneWorld } from '../../../src/solve.ts';
import { hash, step, parseInput } from '../../../src/sim.ts';
import { parseScene } from '../../../src/scene.ts';
import { splitInput } from '../../../src/run.ts';
import { boundsOf, screenOf } from '../../../src/screen.ts';
const med = (x: number[]) => x.sort((a, b) => a - b)[x.length >> 1], p95 = (x: number[]) => x.sort((a, b) => a - b)[Math.floor(x.length * .95)];
console.log(`import ms ${(performance.now() - t00).toFixed(0)} (process up ${performance.now().toFixed(0)})`);
const R = fileURLToPath(new URL('../../../', import.meta.url));
const list = [...games(R).map((g) => ({ name: g.name, dir: g.from, scene: g.main })), { name: 'spec/S1', dir: R + 'proof/spec-checks/S1', scene: 'main.kiln' }, { name: 'spec/S2', dir: R + 'proof/spec-checks/S2', scene: 'race.kiln' }, { name: 'spec/S4', dir: R + 'proof/spec-checks/S4', scene: 'life.kiln' }];
console.log('| game | physics | things | open ms | step ms med | p95 | draw list ms | copy ms | hash ms |');
const only = process.argv[2];
const { loadBackend, physicsOf } = await import('../../../src/physics.ts'), { loadMods } = await import('../../../src/load.ts');
for (const g of list) {
  if (only && !g.name.includes(only)) continue;
  try {
    const t0 = performance.now(), f = join(g.dir, g.scene), text = readFileSync(f, 'utf8');
    await loadBackend(physicsOf(text), f, text, async (p: string) => new Uint8Array(readFileSync(join(g.dir, p))));
    const mods = await loadMods(text, f), w = parseScene(text, g.scene).world; w.pre = mods.pre; w.post = mods.post;
    const b = boundsOf(w), open = performance.now() - t0, inp = f.replace(/\.kiln$/, '.input');
    const script = existsSync(inp) ? parseInput(splitInput(readFileSync(inp, 'utf8')).input, inp) : undefined;
    const s: number[] = [], d: number[] = [], c: number[] = [], h: number[] = [];
    for (let i = 0; i < 600; i++) {
      let t = performance.now(); step(w, script); s.push(performance.now() - t);
      if (i % 6 === 0) { t = performance.now(); screenOf(w, b, { width: 960, height: 540 }); d.push(performance.now() - t); t = performance.now(); if (!w.physics) cloneWorld(w); c.push(performance.now() - t); t = performance.now(); hash(w); h.push(performance.now() - t); }
    }
    console.log(`| ${g.name} | ${physicsOf(text) ?? '-'} | ${w.query('pos').length} | ${open.toFixed(1)} | ${med(s).toFixed(4)} | ${p95(s).toFixed(4)} | ${med(d).toFixed(3)} | ${med(c).toFixed(3)} | ${med(h).toFixed(3)} |`);
  } catch (e) { console.log(`| ${g.name} | error ${(e as Error).message.split('\n')[0]} |`); }
}
