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
// Since #206 `rot` or `quat` brings `round` (turned boxes collide turned), so a 3D game that turns a box carries it.
const PARTS: Record<string, string> = {
  avenue3d: '3d cascade', boulders3d: '3d cull gltf lod', crane3d: '3d parent round', depot3d: '3d gltf vram', diamond3d: '3d round',
  fence3d: '3d post', gallery3d: '3d env gltf round', glow3d: '3d gltf post', lamps3d: '3d gltf', lanterns3d: '3d cluster',
  mill3d: '3d round', nook3d: '3d post', orchard3d: '3d cull', orrery3d: '3d round', quarry3d: '3d gltf rapier round',
  reach3d: '3d gltf pose round', rig3d: '3d gltf pose', roll3d: '3d rapier round rules', tumble3d: '3d gltf rapier round',
  'proof/standard': '3d gltf nav rapier round rules',
  // The test game of an optional part (tests/parts/NAME), built alone: the part comes with it and goes nowhere else.
  'parts/dof': '3d dof post', 'parts/fog': '3d fog', 'parts/grade': '3d grade post',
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
