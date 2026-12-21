// How long `kiln check part.glb` takes on a large part, and what it catches.
//   node bench/meshcheck.ts [--segments N]   (default 512: a torus of 2·N·2N = 1,048,576 triangles)
// Prints the median of 3 runs of the whole check (validator + shape) and of the shape alone,
// then a table of the broken parts in tests/meshcheck.test.ts and the codes each got.
import { performance } from 'node:perf_hooks';
import { checkMesh, shape, validatorInstalled } from '../src/meshcheck.ts';
import { CASES, glb } from '../tests/meshparts.ts';

const arg = process.argv.indexOf('--segments'), N = arg > 0 ? Number(process.argv[arg + 1]) : 512;
const U = N * 2, V = N, R = 1, r = 0.3;
const pos: number[][] = [], faces: number[][] = [];
for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
  const a = (i / U) * 2 * Math.PI, b = (j / V) * 2 * Math.PI;
  pos.push([(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)]);
}
const at = (i: number, j: number): number => (i % U) * V + (j % V);
for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
  faces.push([at(i, j), at(i, j + 1), at(i + 1, j)], [at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)]);
}
// Indices past 65535 need 32 bits: the test's maker writes 16, so the large part is written here.
const big = glb32(pos, faces);
const none = async (): Promise<Uint8Array> => { throw new Error('no external files'); };
const median = (xs: number[]): number => xs.sort((x, y) => x - y)[1];
const whole: number[] = [], alone: number[] = [];
let last;
for (let k = 0; k < 3; k++) {
  let t0 = performance.now();
  last = await checkMesh(big, 'torus.glb', none);
  whole.push(performance.now() - t0);
}
const tris = new Float64Array(faces.length * 9);
faces.forEach((f, i) => f.forEach((v, c) => { for (let a = 0; a < 3; a++) tris[i * 9 + c * 3 + a] = Math.fround(pos[v][a]); }));
for (let k = 0; k < 3; k++) { const t0 = performance.now(); shape(tris, 'torus.glb'); alone.push(performance.now() - t0); }
console.log(`torus triangles=${faces.length} bytes=${big.length} validator=${validatorInstalled() ? 'yes' : 'no'}`);
console.log(`check ms median=${median(whole).toFixed(0)} runs=${whole.map((x) => x.toFixed(0)).join(',')}`);
console.log(`shape ms median=${median(alone).toFixed(0)} runs=${alone.map((x) => x.toFixed(0)).join(',')}`);
console.log(`codes=${[...last!.errors, ...last!.warnings].map((d) => d.code).join(',') || 'none'} watertight=${last!.stats.watertight} shells=${last!.stats.shells}`);

const broken: [string, Uint8Array, string[]][] = [
  ...CASES.map((c) => [c.name, c.glb, c.want] as [string, Uint8Array, string[]]),
  ['index past vertices', glb([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]], { badIndex: true }), ['K377']],
  ['file cut short', glb([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 1, 2]], { truncate: true }), ['K377']],
];
console.log('\n| part | wanted | got | caught |\n|---|---|---|---|');
let caught = 0;
for (const [name, bytes, want] of broken) {
  const m = await checkMesh(bytes, `${name}.glb`, none);
  const got = [...new Set([...m.errors, ...m.warnings].map((d) => d.code).filter((c) => c !== 'K378' && c !== 'K379' && !(want.length && c === 'K371' && want[0] === 'K377')))].sort();
  const ok = want.every((c) => got.includes(c)) && (want.length > 0 || got.length === 0);
  caught += ok ? 1 : 0;
  console.log(`| ${name} | ${want.join(' ') || '(none)'} | ${got.join(' ') || '(none)'} | ${ok ? 'yes' : 'no'} |`);
}
console.log(`\ncaught ${caught}/${broken.length}`);

function glb32(positions: number[][], tris: number[][]): Uint8Array {
  const p = new Float32Array(positions.flat()), idx = new Uint32Array(tris.flat());
  const bin = new Uint8Array(p.byteLength + idx.byteLength);
  bin.set(new Uint8Array(p.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), p.byteLength);
  const lo = [0, 1, 2].map((a) => positions.reduce((m, q) => Math.min(m, Math.fround(q[a])), Infinity));
  const hi = [0, 1, 2].map((a) => positions.reduce((m, q) => Math.max(m, Math.fround(q[a])), -Infinity));
  let text = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: p.byteLength, target: 34962 }, { buffer: 0, byteOffset: p.byteLength, byteLength: idx.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: positions.length, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' }],
  });
  while (text.length % 4) text += ' ';
  const j = new TextEncoder().encode(text), total = 28 + j.length + bin.length, out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  dv.setUint32(20 + j.length, bin.length, true); dv.setUint32(24 + j.length, 0x004e4942, true); out.set(bin, 28 + j.length);
  return out;
}
