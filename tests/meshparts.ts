// Parts for the mesh checks: a unit cube, whole and broken in each way `check` names, as GLB bytes.
// tests/meshcheck.test.ts checks the codes; bench/meshcheck.ts times them and prints the table.
export const P = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
// Twelve faces, wound counter-clockwise seen from outside.
export const CUBE = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]];

/** A GLB of one mesh: positions and triangles (16-bit indices); `badIndex` points one past the vertices, `truncate` cuts the file short. */
export function glb(positions: number[][], faces: number[][], opts: { badIndex?: boolean; truncate?: boolean } = {}): Uint8Array {
  const pos = new Float32Array(positions.flat()), idx = new Uint16Array(faces.flat());
  if (opts.badIndex) idx[0] = 999;
  const pad = (n: number): number => (n + 3) & ~3;
  const bin = new Uint8Array(pad(pos.byteLength) + pad(idx.byteLength));
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pad(pos.byteLength));
  const lo = [0, 1, 2].map((a) => Math.min(...positions.map((p) => p[a]))), hi = [0, 1, 2].map((a) => Math.max(...positions.map((p) => p[a])));
  const json = {
    asset: { version: '2.0', generator: 'kiln tests' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: pad(pos.byteLength), byteLength: idx.byteLength, target: 34963 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length, type: 'VEC3', min: lo, max: hi },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
  };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const j = new TextEncoder().encode(text), total = 12 + 8 + j.length + 8 + bin.length;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(j, 20);
  dv.setUint32(20 + j.length, bin.length, true); dv.setUint32(24 + j.length, 0x004e4942, true); out.set(bin, 28 + j.length);
  return opts.truncate ? out.subarray(0, total - 20) : out;
}

const flip = (f: number[]): number[] => [f[0], f[2], f[1]];
const moved = P.map(([x, y, z]) => [x + 3, y, z]);
export const CASES: { name: string; glb: Uint8Array; want: string[] }[] = [
  { name: 'whole', glb: glb(P, CUBE), want: [] },
  { name: 'hole', glb: glb(P, CUBE.slice(0, 10)), want: ['K371'] },
  // A thin fin on one edge of the cube: that edge then has three faces.
  { name: 'fin', glb: glb([...P, [0.5, -1, -1]], [...CUBE, [0, 1, 8], [1, 0, 8]]), want: ['K372'] },
  { name: 'flat', glb: glb([...P, [2, 0, 0]], [...CUBE, [0, 1, 8]]), want: ['K373'] },
  { name: 'turned', glb: glb(P, [flip(CUBE[0]), ...CUBE.slice(1)]), want: ['K374'] },
  { name: 'two', glb: glb([...P, ...moved], [...CUBE, ...CUBE.map((f) => f.map((i) => i + 8))]), want: ['K375'] },
  { name: 'inside-out', glb: glb(P, CUBE.map(flip)), want: ['K376'] },
];

