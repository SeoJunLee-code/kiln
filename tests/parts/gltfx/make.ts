// Writes lit.gltf, the model of the test game of the part `gltfx` (src/build.ts): one small file that uses each glTF
// extension the part reads, its buffer and images inline. tests/gltfx.test.ts checks the reader against hand-worked
// values of this model and that the file is what this script writes.
//
//   node tests/parts/gltfx/make.ts          write lit.gltf
//   (import) gltfx()                        the file's text
//
// The model, in its own units (y up):
//   floor  a 2 x 2 square at y = 0, positions as 16-bit integers scaled by its node (0.01), normals as normalized bytes,
//          uv as normalized unsigned bytes (KHR_mesh_quantization); its base colour texture is a 2x2 WebP image, with
//          a PNG for readers without WebP (EXT_texture_webp), moved, turned a quarter and stretched (KHR_texture_transform)
//   wall   a 1 x 2 upright square at z = 0, drawn without light (KHR_materials_unlit) and glowing 4 times its emissive
//          colour (KHR_materials_emissive_strength)
//   bulb   a red point light of 9 candela, one unit along x of a node at y = 1 turned a quarter about y: at (0, 1, -1)
//   spot   a green spot light of 2 candela reaching 4, at (1, 2, 1), its node turned -45 degrees about x: it shines down
//          and to -z, (0, -1, -1) / sqrt 2, 1 radian across (outer angle 0.5), fading from 0.2 off its way
//   sun    a white directional light of 0.5 lux, at (-1, 0, -1)
// (KHR_lights_punctual.) The box of it all is x -1..1, y 0..2, z -1..1.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEBP = 'UklGRiwAAABXRUJQVlA4TB8AAAAvAUAAAB8gEEjeHzqN+RcQFPwf3fxHZA/gBgwR/Q8BAA==';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DA8J+BkYHh////DAAe9gT9Ce00PgAAAABJRU5ErkJggg==';

export function gltfx(): string {
  const bytes: number[] = [], views: object[] = [];
  // A view of its own for each accessor, at a multiple of 4.
  const view = (data: DataView, stride?: number): number => {
    while (bytes.length % 4) bytes.push(0);
    views.push({ buffer: 0, byteOffset: bytes.length, byteLength: data.byteLength, ...(stride ? { byteStride: stride } : {}) });
    bytes.push(...new Uint8Array(data.buffer));
    return views.length - 1;
  };
  const make = (n: number, f: (d: DataView) => void): DataView => { const d = new DataView(new ArrayBuffer(n)); f(d); return d; };
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // Floor: int16 positions padded to 8 bytes, int8 normals and uint8 uv padded to 4 (vertex attributes are 4-aligned).
  const floorPos = view(make(32, (d) => corners.forEach(([x, z], i) => { d.setInt16(i * 8, x * 100, true); d.setInt16(i * 8 + 4, z * 100, true); })), 8);
  const floorNormal = view(make(16, (d) => corners.forEach((_, i) => d.setInt8(i * 4 + 1, 127))), 4);
  const floorUv = view(make(16, (d) => corners.forEach(([x, z], i) => { d.setUint8(i * 4, x > 0 ? 255 : 0); d.setUint8(i * 4 + 1, z > 0 ? 255 : 0); })), 4);
  const index = view(make(12, (d) => [0, 2, 1, 1, 2, 3].forEach((v, i) => d.setUint16(i * 2, v, true))));
  const wallPos = view(make(48, (d) => [[-0.5, 0], [0.5, 0], [-0.5, 2], [0.5, 2]].forEach(([x, y], i) => { d.setFloat32(i * 12, x, true); d.setFloat32(i * 12 + 4, y, true); })));
  const json = {
    asset: { version: '2.0', generator: 'tests/parts/gltfx/make.ts' },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_texture_webp', 'KHR_texture_transform', 'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_lights_punctual'],
    extensionsRequired: ['KHR_mesh_quantization'],
    extensions: { KHR_lights_punctual: { lights: [
      { name: 'bulb', type: 'point', color: [1, 0.2, 0.1], intensity: 9 },
      { name: 'spot', type: 'spot', color: [0.2, 1, 0.3], intensity: 2, range: 4, spot: { innerConeAngle: 0.2, outerConeAngle: 0.5 } },
      { name: 'sun', type: 'directional', intensity: 0.5 },
    ] } },
    scene: 0,
    scenes: [{ nodes: [0, 1, 2, 4, 5] }],
    nodes: [
      { name: 'floor', mesh: 0, scale: [0.01, 0.01, 0.01] },
      { name: 'wall', mesh: 1 },
      { name: 'arm', translation: [0, 1, 0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2], children: [3] },
      { name: 'bulb', translation: [1, 0, 0], extensions: { KHR_lights_punctual: { light: 0 } } },
      { name: 'spot', translation: [1, 2, 1], rotation: [-Math.sin(Math.PI / 8), 0, 0, Math.cos(Math.PI / 8)], extensions: { KHR_lights_punctual: { light: 1 } } },
      { name: 'sun', translation: [-1, 0, -1], extensions: { KHR_lights_punctual: { light: 2 } } },
    ],
    meshes: [
      { name: 'floor', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] },
      { name: 'wall', primitives: [{ attributes: { POSITION: 4 }, indices: 3, material: 1 }] },
    ],
    materials: [
      { name: 'tiles', doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.8, baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { offset: [0.25, 0.5], rotation: Math.PI / 2, scale: [2, 3] } } } } },
      { name: 'glass', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.2, 0.6, 1, 1], metallicFactor: 0 }, emissiveFactor: [1, 0.5, 0.25], extensions: { KHR_materials_unlit: {}, KHR_materials_emissive_strength: { emissiveStrength: 4 } } },
    ],
    textures: [{ source: 1, sampler: 0, extensions: { EXT_texture_webp: { source: 0 } } }],
    samplers: [{ magFilter: 9728 }],
    images: [{ mimeType: 'image/webp', uri: `data:image/webp;base64,${WEBP}` }, { mimeType: 'image/png', uri: `data:image/png;base64,${PNG}` }],
    accessors: [
      { bufferView: floorPos, componentType: 5122, count: 4, type: 'VEC3', min: [-100, 0, -100], max: [100, 0, 100] },
      { bufferView: floorNormal, componentType: 5120, normalized: true, count: 4, type: 'VEC3' },
      { bufferView: floorUv, componentType: 5121, normalized: true, count: 4, type: 'VEC2' },
      { bufferView: index, componentType: 5123, count: 6, type: 'SCALAR' },
      { bufferView: wallPos, componentType: 5126, count: 4, type: 'VEC3', min: [-0.5, 0, 0], max: [0.5, 2, 0] },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}` }],
  };
  return JSON.stringify(json, null, 1) + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(fileURLToPath(new URL('lit.gltf', import.meta.url)), gltfx());
