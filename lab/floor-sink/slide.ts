// What sweeping slower bodies could spoil: how far a box or ball without friction slides over a floor of one box or of tiles, how
// high a ball that bounces comes back, and how deep what falls gets into the floor.
//   node lab/floor-sink/slide.ts [--physics box2d|box3d] [--root DIR]     (KILN_BOX2D_DIR, KILN_BOX3D_DIR: another build)
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href, physics = opt('--physics', 'box2d'), d3 = physics === 'box3d';
const { parseScene } = await import(new URL('src/scene.ts', root).href), { step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
await loadBackend(physics);
const z = (v: number): string => (d3 ? ` ${v}` : ''), ONE = 65536;
const head = (g: number): string => `world hz=60 gravity=0,${g} physics=${physics}\n${d3 ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}`;
const solid = `entity floor\n  pos -10 5${z(-5)}\n  box 200 1${z(10)}\n  solid\n`;
const tiles = Array.from({ length: 200 }, (_, i) => `entity f${i}\n  pos ${i - 10} 5${z(-5)}\n  box 1 1${z(10)}\n  solid\n`).join('');
const at = (w: any, f: string, c = 'pos'): number => (w.get(w.ids.get('b')!, c)[f] as number) / ONE;
let slid = 0, short = 0, worst = 1, hopped = 0;
for (const [name, floor] of [['solid', solid], ['tiles', tiles]] as const) for (const shape of ['box', 'ball']) for (const size of [0.5, 0.8, 1, 1.5]) for (const v of [5, 7, 9, 12, 14.5, 20, 30]) {
  const w = parseScene(`${head(20)}${floor}entity b\n  pos 0 ${5 - size}${z(-size / 2)}\n  box ${size} ${size}${z(size)}\n  rigid ${shape} friction=0\n  vel ${v} 0\n`).world;
  let top = 0; for (let t = 0; t < 120; t++) { step(w); top = Math.max(top, 5 - size - at(w, 'y')); }
  const part = at(w, 'x') / (v * 2); slid++; if (part < 0.98) { short++; console.log(`  short: ${name} ${shape} ${size} at ${v}: ${part.toFixed(3)}`); } if (top > 0.02) hopped++;
  worst = Math.min(worst, part); freeLink(w);
}
console.log(`${physics} slides ${slid}: short of 98% ${short}, least ${worst.toFixed(4)}, hopped over 0.02 ${hopped}`);
let deep = 0, more = 0, half = 0, n = 0; const back: string[] = [];
for (const drop of [1, 2, 3, 4, 5, 6, 8]) for (let k = 0; k < 24; k++) for (const size of [0.5, 1, 1.5]) {
  const w = parseScene(`${head(20)}${solid}entity b\n  pos 0 ${(5 - size - drop - k / 24).toFixed(4)}${z(-size / 2)}\n  box ${size} ${size}${z(size)}\n  rigid ball bounce=0.8\n`).world;
  let sink = 0, hit = false, high = Infinity; for (let t = 0; t < 150; t++) { step(w); const y = at(w, 'y'); sink = Math.max(sink, y + size - 5); if (at(w, 'y', 'vel') < 0) hit = true; if (hit) high = Math.min(high, y); }
  n++; deep = Math.max(deep, sink); if (sink > 0.1) more++; if (sink > 0.05) half++;
  if (k === 0 && size === 1) back.push(((5 - size - high) / drop).toFixed(3));
  freeLink(w);
}
console.log(`${physics} drops ${n}: more than 0.1 in the floor ${more}, 0.05 ${half}, deepest ${deep.toFixed(3)}; a bounce of 0.8 comes back to ${back.join(' ')} of its height`);
process.exit(0);
