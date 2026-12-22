// Speed, 3D: the whole tick of a heap falling, new processes taken in turn, with exactly the settings whose quality compare.ts measures.
//   node bench/physversus/speed.ts [--runs 5] [--scenes a,b] [--threads 1,4] [--out FILE.jsonl]     nothing else may run
// Kiln is WASM in Node and its tick includes its own layer; PhysX is native code: two columns, never one figure. For each
// run the p95 and the slowest of all ticks but the first (which makes the bodies); the table gives the middle run (least to most).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { HEAPS, dynamics, plain } from './scenes.ts';

const opt = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const here = new URL('.', import.meta.url).pathname, deps = `${here}.deps`, runs = Number(opt('runs', '5')), lines: string[] = [];
type Side = [string, (id: string, th: number) => { ms: number[]; end: number[] }];
const px = (...a: (string | number)[]) => (id: string, th: number): { ms: number[]; end: number[] } => {
  const [ms, end] = execFileSync(`${deps}/physx`, [`${deps}/${id}.txt`, ...a.map(String), String(th)], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').map((l) => l.trim().split(' ').map(Number));
  return { ms, end };
};
const SIDES: Side[] = [
  ['Kiln 3D (WASM, box3d)', (id, th) => JSON.parse(execFileSync(process.execPath, [`${here}kiln.ts`, id, 'box3d', 'time'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, KILN_PHYS_THREADS: String(th) } }))],
  ['PhysX default (native)', px('pgs', 6, 1, 1, 0)], ['PhysX recommended (native)', px('tgs', 6, 1, 4, 0)],
];
const mid = (xs: number[]): string => { const a = [...xs].sort((x, y) => x - y), f = (x: number): string => x.toPrecision(3); return `${f(a[a.length >> 1])} (${f(a[0])}-${f(a[a.length - 1])})`; };
console.log('| scene | threads | side | p95 ms | slowest tick ms | deepest in the floor at the end, mm | crates out of the yard |\n|---|---:|---|---:|---:|---:|---:|');
for (const id of opt('scenes', Object.keys(HEAPS).join(',')).split(',')) {
  const s = HEAPS[id](), count = dynamics(s).length, edge = s.bodies[0].half[0];
  writeFileSync(`${deps}/${id}.txt`, plain(s));
  for (const th of opt('threads', '1,4').split(',').map(Number)) {
    const got = SIDES.map(() => ({ p95: [] as number[], max: [] as number[], deep: 0, out: 0 }));
    for (let r = 0; r < runs; r++) for (let k = 0; k < SIDES.length; k++) {
      const i = (k + r) % SIDES.length, { ms, end } = SIDES[i][1](id, th), a = ms.slice(1).sort((x, y) => x - y), g = got[i];
      if (ms.length !== s.ticks || end.length !== 13 * count) throw new Error(`${id} on ${SIDES[i][0]}: not a whole run`);
      const p95 = a[Math.ceil(0.95 * a.length) - 1], max = a[a.length - 1];
      g.p95.push(p95); g.max.push(max); g.deep = 0; g.out = 0;
      for (let c = 0; c < count; c++) {
        const [x, y, z, qx, qy, qz, qw] = end.slice(13 * c, 13 * c + 7);
        if (Math.abs(x) > edge || Math.abs(z) > edge || y < -1) { g.out++; continue; }
        const low = y - 0.5 * (Math.abs(2 * (qx * qy + qw * qz)) + Math.abs(1 - 2 * (qx * qx + qz * qz)) + Math.abs(2 * (qy * qz - qw * qx)));
        g.deep = Math.max(g.deep, -1000 * low);
      }
      lines.push(JSON.stringify({ scene: id, threads: th, side: SIDES[i][0], run: r, p95, max, deep: g.deep, out: g.out }));
    }
    got.forEach((g, i) => console.log(`| ${id} | ${th} | ${SIDES[i][0]} | ${mid(g.p95)} | ${mid(g.max)} | ${g.deep.toPrecision(3)} | ${g.out} |`));
  }
}
if (opt('out', '')) writeFileSync(opt('out', ''), lines.join('\n') + '\n');
