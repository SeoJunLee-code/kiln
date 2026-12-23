// What a real Standard game ships (scripts/gamesize.ts): each example built alone carries only the parts it uses,
// so a part one game needs (vertex colours, point and line models, post effects, a physics backend) does not
// reach the others. The Standard budget in tests/edition.test.ts holds the examples folder built whole. The test game of
// an optional part (tests/parts) is held the same way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sizes } from '../scripts/gamesize.ts';

const rapier = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url)));
// The parts each game uses, by what it names. A change here is a part leaking into a game, or a game losing one.
// Since #206 a box that `rot` or `quat` turns collides turned. `rot` or `quat` brings `turned` (the step's test of whether
// something meets such a box), and `turnbox` only where something does (2026-12-17): crane3d's and orrery3d's gem is a
// trigger a quat spins, gallery3d's crate and roll3d's ramp are turned solids; reach3d's reed is turned for show and
// tumble3d turns only rigid bodies. `round` (circles and polygons, built on turnbox) only where a scene names round or poly.
const PARTS: Record<string, string> = {
  avenue3d: '3d cascade', boulders3d: '3d cull gltf lod', crane3d: '3d parent turnbox turned', depot3d: '3d gltf vram', diamond3d: '3d round turnbox turned',
  fence3d: '3d post', gallery3d: '3d env gltf turnbox turned', glow3d: '3d gltf post', lamps3d: '3d gltf', lanterns3d: '3d cluster',
  mill3d: '3d arm round turnbox turned', nook3d: '3d post', orchard3d: '3d cull', orrery3d: '3d turnbox turned', quarry3d: '3d gltf rapier round turnbox turned',
  reach3d: '3d gltf pose turned', rig3d: '3d gltf pose', roll3d: '3d rapier rules turnbox turned', tumble3d: '3d gltf rapier turned',
  'proof/standard': '3d gltf hover nav rapier rules turnbox turned',
  // The test game of an optional part (tests/parts/NAME), built alone: the part comes with it and goes nowhere else.
  'parts/dof': '3d dof post', 'parts/fog': '3d fog', 'parts/gltfx': '3d gltf gltfx spot', 'parts/grade': '3d grade post',
  'parts/shade': '3d shade spot', 'parts/sign': '3d hover parent sign turned ui', 'parts/spot': '3d spot',
};

test('gamesize: each Standard game carries only its own parts, and one without a physics backend stays small', { skip: rapier ? false : 'the optional backend is not installed' }, () => {
  const rows = sizes();
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.game, r.parts.join(' ')])), PARTS);
  for (const r of rows) {
    // Without Rapier (4.37 MB of it) a Standard game is the 3D engine and a few parts: under 200,000 bytes.
    if (!r.parts.includes('rapier')) assert.ok(r.bytes < 200_000, `${r.game}: ${r.bytes} bytes with ${r.parts}`);
    assert.ok(r.gzip > 0 && r.gzip < r.bytes / 2, `${r.game}: gzip ${r.gzip} of ${r.bytes}`);
  }
});
