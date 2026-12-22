// #529: a hero presses a crate or a ball into a wall or a corner of tiles. How deep it goes in at worst, in cells: over tiles, and over solids of the same shape.
//   node press.ts --root DIR --on rapier|box2d|box3d
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box2d');
const { parseScene } = await import(R + 'src/scene.ts'), { step, parseInput } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const at = (w: any, n: string, k: string): number => w.get(w.ids.get(n), 'pos')[k] / 65536, f = (v: number): string => String(+v.toFixed(4));
for (const deep of on === 'rapier' ? [false, true] : [on === 'box3d']) {
  const z = (v: number): string => (deep ? ` ${f(v)}` : ''), out: string[] = []; let tilesDeep: number[] = [], oneDeep: number[] = [];
  for (const S of [0.25, 0.5, 1, 2]) for (const size of [0.5, 0.8, 1.2]) for (const kind of ['', ' ball']) for (const side of ['left', 'right']) for (const n of [1, 2]) {
    const L = 14, rows = ['#............#', '#............#', '#............#', '##############'], solid = (name: string, x: number, y: number, w: number, h: number): string => `entity ${name}\n  pos ${f(x * S)} ${f(y * S)}${z(-2 * S)}\n  box ${f(w * S)} ${f(h * S)}${z(4 * S)}\n  solid\n`;
    const caps = deep ? `entity b\n  pos ${f(-S)} ${f(-9 * S)} ${f(-0.9 * S)}\n  box ${f(16 * S)} ${f(16 * S)} ${f(0.1 * S)}\n  solid\nentity h\n  pos ${f(-S)} ${f(-9 * S)} ${f(0.8 * S)}\n  box ${f(16 * S)} ${f(16 * S)} ${f(0.1 * S)}\n  solid\n` : '';
    const go = (ground: string): number => { let s = `world hz=60 gravity=0,${f(30 * S)} physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}${ground}${caps}entity hero\n  pos ${f(6.6 * S)} ${f(2.1 * S)}${z(-0.25 * S)}\n  box ${f(0.7 * S)} ${f(0.8 * S)}${z(0.5 * S)}\n  vel\n  body\n  ctrl ${f(5 * S)} ${f(12 * S)}\n`;
      for (let k = 0; k < n; k++) s += `entity c${k}\n  pos ${f((side === 'left' ? 4 - k * 1.5 : 9 + k * 1.5 - size / 2) * S)} ${f((3 - size) * S)}${z(-size * S / 2)}\n  box ${f(size * S)} ${f(size * S)}${z(size * S)}\n  rigid${kind}\n`;
      const w = parseScene(s).world, keys = parseInput(`20 ${side} down\n`); let worst = 0;
      for (let t = 0; t < 300; t++) { step(w, keys); if (t > 20) for (let k = 0; k < n; k++) { const x = at(w, `c${k}`, 'x') / S, y = at(w, `c${k}`, 'y') / S; worst = Math.max(worst, 1 - x, x + size - 13, y + size - 3); } } freeLink(w); return worst; };
    const a = go(`entity f\n  pos 0 0${z(-2 * S)}\n  tiles solid=# size=${S}${deep ? ` depth=${4 * S}` : ''}\n    ${rows.join('\n    ')}\n`), b = go(solid('l', 0, 0, 1, 4) + solid('r', 13, 0, 1, 4) + solid('m', 1, 3, 12, 1)); tilesDeep.push(a); oneDeep.push(b);
  }
  const s = (v: number[]): string => { const q = [...v].sort((a, b) => a - b); return `middle ${q[q.length >> 1]!.toFixed(3)}, 90% ${q[Math.floor(q.length * 0.9)]!.toFixed(3)}, most ${q.at(-1)!.toFixed(3)}, over 0.2: ${q.filter((x) => x > 0.2).length}`; };
  console.log(`${on} ${deep ? '3D' : '2D'}, ${tilesDeep.length} runs, tiles: ${s(tilesDeep)} | solids: ${s(oneDeep)}`);
}
process.exit(0);
