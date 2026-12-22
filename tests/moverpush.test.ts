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

// A hero walks along bodies whose tops are level, crates with balls and drums between (the review of #409, `row.ts`: these of its 300). Driven
// over a ball it squeezed it against the floor, took the floor's answer for a blow, and gave that back to the ball: it flew up into the hero.
test('box3d: a hero that walks over balls does not squeeze them up into itself', async () => {
  const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
  await loadBackend('box3d');
  const keys = parseInput('30 right down\n'), ONE = 65536;
  for (const k of [4, 69, 78, 86, 111, 116, 127, 151, 157, 250, 266]) {
    let a = (k * 2654435761) >>> 0;
    const r = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const h = 0.2 + 0.3 * r(), speed = 1 + 6 * r(), fall = r() < 0.5 ? 0 : 1.2 * r(), hx = r() < 0.5 ? 0.15 : 0.4, balls: string[] = [];
    let text = `world hz=60 gravity=0,${(15 + 25 * r()).toFixed(2)} physics=box3d\nentity floor\n  pos -20 0 -20\n  box 60 1 40\n  solid\n`, x = -1.5;
    for (let i = 0; x < 6; i++) {
      const kind = i && r() < 0.34 ? (r() < 0.5 ? 'ball' : 'cylinder') : 'box', half = kind === 'ball' ? h : 0.25 + 0.45 * r(), z = kind === 'box' ? 1 : half;
      text += `entity b${i}\n  pos ${x.toFixed(4)} ${(-2 * h).toFixed(4)} ${(-z).toFixed(4)}\n  box ${(2 * half).toFixed(4)} ${(2 * h).toFixed(4)} ${(2 * z).toFixed(4)}\n  rigid ${kind} density=${(0.5 + 4 * r()).toFixed(2)}\n`;
      if (kind === 'ball') balls.push(`b${i}`);
      x += 2 * half;
    }
    const w = parseScene(`${text}entity hero\n  pos ${-1.05 - hx} ${(-2 * h - 1.005 - fall).toFixed(4)} -0.4\n  box ${2 * hx} 1 0.8\n  vel\n  body\n  ctrl ${speed.toFixed(2)} 8 xz\n`).world, size = [hx, 0.5, 0.4];
    let deep = 0;
    for (let n = 0; n < 480; n++) {
      step(w, keys);
      const p: any = w.get(w.ids.get('hero')!, 'pos'), at = [p.x, p.y, p.z].map((q: number, i) => q / ONE + size[i]!);
      for (const b of balls) { const c: any = w.get(w.ids.get(b)!, 'pos'); deep = Math.max(deep, h - Math.hypot(...[c.x, c.y, c.z].map((q: number, i) => Math.max(Math.abs(q / ONE + h - at[i]!) - size[i]!, 0)))); }
    }
    freeLink(w);
    assert.ok(deep < 0.1, `row ${k}: ${deep.toFixed(2)} inside a ball`);
  }
});
