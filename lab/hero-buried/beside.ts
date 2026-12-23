// What falls past a hero's side (0 to 20 mm off, drifting towards it), and what is thrown at a hero that walks: does being swept against
// the hero hold it up? Ticks until it is on the floor, and how far it was from the hero 60 ticks after the blow.
//   node lab/hero-buried/beside.ts --root DIR
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--root'), root = pathToFileURL(resolve(i > 0 ? process.argv[i + 1]! : '.') + '/').href;
const { parseScene } = await import(new URL('src/scene.ts', root).href), { parseInput, step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
for (const physics of ['box2d', 'box3d']) {
  await loadBackend(physics); const deep = physics === 'box3d', z = deep ? -20 : 0;
  const val = (w: any, n: string, c: string, k: string): number => w.get(w.ids.get(n)!, c)[k] / 65536;
  for (const shape of ['box', 'ball']) {
    let ticks = 0, late = 0; const at: number[] = [], hx: number[] = [];
    for (let k = 0; k < 60; k++) {
      const gap = 0.001 * (k % 20), vx = -[0, 0.3, 1][Math.floor(k / 20)]!, fall = 3 + (k % 7);
      const w = parseScene(`world gravity=0,30 physics=${physics}\nentity floor\n  pos -20 0 ${z}\n  box 40 1 40\n  solid\nentity hero\n  pos 0 -3 0\n  box 0.8 3 0.8\n  vel\n  body\n  ctrl 4 12${deep ? ' xz' : ''}\nentity c\n  pos ${(0.8 + gap).toFixed(4)} ${-3.6 - fall} 0\n  box 0.6 0.6 0.6\n  rigid ${shape}\n  vel ${vx} 0\n`).world, none = parseInput('');
      let n = 0; while (n < 200 && val(w, 'c', 'pos', 'y') < -0.62) { step(w, none); n++; }
      ticks += n; if (n >= Math.sqrt((2 * (fall + 3)) / 30) * 60 + 6) late++; freeLink(w);
    }
    for (let k = 0; k < 60; k++) {
      const v = 5 + k * 0.6, w = parseScene(`world gravity=0,30 physics=${physics}\nentity floor\n  pos -20 0 ${z}\n  box 60 1 40\n  solid\nentity hero\n  pos 0 -1 0\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12${deep ? ' xz' : ''}\nentity c\n  pos 5 -1.2 0.1\n  box 0.6 0.6 0.6\n  rigid ${shape} density=${1 + (k % 3)}\n  vel ${-v} 0\n`.replace('-1.2 0.1', deep ? '-1.2 0.1' : '-1.2 0')).world, keys = parseInput(k % 2 ? '5 right down\n' : '');
      for (let n = 0; n < 120; n++) step(w, keys);
      at.push(val(w, 'c', 'pos', 'x')); hx.push(val(w, 'hero', 'pos', 'x')); freeLink(w);
    }
    const mean = (a: number[]): string => (a.reduce((p, q) => p + q, 0) / a.length).toFixed(2);
    console.log(`${physics} ${shape}: down the side, ${ticks} ticks in 60 falls, held up ${late}; thrown at it: body ends at ${mean(at)}, hero at ${mean(hx)} (mean of 60)`);
  }
}
process.exit(0);
