// What a rigid body does to a mover it runs into, presses on, lies on or rides, on every backend, against what the engine's own
// rule says (bench/physbench/pushgate.ts: the cases and where each number comes from), and lifts with crates in 3D
// (bench/physbench/movergate3.ts). Until 2026-12-22 only Rapier was held to it, and on Box2D and Box3D a body that ran into the hero
// did not move it at all: the blow had the wrong sign.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const skip = (backend: string): string | false => backend === 'rapier' && !existsSync(here('../backends/rapier/node_modules')) ? 'npm ci --prefix backends/rapier' : false;
// Box2D's blow still has the wrong sign (docs/MOVER-PUSH-2026-12-22.ko.md): only these come right. Every case does on the others.
const ONLY: Record<string, string[]> = { box2d: ["load of 1 on the hero's head", 'plate pacing along x (a body', 'three crates, one on another'] };

for (const backend of ['rapier', 'box2d', 'box3d']) {
  test(`${backend}: ${ONLY[backend] ? 'a body pushes the hero the wrong way yet (which cases come right)' : 'bodies move the hero as their weights say, and a load neither presses a lift down nor stops it'}`, { skip: skip(backend) }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/pushgate.ts'), '--backends', backend], { encoding: 'utf8', timeout: 120_000 });
    const rows = r.stdout.split('\n').filter((l) => /\| (ok|\*\*off\*\*) \|$/.test(l));
    assert.equal(rows.length, 27, `${r.stdout}${r.stderr}`);
    const only = ONLY[backend], wrong = rows.filter((l) => l.endsWith('| ok |') !== (!only || only.some((k) => l.includes(k))));
    assert.deepEqual(wrong, [], 'came out otherwise than listed');
  });
}

for (const backend of ['rapier', 'box3d']) {
  test(`${backend}, 3D: a lift that goes along and up keeps its crates and its way, and stops under one a roof holds though another lies free`, { skip: skip(backend) }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/movergate3.ts'), '--physics', backend, '--only', 'lift', '--runs', '6'], { encoding: 'utf8', timeout: 120_000 });
    const cell = (name: string): string => r.stdout.split('\n').find((l) => l.startsWith(`lift, ${name}`)) ?? r.stderr;
    for (const on of [1, 3]) {
      assert.match(cell(`along, up and down, ${on} on it`), /fell 0\/6, deep 0\/6, carried 0\/6, held 0\/6/);
      assert.match(cell(`under a roof, ${on} on it`), /fell 0\/2, deep 0\/2/);
    }
    assert.match(cell('two crates, a roof over one'), /deep 0\/6/);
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
