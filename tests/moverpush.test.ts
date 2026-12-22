// What a rigid body does to a mover it runs into, presses on, lies on or rides, on every backend, against what the engine's own
// rule says (bench/physbench/pushgate.ts: the cases and where each number comes from), and a hero and
// plates over crates in 3D (bench/physbench/movergate3.ts). Until 2026-12-22 only Rapier was held to it, and on Box2D and Box3D a body that ran into the hero
// did not move it at all: the blow had the wrong sign.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const skip = (backend: string): string | false => backend === 'rapier' && !existsSync(here('../backends/rapier/node_modules')) ? 'npm ci --prefix backends/rapier' : false;
// Not right yet, and so held as they are (docs/MOVER-PUSH-2026-12-22.ko.md): Box2D's blow has the wrong sign, so only these come right
// there; and a load stops a lift and presses it away, on Rapier and Box3D (#382).
const RIGHT: Record<string, string[]> = { box2d: ["load of 1 on the hero's head", 'plate pacing along x (a body', 'three crates, one on another'] };
const WRONG: Record<string, string[]> = {
  rapier: ['plate pacing along x with', 'plate pacing along y', 'lift with a crate', 'three crates, one on another'],
  box3d: ['plate pacing along y', 'lift with a crate', 'three crates, one on another'],
};

for (const backend of ['rapier', 'box2d', 'box3d']) {
  test(`${backend}: ${backend === 'box2d' ? 'a body pushes the hero the wrong way yet (which cases come right)' : 'bodies move the hero as their weights say'}`, { skip: skip(backend) }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/pushgate.ts'), '--backends', backend], { encoding: 'utf8', timeout: 120_000 });
    const rows = r.stdout.split('\n').filter((l) => /\| (ok|\*\*off\*\*) \|$/.test(l));
    assert.equal(rows.length, 27, `${r.stdout}${r.stderr}`);
    const right = (l: string): boolean => RIGHT[backend]?.some((k) => l.includes(k)) ?? !WRONG[backend]!.some((k) => l.includes(k));
    assert.deepEqual(rows.filter((l) => l.endsWith('| ok |') !== right(l)), [], 'came out otherwise than listed');
  });
}

// Box3D's cast took a crate a few thousandths under the hero's feet, or beside a plate, for one ahead of it: 15 of these 60 heroes
// and 4 of these 18 plates stopped for good at the next crate of a row they stood on (Rapier: none).
for (const backend of ['rapier', 'box3d']) {
  test(`${backend}, 3D: a hero walks over a row of crates, and a plate paces just above one, without stopping for good`, { skip: skip(backend) }, () => {
    const gate = (only: string, runs: string, seed: string): string => spawnSync(process.execPath, [here('../bench/physbench/movergate3.ts'), '--physics', backend, '--only', only, '--runs', runs, '--seed', seed], { encoding: 'utf8', timeout: 120_000 }).stdout;
    const row = gate('row', '20', '0').trim().split('\n'), plate = gate('plate', '3', '2').trim().split('\n');
    assert.deepEqual(row, ['flush', 'jump', 'drop'].map((how) => `row, ${how}: stuck 0/20, deep 0/20`));
    assert.equal(plate.length, 6);
    for (const l of plate) assert.match(l, /: stopped 0\/3, deep 0\/3/);
  });
}

// A hero walks into two bodies and holds them against a wall, key down. Until 2026-12-22 the wall's answer to its own push came back to it as a
// blow (and it struck a ball's side that its sweep had passed by): with contacts as stiff as now it was thrown back 0.28 to 0.61 units here.
const BRACED: [string, string][] = [
  ['a crate and a ball', 'entity b0\n  pos 0.15 -0.9 -0.516\n  box 0.9 0.9 1.2\n  rigid box density=1.32\nentity b1\n  pos 1.25 -0.9 -0.719\n  box 0.9 0.9 0.9\n  rigid ball density=3.47\n'],
  ['two crates', 'entity b0\n  pos 0.15 -0.9 -0.841\n  box 0.9 0.9 1.2\n  rigid box density=0.76\nentity b1\n  pos 1.25 -0.9 -0.312\n  box 0.9 0.9 1.2\n  rigid box density=3.16\n'],
  ['a ball between crates', 'entity b0\n  pos 0.15 -0.9 -0.842\n  box 0.9 0.9 1.2\n  rigid box density=0.95\nentity b1\n  pos 1.25 -0.9 -0.266\n  box 0.9 0.9 0.9\n  rigid ball density=2.7\nentity b2\n  pos 2.35 -0.9 -0.755\n  box 0.9 0.9 1.2\n  rigid box density=1.92\n'],
];
test('box3d: a hero that presses bodies against a wall is not thrown back by them', async () => {
  const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
  await loadBackend('box3d');
  const keys = parseInput('10 right down\n');
  for (const [name, bodies] of BRACED) {
    const w = parseScene(`world hz=60 gravity=0,30 physics=box3d\nentity floor\n  pos -20 0 -20\n  box 40 1 40\n  solid\nentity wall\n  pos 4 -6 -6\n  box 1 6 12\n  solid\nentity hero\n  pos -1.4 -1 -0.4\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12 xz\n${bodies}`).world, hero = w.ids.get('hero')!;
    let far = -9, back = 0;
    for (let i = 0; i < 300; i++) { step(w, keys); const x = (w.get(hero, 'pos')!.x as number) / 65536; back = Math.max(back, far - x); far = Math.max(far, x); }
    freeLink(w);
    assert.ok(back < 0.15, `${name}: thrown back ${back.toFixed(2)}`);
    assert.ok(far > 0.5, `${name}: went only to ${far.toFixed(2)}`);
  }
});
