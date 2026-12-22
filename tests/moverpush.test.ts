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
// Not right yet, and so held as they are (docs/MOVER-PUSH-2026-12-22.ko.md): a load stops a lift and presses it away (#382).
const WRONG: Record<string, string[]> = {
  rapier: ['plate pacing along x with', 'plate pacing along y', 'lift with a crate', 'three crates, one on another'],
  box2d: ['plate pacing along x with', 'plate pacing along y', 'lift with a crate'],
  box3d: ['plate pacing along y', 'lift with a crate', 'three crates, one on another'],
};

for (const backend of ['rapier', 'box2d', 'box3d']) {
  test(`${backend}: bodies move the hero as their weights say`, { skip: skip(backend) }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/pushgate.ts'), '--backends', backend], { encoding: 'utf8', timeout: 120_000 });
    const rows = r.stdout.split('\n').filter((l) => /\| (ok|\*\*off\*\*) \|$/.test(l));
    assert.equal(rows.length, 27, `${r.stdout}${r.stderr}`);
    const right = (l: string): boolean => !WRONG[backend]!.some((k) => l.includes(k));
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

// On Box2D the hero sank into the crate it walked on, or through it: more than 0.1 deep in 200 of 360 runs, and in 72 of 300 rooms.
test('box2d: a hero walks over a row of crates and through rooms of them without getting into one', () => {
  const gate = (only: string, runs: string): string[] => spawnSync(process.execPath, [here('../bench/physbench/movergate.ts'), '--only', only, '--runs', runs, '--seed', '4'], { encoding: 'utf8', timeout: 120_000 }).stdout.trim().split('\n');
  const row = gate('row', '20').filter((l) => l.startsWith('row crates')), sum = (k: string, all: string[]): number => all.reduce((n, l) => n + Number(new RegExp(`${k}=(\\d+)`).exec(l)![1]), 0);
  assert.equal(row.length, 6);
  assert.ok(sum('stuck', row) <= 1 && sum('deep', row) <= 1, row.join('\n'));
  const rooms = gate('rooms', '60');
  assert.ok(sum('0.1', rooms) <= 30 && sum('leapt over 0.15 in a tick', rooms) <= 3, rooms.join('\n'));
  assert.equal(sum('hero inside a body', gate('push', '24')), 0);
});

const ROWS = [[30, 0.87, 1, 1.517, 60], [40, 0.94, 4, 1.528, 2], [25, 0.82, 1, 1.487, 60], [40, 1.11, 4, 1.235, 2], [20, 1.21, 1, 1.091, 60], [20, 0.83, 4, 1.162, 2], [40, 0.53, 4, 1.255, 60], [30, 0.63, 4, 1.505, 2]];
// It jumps onto eight crates that stand side by side and walks along them. The corner of the next one, level with its feet, took it for a blow
// from above: the crate flew up as high as the ceiling.
test('box2d: a hero that walks along a row of crates throws none of them up', async () => {
  const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
  await loadBackend('box2d');
  for (const [g, h, d, x, go] of ROWS) {
    const w = parseScene(`world gravity=0,${g} physics=box2d\nentity floor\n  pos 0 9\n  box 20 1\n  solid\nentity hero\n  pos ${x} 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n${Array.from({ length: 8 }, (_, i) => `entity c${i}\n  pos ${3 + i} ${(9 - h!).toFixed(4)}\n  box 1 ${h}\n  rigid density=${d}\n`).join('')}`).world;
    const keys = parseInput(`${go} right down\n${go! + 6} up down\n${go! + 26} up up\n`);
    let high = 0;
    for (let n = 0; n < go! + 300; n++) { step(w, keys); for (let i = 0; i < 8; i++) high = Math.max(high, 9 - h! - (w.get(w.ids.get(`c${i}`)!, 'pos')!.y as number) / 65536); }
    freeLink(w);
    assert.ok(high < 0.3, `gravity ${g}, crates ${h} high: one went ${high.toFixed(2)} up`);
  }
});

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
