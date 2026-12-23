// What a tick costs in two checkouts, side by side: both run in this process and take every tick in turn, so what else the machine does falls
// on both. Crates of 0.4 to 1.4 that pour into a heap, or that stand in stacks of ten.
//   node lab/floor-sink/big.ts --old DIR [--new DIR] [--physics box2d|box3d] [--bodies 1000] [--scene pour|stacked] [--ticks 240] [--seeds 4]
// Per seed: the p50 and p95 of each and their ratios; then the same over all seeds' ticks, and how deep the deepest body was in the floor.
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const here = fileURLToPath(new URL('../../', import.meta.url)), physics = opt('--physics', 'box3d'), d3 = physics === 'box3d', bodies = Number(opt('--bodies', '1000')), scene = opt('--scene', 'pour'), ticks = Number(opt('--ticks', '240')), seeds = Number(opt('--seeds', '4'));
const load = async (dir: string): Promise<any> => {
  const root = pathToFileURL(resolve(dir) + '/').href, k = { ...await import(new URL('src/scene.ts', root).href), ...await import(new URL('src/sim.ts', root).href), ...await import(new URL('src/physics.ts', root).href) };
  await k.loadBackend(physics); return k;
};
const K = [await load(opt('--old', here)), await load(opt('--new', here))], ONE = 65536, z = (v: number): string => (d3 ? ` ${v.toFixed(3)}` : '');
function text(seed: number): string {
  let at = 7 + seed * 1009; const rnd = (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296; rnd();
  const stacks = Math.ceil(bodies / 10), side = d3 ? Math.ceil(Math.sqrt(stacks)) : stacks, wide = scene === 'stacked' ? side * 1.6 + 2 : d3 ? Math.ceil(Math.sqrt(bodies) * 1.2) : Math.ceil(bodies / 12) + 8, tall = 24;
  let t = `world gravity=0,30 physics=${physics}\n${d3 ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}entity floor\n  pos -10 0${z(-10)}\n  box ${wide + 20} 1${z(wide + 20)}\n  solid\n`;
  for (const [i, x] of [-2, wide + 1].entries()) t += `entity w${i}\n  pos ${x} -60${z(-10)}\n  box 1 60${z(wide + 20)}\n  solid\n`;
  if (d3) for (const [i, x] of [-2, wide + 1].entries()) t += `entity v${i}\n  pos -10 -60 ${x}\n  box ${wide + 20} 60 1\n  solid\n`;
  for (let i = 0; i < bodies; i++) {
    if (scene === 'stacked') { const s = Math.floor(i / 10); t += `entity c${i}\n  pos ${((s % side) * 1.6 + rnd() * 0.05).toFixed(3)} ${(-1 - (i % 10)).toFixed(3)}${z(Math.floor(s / side) * 1.6 + rnd() * 0.05)}\n  box 1 1${z(1)}\n  rigid\n`; }
    else t += `entity c${i}\n  pos ${(rnd() * (wide - 1.4)).toFixed(3)} ${(-2 - rnd() * tall).toFixed(3)}${z(rnd() * (wide - 1.4))}\n  box ${(0.4 + rnd()).toFixed(2)} ${(0.4 + rnd()).toFixed(2)}${z(0.4 + rnd())}\n  rigid\n`;
  }
  return t;
}
const all: number[][] = [[], []], at = (ms: number[], q: number): number => [...ms].sort((a, b) => a - b)[Math.floor(ms.length * q)]!;
const say = (what: string, ms: number[][]): void => console.log(`${physics} ${scene} ${bodies} ${what} p50 ${at(ms[0]!, 0.5).toFixed(3)} -> ${at(ms[1]!, 0.5).toFixed(3)} (${(at(ms[1]!, 0.5) / at(ms[0]!, 0.5)).toFixed(3)}x) p95 ${at(ms[0]!, 0.95).toFixed(3)} -> ${at(ms[1]!, 0.95).toFixed(3)} (${(at(ms[1]!, 0.95) / at(ms[0]!, 0.95)).toFixed(3)}x) sum ${(ms[1]!.reduce((a, b) => a + b) / ms[0]!.reduce((a, b) => a + b)).toFixed(3)}x`);
const deep = [0, 0];
for (let seed = 0; seed <= seeds; seed++) { // (seed 0 warms both up and is not said)
  const w = K.map((k) => k.parseScene(text(seed)).world), ms: number[][] = [[], []];
  for (let t = 0; t < (seed ? ticks : Math.min(ticks, 60)); t++) for (const j of (t + seed) % 2 ? [0, 1] : [1, 0]) {
    const a = performance.now(); K[j].step(w[j]); const b = performance.now() - a;
    if (t >= 10) ms[j]!.push(b);
    if (seed) for (let i = 0; i < bodies; i += 7) { const id = w[j].ids.get(`c${i}`), p = w[j].get(id, 'pos'), h = w[j].get(id, 'box'); const mid = (p.y + h.h / 2) / ONE, least = Math.min(h.w, h.h, d3 ? h.d : h.h) / 2 / ONE; deep[j] = Math.max(deep[j]!, mid + least); }
  }
  K.forEach((k, j) => k.freeLink(w[j]));
  if (seed) { say(`seed=${seed}`, ms); ms.forEach((m, j) => all[j]!.push(...m)); }
}
say('all', all);
console.log(`  into the floor, at least: ${deep.map((d) => d.toFixed(3)).join(' -> ')}`);
process.exit(0);
