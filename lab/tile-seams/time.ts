// The times of a tile map with rigid bodies: node lab/tile-seams/time.ts ROOT  (ROOT: a checkout; alternate two of them, a new process each)
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const at = (f: string): string => pathToFileURL(resolve(process.argv[2], f)).href;
const { loadBackend, freeLink } = await import(at('src/physics.ts'));
const { parseScene } = await import(at('src/scene.ts'));
const { step } = await import(at('src/sim.ts'));
let seed = 7;
const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const map = (n: number, f: (r: number, c: number) => boolean): string => Array.from({ length: n }, (_, r) => '    ' + Array.from({ length: n }, (_, c) => (r === 0 || c === 0 || r === n - 1 || c === n - 1 || f(r, c) ? '#' : '.')).join('')).join('\n');
// A cave as platformers have them: noise smoothed five times.
function cave(n: number): string {
  let g = Array.from({ length: n }, () => Array.from({ length: n }, () => rnd() < 0.45));
  for (let k = 0; k < 5; k++) g = g.map((row, r) => row.map((_, c) => { let s = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) s += g[r + y]?.[c + x] ?? true ? 1 : 0; return s > 4; }));
  return map(n, (r, c) => g[r][c]);
}
const MAPS: Record<string, string> = {
  cave: cave(200),
  noise: map(200, () => rnd() < 0.35),
  rooms: map(200, (r, c) => (r % 10 === 0 && c % 10 !== 5) || (c % 10 === 0 && r % 10 !== 5)),
  ground: map(200, (r) => r > 100),
};
const med = (a: number[]): number => a.slice().sort((x, y) => x - y)[a.length >> 1], p95 = (a: number[]): number => a.slice().sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
const only = process.argv[3]?.split(',');
for (const on of only ?? ['box2d', 'box3d', 'rapier']) {
  await loadBackend(on);
  // Warm: a small world first.
  const deep = on === 'box3d';
  const scene = (rows: string, bodies: number): string => {
    const lines = rows.split('\n').map((l) => l.slice(4)), n = lines.length;
    let s = `world hz=60 gravity=${deep ? '0,-20' : '0,20'} physics=${on}\n${deep ? 'entity view\n  pos 0 20 0\n  eye 0 20 40\nentity ground\n  pos 0 -1 0\n  box 200 1 200\n  solid\n' : ''}entity map\n  pos 0 0${deep ? ' 0' : ''}\n  tiles solid=#${deep ? ' plane=xz depth=2' : ''}\n${rows}\n`, k = 0;
    for (let r = 1; r < n && k < bodies; r++) for (let c = 1; c < n && k < bodies; c += 1) if (lines[r][c] === '.' && (r * 7 + c * 3) % 5 === 0) s += `entity b${k++}\n  pos ${c + 0.1} ${deep ? `0.2 ${r + 0.1}` : r + 0.1}\n  box 0.8 0.8 0.8\n  rigid\n  vel ${(k % 5) - 2} 0 ${deep ? (k % 3) - 1 : 0}\n`;
    return s;
  };
  { const w = parseScene(scene(map(12, () => false), 10)).world; for (let i = 0; i < 60; i++) step(w); freeLink(w); }
  for (const [name, rows] of Object.entries(MAPS)) {
    const w = parseScene(scene(rows, 1000)).world, t: number[] = [];
    let t0 = performance.now(); step(w); const first = performance.now() - t0;
    for (let i = 0; i < 240; i++) { t0 = performance.now(); step(w); t.push(performance.now() - t0); }
    // Then a cell broken or built every tick, as a digging game does.
    const c = w.get(w.ids.get('map'), 'tiles'), d: number[] = [];
    for (let i = 0; i < 40; i++) {
      const l = c.rows.split('\n'), r = 60 + (i * 7) % 90, x = 30 + (i * 13) % 140;
      l[r] = l[r].slice(0, x) + (l[r][x] === '#' ? '.' : '#') + l[r].slice(x + 1);
      c.rows = l.join('\n');
      t0 = performance.now(); step(w); d.push(performance.now() - t0);
    }
    const bodies = [...(w.link.maps.values?.() ?? [])].map((m: { ids?: Int32Array }) => m.ids?.length)[0] ?? rows.split('#').length - 1;
    console.log([on, name, first.toFixed(1), med(t).toFixed(2), p95(t).toFixed(2), med(d).toFixed(2), Math.max(...d).toFixed(2), bodies].join(' '));
    freeLink(w);
  }
}
