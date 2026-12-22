// Compressed buffer views (EXT_/KHR_meshopt_compression, web/meshopt.ts): streams worked out by hand
// from the specification, streams made by the official encoder with what the official decoder makes of
// them (tests/meshopt.json), and rock.glb compressed (examples/rock.meshopt.glb) read as rock.glb is.
// Both fixtures come from scripts/meshopt.ts; the package it needs is not needed here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { lodOf } from '../src/lod.ts';
import { buildModel, loadGltf, splitGlb } from '../web/gltf.ts';
import { decodeIndices, decodeTriangles, decodeVertices, decodeView, unfilter } from '../web/meshopt.ts';

const at = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
const bytes = (...parts: (number | ArrayLike<number>)[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => (typeof p === 'number' ? [p] : [...Array.from(p)])));
const zeros = (n: number): number[] => new Array(n).fill(0);
const u32 = (b: Uint8Array): number[] => [...new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))];
const u16 = (b: Uint8Array): number[] => [...new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))];

test('meshopt vertex codec: each group mode, the example of the specification, the tail', () => {
  // 16 elements of 4 bytes after the element [100, 50, 0, 10] kept in the tail (padded to 32 bytes).
  const stream = bytes(0xa0,
    0x02, [0x17, 0x5f, 0xf0, 0xbc, 0x77, 0xa9, 0x21, 0x00, 0x34, 0xb5], // byte 0: 4-bit deltas, the specification's example
    0x00, // byte 1: all deltas 0
    0x03, new Array(16).fill(0x02), // byte 2: whole bytes, each +1
    0x01, [0x1b, 0, 0, 0], 0x10, // byte 3: 2-bit deltas 0, -1, +1 and a sentinel (+8), then zeros
    zeros(28), [100, 50, 0, 10]);
  const out = decodeVertices(stream, 16, 4);
  const column = (k: number): number[] => Array.from({ length: 16 }, (_, i) => out[i * 4 + k]);
  // -1 -4 -3 26 -91 0 -6 6 -4 -4 5 -5 1 -1 0 0, added up from 100 (in bytes).
  assert.deepEqual(column(0), [99, 95, 92, 118, 27, 27, 21, 27, 23, 19, 24, 19, 20, 19, 19, 19]);
  assert.deepEqual(column(1), new Array(16).fill(50));
  assert.deepEqual(column(2), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.deepEqual(column(3), [10, 9, 10, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18]);
  // Wrapping: 0 then 0xff is a delta of -1 (zigzag 1).
  assert.deepEqual([...decodeVertices(bytes(0xa0, 0x01, [0x40, 0, 0, 0], 0, 0, 0, zeros(28), [0, 0, 0, 0]), 2, 4)], [255, 0, 0, 0, 255, 0, 0, 0]);
  // A stream must end where the tail starts, and the header must be one this reader knows.
  assert.throws(() => decodeVertices(bytes(stream.subarray(0, 40), 0, stream.subarray(40)), 16, 4), /1 bytes left over/);
  assert.throws(() => decodeVertices(stream.subarray(0, 40), 16, 4), /cut short|too few/);
  assert.throws(() => decodeVertices(bytes(0xa1, stream.subarray(1)), 16, 4), /header 0xa1 is not 0xa0/);
  assert.throws(() => decodeVertices(bytes(0xa2, stream.subarray(1)), 16, 4, true), /header 0xa2 is not 0xa0 or 0xa1/);
  assert.throws(() => decodeVertices(bytes(0xb0, stream.subarray(1)), 16, 4), /header 0xb0/);
  assert.throws(() => decodeVertices(stream, 16, 6), /stride 6/);
});

test('meshopt index codecs: every triangle code, a restart, varints; the index sequence on two baselines', () => {
  const tris = bytes(0xe1,
    0xf0, // (next, next, next) from the table's 0x00
    0x00, // the newest edge (0,2), and next
    0x12, // the edge before it (3,2), and vertex 2 back
    0x0f, // the newest edge (3,1), and a vertex written out: +10 from last
    0x0e, // (3,10), last+1
    0x1d, // the edge before (11,10), last-1
    0xfe, // three vertices with the data byte 0x00: next starts over at 0
    0xff, // the first written out (+10), the second the newest vertex, the third written out (+280, two bytes)
    0xf1, // next, then the newest two vertices (the table's 0x12)
    [0x14, 0x00, 0x1f, 0x14, 0xb0, 0x04], // data
    [0x00, 0x12], zeros(14)); // the table
  const want = [0, 1, 2, 0, 2, 3, 3, 2, 1, 3, 1, 10, 3, 10, 11, 11, 10, 10, 0, 1, 2, 20, 2, 300, 3, 300, 20];
  assert.deepEqual(u32(decodeTriangles(tris, want.length, 4)), want);
  assert.deepEqual(u16(decodeTriangles(tris, want.length, 2)), want);
  assert.throws(() => decodeTriangles(bytes(tris.subarray(0, 16), 0, tris.subarray(16)), want.length, 4), /1 bytes left over/);
  assert.throws(() => decodeTriangles(bytes(0xe0, tris.subarray(1)), want.length, 4), /header 0xe0 is not 0xe1/);
  assert.throws(() => decodeTriangles(tris, 26, 4), /multiple of 3/);
  assert.throws(() => decodeTriangles(tris, want.length, 1), /stride 1/);

  // 5 (+5 on 0), 100 (+100 on 1, two bytes), 6 (+1 on 0), 99 (-1 on 1), 70000 (+69994 on 0, three bytes).
  const seq = bytes(0xd1, 0x14, [0x91, 0x03], 0x04, 0x03, [0xa8, 0x8b, 0x11], zeros(4));
  assert.deepEqual(u32(decodeIndices(seq, 5, 4)), [5, 100, 6, 99, 70000]);
  assert.deepEqual(u16(decodeIndices(seq, 5, 2)), [5, 100, 6, 99, 70000 & 0xffff]);
  assert.throws(() => decodeIndices(seq, 4, 4), /3 bytes left over/);
  assert.throws(() => decodeIndices(bytes(0xd0, seq.subarray(1)), 5, 4), /header 0xd0 is not 0xd1/);
});

test('meshopt filters, by the formulas of the specification', () => {
  const run = (filter: string, stride: number, input: Int8Array | Int16Array | Int32Array | Uint8Array, khr = false): Uint8Array => {
    const b = new Uint8Array(input.buffer.slice(0));
    unfilter(b, b.length / stride, stride, filter, khr);
    return b;
  };
  // Octahedral: 1.0 in K bits (127 for 8, 15 for 5) gives K; the 4th component passes through.
  assert.deepEqual([...new Int8Array(run('OCTAHEDRAL', 4, Int8Array.of(0, 0, 127, 33, 127, 0, 127, -1, 15, 0, 15, 7, 64, -64, 127, 0)).buffer)],
    [0, 0, 127, 33, 127, 0, 0, -1, 127, 0, 0, 7, 90, -90, -1, 0]); // the last one folded back from the lower half
  assert.deepEqual([...new Int16Array(run('OCTAHEDRAL', 8, Int16Array.of(0, 32767, 32767, -5)).buffer)], [0, 32767, 0, -5]);
  // Quaternion: the 4th is 1.0 in K bits but for the two lowest, which name the largest component (written last, as w).
  assert.deepEqual([...new Int16Array(run('QUATERNION', 8, Int16Array.of(0, 0, 0, (32767 & ~3) | 2, 2047, 0, 0, 2044)).buffer)], [0, 0, 32767, 0, 23170, 23170, 0, 0]);
  // Exponential: 2^e * m.
  assert.deepEqual([...new Float32Array(run('EXPONENTIAL', 4, Int32Array.of((-2 << 24) | 3, (1 << 24) | 0xfffffb, 0, (-100 << 24) | 1)).buffer)], [0.75, -10, 0, Math.fround(2 ** -100)]);
  // Colour (KHR only): YCoCg, alpha's top bit gives K.
  assert.deepEqual([...run('COLOR', 4, Uint8Array.of(100, 10, 0xfb, 0xff, 21, 0, 0, 0x3f), true)], [115, 95, 95, 255, 85, 85, 85, 255]);
  assert.throws(() => run('COLOR', 4, Uint8Array.of(0, 0, 0, 0xff)), /filter COLOR is not one of NONE, OCTAHEDRAL, QUATERNION, EXPONENTIAL$/);
  assert.throws(() => run('QUATERNION', 4, Int8Array.of(0, 0, 0, 0)), /QUATERNION does not take stride 4/);
  assert.throws(() => run('OCTAHEDRAL', 12, Int8Array.from(zeros(12))), /stride 12/);
  assert.throws(() => run('WAVELET', 4, Int8Array.of(0, 0, 0, 0)), /WAVELET/);
  assert.throws(() => decodeView(bytes(0xd1, 0, zeros(4)), 1, 4, 'INDICES', 'OCTAHEDRAL'), /takes no filter/);
  assert.throws(() => decodeView(bytes(0xd1, 0, zeros(4)), 1, 4, 'POINTS'), /mode POINTS/);
});

test('meshopt: what the official encoder writes reads back as the official decoder reads it (tests/meshopt.json)', () => {
  const { vectors } = JSON.parse(readFileSync(at('tests/meshopt.json'), 'utf8'));
  const names = vectors.map((v: any) => v.name).join('\n');
  for (const want of ['v0 floats, two blocks', 'v1 shorts (32-bit XOR, rotated)', 'octahedral', 'quaternion', 'exponential', 'color', 'triangles 16-bit', 'indices 32-bit']) assert.ok(names.includes(want), want);
  for (const v of vectors) {
    const src = new Uint8Array(Buffer.from(v.src, 'base64')), want = new Uint8Array(Buffer.from(v.out, 'base64'));
    const got = decodeView(src, v.count, v.stride, v.mode, v.filter, v.khr);
    if (['OCTAHEDRAL', 'QUATERNION', 'COLOR'].includes(v.filter)) {
      // These are specified to one unit in the last place.
      const read = (b: Uint8Array, i: number): number => (v.stride === 8 ? new DataView(b.buffer, b.byteOffset)[v.filter === 'COLOR' ? 'getUint16' : 'getInt16'](i * 2, true) : v.filter === 'COLOR' ? b[i] : (b[i] << 24) >> 24);
      for (let i = 0; i < got.length / (v.stride === 8 ? 2 : 1); i++) assert.ok(Math.abs(read(got, i) - read(want, i)) <= 1, `${v.name}: value ${i} is ${read(got, i)}, not ${read(want, i)}`);
    } else assert.deepEqual(got, want, v.name);
  }
  // The 32-bit XOR channel with a rotation is in there (version 1's channel mode 2, rotated by 5).
  const xor = vectors.find((v: any) => v.name.startsWith('v1 shorts')), src = Buffer.from(xor.src, 'base64');
  assert.deepEqual([src[0], src[src.length - 1]], [0xa1, 0x52]);
  // Version 1 is KHR_meshopt_compression's: under EXT_meshopt_compression it is refused.
  assert.throws(() => decodeView(new Uint8Array(src), xor.count, xor.stride, 'ATTRIBUTES', 'NONE', false), /header 0xa1 is not 0xa0/);
});

test('meshopt: rock.meshopt.glb reads as rock.glb, its fallback buffer never fetched', async () => {
  const asked: string[] = [];
  const fetchFile = async (uri: string): Promise<Uint8Array> => { asked.push(uri); throw new Error('no files'); };
  const file = new Uint8Array(readFileSync(at('examples/rock.meshopt.glb')));
  const { json } = splitGlb(file);
  assert.deepEqual([json.extensionsRequired, json.buffers[1].uri, json.buffers[1].extensions.EXT_meshopt_compression.fallback], [['EXT_meshopt_compression'], undefined, true]);
  assert.deepEqual(json.bufferViews.slice(1).map((v: any) => [v.extensions.EXT_meshopt_compression.mode, v.extensions.EXT_meshopt_compression.filter ?? 'NONE']),
    [['ATTRIBUTES', 'NONE'], ['ATTRIBUTES', 'OCTAHEDRAL'], ['ATTRIBUTES', 'NONE'], ['TRIANGLES', 'NONE']]);
  const plain = await loadGltf(new Uint8Array(readFileSync(at('examples/rock.glb'))), fetchFile);
  const packed = await loadGltf(file, fetchFile);
  assert.deepEqual([asked, packed.warnings, packed.parts.length, packed.textures.length], [[], [], plain.parts.length, plain.textures.length]);
  assert.deepEqual(packed.images[0].bytes, plain.images[0].bytes);
  // The same triangles with the same winding; the encoder may start one at another corner. Positions and uvs
  // are kept exactly; normals went through the 8-bit octahedral filter.
  const a = plain.parts[0].data, b = packed.parts[0].data;
  assert.equal(b.length, a.length);
  let turned = 0, normal = 0;
  for (let t = 0; t < a.length / 24; t++) {
    const r = [0, 1, 2].find((r) => [0, 1, 2].every((k) => [0, 1, 2, 6, 7].every((c) => a[(t * 3 + k) * 8 + c] === b[(t * 3 + ((k + r) % 3)) * 8 + c])));
    assert.ok(r !== undefined, `triangle ${t} differs`);
    if (r) turned++;
    for (let k = 0; k < 3; k++) for (const c of [3, 4, 5]) normal = Math.max(normal, Math.abs(a[(t * 3 + k) * 8 + c] - b[(t * 3 + ((k + r) % 3)) * 8 + c]));
  }
  assert.ok(turned > 0 && normal > 0 && normal < 0.025, `${turned} triangles turned, normals off by ${normal}`);

  // As a .gltf whose fallback buffer names a file (not fetched either), under KHR_meshopt_compression's name (version 0 is its too).
  const { bin } = splitGlb(file);
  const khr = JSON.parse(JSON.stringify(json).replaceAll('EXT_meshopt_compression', 'KHR_meshopt_compression'));
  khr.buffers[0].uri = `data:application/octet-stream;base64,${Buffer.from(bin!).toString('base64')}`;
  khr.buffers[1].uri = 'rock.bin';
  const named = await loadGltf(new TextEncoder().encode(JSON.stringify(khr)), fetchFile);
  assert.deepEqual([asked, named.warnings, named.parts[0].data], [[], [], b]);

  // Levels of detail (`sky lod`, src/lod.ts) are made from the decoded views too: as many corners kept at each level.
  assert.equal(lodOf(at('examples/rock.meshopt.glb')).length, lodOf(at('examples/rock.glb')).length);

  // A broken stream says which view; an extension still unknown is still warned about.
  const broken = file.slice(), view = json.bufferViews[1].extensions.EXT_meshopt_compression;
  broken[28 + new DataView(file.buffer).getUint32(12, true) + view.byteOffset] = 0xa7;
  await assert.rejects(loadGltf(broken, fetchFile), /buffer view 1: meshopt: vertex data header 0xa7 is not 0xa0/);
  const other = buildModel({ asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression', 'KHR_draco_mesh_compression'], extensionsRequired: ['EXT_meshopt_compression', 'KHR_draco_mesh_compression'] }, [], []);
  assert.deepEqual(other.warnings.filter((w) => w.includes('extension')), ['requires extension KHR_draco_mesh_compression, which is not supported: the model may be wrong or empty']);
});
