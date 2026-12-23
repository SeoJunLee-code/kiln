// A model's triangles as a rigid body's shape (`rigid hull`, `rigid mesh`): read with the
// readers the 3D view draws with (web/mesh.ts for OBJ, web/gltf.ts for glTF), so that the
// shape is the model as drawn, fitted to the unit cube with y down. Only its corners are
// taken, and equal corners made one. Everything here is reading and IEEE arithmetic
// (no Math.sin and the like), so every machine makes the same shape from the same file.
// A part: a game ships it only if some scene has such a body (src/build.ts).
import { shaped } from './rigid.ts';
import type { World } from './world.ts';
import { KilnFail } from './scene.ts';
import type { Shape } from './physics.ts';

/** The models that rigid bodies take their shape from (`rigid hull`, `rigid mesh`), by the name `sprite mesh=` gives. */
export const MODELS = new Map<string, Shape>();

/**
 * The corners of the model a body takes its shape from (`rigid hull`, `rigid mesh`), fitted to its box as the
 * 3D view fits it, from the centre; with its triangles. Undefined for a body of any other shape.
 */
export function modelShape(w: World, id: number, half: number[]): { pts: number[]; tris: Uint32Array } | undefined {
  const shape = w.get(id, 'rigid')?.shape;
  if (shape !== 'hull' && shape !== 'mesh') return undefined;
  const mesh = w.get(id, 'sprite')?.mesh as string | undefined, model = mesh ? MODELS.get(mesh) : undefined;
  if (!model) {
    throw new KilnFail([{
      code: 'K130', file: 'scene', line: 0, msg: `rigid shape=${shape} on '${w.names[id]}': ${mesh ? `its model '${mesh}' is not loaded` : 'it has no sprite mesh='}`,
      hint: 'loadBackend loads the models a scene names when it is given the scene text',
    }]);
  }
  const pts = new Array<number>(model.pts.length);
  for (let i = 0; i < pts.length; i += 3) {
    pts[i] = (model.pts[i] - 0.5) * 2 * half[0];
    pts[i + 1] = (model.pts[i + 1] - 0.5) * 2 * half[1];
    pts[i + 2] = (model.pts[i + 2] - 0.5) * 2 * half[2];
  }
  return { pts, tris: model.tris };
}
shaped.of = modelShape;

/** The models a scene's rigid bodies take their shape from: the mesh of each entity or prefab whose rigid line says hull or mesh. */
export function shapeModels(sceneText: string): string[] {
  const names = new Set<string>();
  for (const block of sceneText.split(/^(?=\S)/m)) {
    if (!/^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m.test(block)) continue;
    const mesh = /^\s+sprite\b.*\smesh=(\S+)/m.exec(block)?.[1];
    if (mesh) names.add(mesh);
  }
  return [...names].sort();
}

/** Read the models of `shapeModels` into MODELS; by default from disk, beside the scene `file`. */
export async function loadShapes(sceneText: string, file: string, read?: (path: string) => Promise<Uint8Array>): Promise<void> {
  read ??= async (path: string): Promise<Uint8Array> => {
    const { readFile } = await import('node:fs/promises'), { dirname, resolve } = await import('node:path');
    return new Uint8Array(await readFile(resolve(dirname(file), path)));
  };
  for (const mesh of shapeModels(sceneText)) {
    try {
      MODELS.set(mesh, await readShape(mesh, read));
    } catch (e) {
      throw new KilnFail([{ code: 'K130', file, line: 0, msg: `model '${mesh}', which a rigid body takes its shape from, could not be read: ${(e as Error).message.split('\n')[0]}` }]);
    }
  }
}

/** The shape of the model `path` (as the scene names it); `read` gives the bytes of a file by a path from the scene's folder. */
export async function readShape(path: string, read: (path: string) => Promise<Uint8Array>): Promise<Shape> {
  const bytes = await read(path);
  // Triangles one after another, `stride` numbers a corner, its position first.
  let data: Float32Array[], stride: number;
  if (/\.(gltf|glb)$/i.test(path)) {
    const { loadGltf } = await import('../web/gltf.ts');
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    data = (await loadGltf(bytes, (uri) => read(dir + uri))).parts.map((p) => p.data);
    stride = 8;
  } else {
    const { parseObj } = await import('../web/mesh.ts');
    data = [parseObj(new TextDecoder().decode(bytes))];
    stride = 6;
  }
  const index = new Map<string, number>(), said = new Set<string>(), pts: number[] = [], tris: number[] = [];
  const corner = (d: Float32Array, at: number): number => {
    const key = `${d[at]},${d[at + 1]},${d[at + 2]}`;
    let i = index.get(key);
    if (i === undefined) {
      index.set(key, i = pts.length / 3);
      pts.push(d[at], d[at + 1], d[at + 2]);
    }
    return i;
  };
  for (const d of data) {
    for (let t = 0; t + 3 * stride <= d.length; t += 3 * stride) {
      const a = corner(d, t), b = corner(d, t + stride), c = corner(d, t + 2 * stride);
      // A triangle with two corners the same has no face.
      if (a === b || b === c || a === c) continue;
      // A model with a front and a back to every face says the same three corners twice: one is kept, and it is a sheet, met from both sides.
      const three = [a, b, c].sort((p, q) => p - q).join();
      if (said.has(three)) continue;
      said.add(three);
      tris.push(a, b, c);
    }
  }
  if (!tris.length) throw new Error('it has no triangles');
  return { pts: new Float32Array(pts), tris: new Uint32Array(tris) };
}
