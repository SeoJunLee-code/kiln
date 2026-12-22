// What a rigid body does to a mover it runs into, presses on, lies on or rides, on every backend, against what the engine's own
// rule says (bench/physbench/pushgate.ts: the cases and where each number comes from). Until 2026-12-22 only Rapier was held to it,
// and on Box2D and Box3D a body that ran into the hero did not move it at all: the blow had the wrong sign.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
// Box2D's cast does not see a body it starts against (docs/BOX2D-MOVERS-2026-12-22.ko.md, 2): a lift goes on into a crate it holds to a roof.
const KNOWN: Record<string, string[]> = { box2d: ['lift with a crate of 2 under a roof'] };

for (const backend of ['rapier', 'box2d', 'box3d']) {
  const skip = backend === 'rapier' && !existsSync(here('../backends/rapier/node_modules')) ? 'npm ci --prefix backends/rapier' : false;
  test(`${backend}: bodies move the hero as their weights say, and a load neither presses a lift down nor stops it`, { skip }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/pushgate.ts'), '--backends', backend], { encoding: 'utf8', timeout: 120_000 });
    const rows = r.stdout.split('\n').filter((l) => /\| (ok|\*\*off\*\*) \|$/.test(l));
    assert.equal(rows.length, 27, `${r.stdout}${r.stderr}`);
    const off = rows.filter((l) => l.endsWith('**off** |'));
    assert.deepEqual(off.filter((l) => !KNOWN[backend]?.some((k) => l.includes(k))), []);
    // A known one that comes right leaves the list.
    assert.equal(off.length, KNOWN[backend]?.length ?? 0, off.join('\n'));
  });
}
