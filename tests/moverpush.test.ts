// What a rigid body does to a mover it runs into, presses on, lies on or rides, on every backend, against what the engine's own
// rule says (bench/physbench/pushgate.ts: the cases and where each number comes from), and a hero and
// plates over crates in 3D (bench/physbench/movergate3.ts). Until 2026-12-22 only Rapier was held to it, and on Box2D and Box3D a body that ran into the hero
// did not move it at all: the blow had the wrong sign.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { parseInput, step } from '../src/sim.ts';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
const skip = (backend: string): string | false => backend === 'rapier' && !existsSync(here('../backends/rapier/node_modules')) ? 'npm ci --prefix backends/rapier' : false;
for (const backend of ['rapier', 'box2d', 'box3d']) {
  test(`${backend}: bodies move the hero as their weights say`, { skip: skip(backend) }, () => {
    const r = spawnSync(process.execPath, [here('../bench/physbench/pushgate.ts'), '--backends', backend], { encoding: 'utf8', timeout: 120_000 });
    const rows = r.stdout.split('\n').filter((l) => /\| (ok|\*\*off\*\*) \|$/.test(l));
    assert.equal(rows.length, 27, `${r.stdout}${r.stderr}`);
    assert.deepEqual(rows.filter((l) => !l.endsWith('| ok |')), []);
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

// What lies on a lift goes with it. Until 2026-12-23 the load stopped the lift, or was crushed by it under a roof: a crate was lost in 182 of 480
// rides in 3D, and 291 lifts did not get where they were sent.
for (const [phys, gate] of [['box2d', 'movergate'], ['box3d', 'movergate3'], ['rapier', 'movergate3']] as const) {
  test(`${phys}: a lift gets where it goes, and no crate falls off it or is pressed into it`, { skip: skip(phys) }, () => {
    const lines = spawnSync(process.execPath, [here(`../bench/physbench/${gate}.ts`), '--physics', phys, '--only', phys === 'box2d' ? 'carry' : 'lift', '--runs', '12', '--seed', '1'], { encoding: 'utf8', timeout: 120_000 }).stdout.trim().split('\n').filter((l) => !/speed 5|puts that/.test(l));
    assert.ok(lines.length >= 7, lines.join('\n'));
    const each = (what: RegExp): number => lines.reduce((n, l) => n + Number(what.exec(l)?.[1] ?? 0), 0);
    assert.equal(each(/ (?:fell=|fell )(\d+)/), 0, lines.join('\n'));
    // (A crate that was thrown up as the lift turned is in it by 0.109 for the one tick it comes down in, in one of 60 rides past a ledge.)
    assert.ok(each(/ (?:sunk>0\.1=|deep )(\d+)/) <= 1, lines.join('\n'));
  });
}

// Under a roof the lift has no room for a hero with a crate on its head: it turns round where the crate meets the roof. It looked over its own load
// for a roof and not over the hero's, went on, and the hero was pressed out from under the crate, up to half a unit in one tick.
for (const phys of ['box2d', 'box3d', 'rapier'] as const) {
  test(`${phys}: a lift under a roof turns round before it presses the hero and the crate on its head together`, { skip: skip(phys) }, async () => {
    const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
    await loadBackend(phys);
    const z = phys === 'box2d' ? ['', '', '', '', '', '', '', ''] : [' -2', ' 4', ' -8', ' 16', ' -0.4', ' 0.8', ' -0.3', ' 0.6'];
    for (const speed of [1, 2.5, 4]) for (const x of [-0.5, -0.3, -0.1]) {
      const w = parseScene(`world gravity=0,30 physics=${phys}\nentity lift\n  pos -2 0${z[0]}\n  box 4 0.5${z[1]}\n  solid\n  vel\n  pace y -6 0 ${speed}\nentity roof\n  pos -8 -7${z[2]}\n  box 16 1${z[3]}\n  solid\nentity hero\n  pos -0.4 -1${z[4]}\n  box 0.8 1${z[5]}\n  vel\n  body\n  ctrl 4 12\nentity crate\n  pos ${x} -3${z[6]}\n  box 0.6 0.6${z[7]}\n  rigid\n`).world, keys = parseInput('');
      const at = (name: string, k: string): number => (w.get(w.ids.get(name)!, 'pos')![k] as number) / 65536;
      let side = 0, top = 0;
      for (let n = 0; n < 900; n++) { step(w, keys); side = Math.max(side, Math.abs(at('hero', 'x') + 0.4)); if (at('crate', 'y') < at('hero', 'y') - 0.5) top = Math.min(top, at('lift', 'y')); }
      freeLink(w);
      assert.ok(side < 0.1, `lift at ${speed}, crate at ${x}: the hero went ${side.toFixed(3)} aside`);
      // While the crate is on his head (thrown up and down long enough, it can fall off): the roof's underside is at -6, the crate 0.6 high, the hero 1.
      assert.ok(top > -4.41 && top < -4.4 + speed / 60 + 0.03, `lift at ${speed}, crate at ${x}: it went up to ${top.toFixed(3)}, there is room to -4.4`);
    }
  });
}

// A hero rides a lift up and a crate falls on its head, and one on the lift beside it. The lift took the hero on into the crate, which then lay
// 0.1 to 0.7 inside it for the rest of the way: no blow ahead, it was taken for one that the hero goes by, and the hero was put there, not driven.
for (const phys of ['box2d', 'box3d', 'rapier']) {
  test(`${phys}: a crate that falls on a hero who rides a lift up goes up on its head, not into it, nor into the lift`, { skip: skip(phys) }, async () => {
    const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
    await loadBackend(phys);
    const z = phys === 'box2d' ? ['', '', '', ''] : [' -2', ' 4', ' -0.4', ' 0.8'];
    for (const [speed, from] of [[1, -4], [2, -3], [3, -6], [4, -9]]) {
      const crate = (name: string, x: number): string => `entity ${name}\n  pos ${x} ${from}${z[2]}\n  box 0.6 0.6${z[3]}\n  rigid density=2\n`;
      const w = parseScene(`world gravity=0,30 physics=${phys}\nentity lift\n  pos -2 0${z[0]}\n  box 4 0.5${z[1]}\n  solid\n  vel\n  pace y -8 0 ${speed}\nentity hero\n  pos -0.4 -1${z[2]}\n  box 0.8 1${z[3]}\n  vel\n  body\n  ctrl 4 12\n${crate('head', -0.3)}${crate('side', 1)}`).world, keys = parseInput('');
      const y = (n: string): number => (w.get(w.ids.get(n)!, 'pos')!.y as number) / 65536;
      let head = -9, side = -9, last = 0;
      for (let n = 0; n < 480 / speed!; n++) { step(w, keys); head = Math.max(head, y('head') + 0.6 - y('hero')); side = Math.max(side, y('side') + 0.6 - y('lift')); last = y('hero') - y('head') - 0.6; }
      freeLink(w);
      // (Rapier sweeps nothing at this speed: what falls is in what it falls on for a tick or two.)
      const deep = phys === 'rapier' ? 0.2 : 0.05;
      assert.ok(head < deep && side < deep, `lift at ${speed}: ${head.toFixed(3)} into the hero, ${side.toFixed(3)} into the lift`);
      assert.ok(Math.abs(last) < 0.03, `lift at ${speed}: the crate ends ${last.toFixed(3)} over the hero's head`);
    }
  });
}

// What a hero shoves takes that much from what it stands on. Before, a plank on ice with a crate on it that the hero walked into went off
// ever faster, 295 units in 6 seconds, and so did a tilted crate that the hero on its top walked against.
for (const phys of ['rapier', 'box2d', 'box3d']) {
  test(`${phys}: a hero on a plank on ice does not drive it by pushing what is on it`, { skip: skip(phys) }, async () => {
    await loadBackend(phys);
    const z = (v: number): string => (phys === 'box2d' ? '' : ` ${v}`);
    for (const turn of [1, -1]) {
      const at = (x: number, wide: number): number => (turn > 0 ? x : -x - wide);
      const w = parseScene(`world gravity=0,30 physics=${phys}\n${z(0) && 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n'}entity g\n  pos -300 10${z(-10)}\n  box 600 1${z(20)}\n  solid\n  surface friction=0\nentity plank\n  pos ${at(0, 6)} 9.5${z(0)}\n  box 6 0.5${z(2)}\n  rigid\nentity hero\n  pos ${at(1, 0.8)} 8.5${z(0.6)}\n  box 0.8 1${z(0.8)}\n  vel\n  body\n  ctrl 4 12\nentity c\n  pos ${at(3, 1)} 8.5${z(0.5)}\n  box 1 1${z(1)}\n  rigid friction=0.6 density=6\n`).world;
      const x = (n: string): number => (w.get(w.ids.get(n)!, 'pos')!.x as number) / 65536, keys = parseInput(`10 ${turn > 0 ? 'right' : 'left'} down`);
      let fast = 0;
      for (let n = 0; n < 240; n++) { const was = x('hero'); step(w, keys); fast = Math.max(fast, Math.abs(x('hero') - was) * 60); }
      freeLink(w);
      assert.ok(fast < 6, `at 4 a second it walked, and went at ${fast.toFixed(1)}`);
    }
  });
}

// A lift goes where its `pace` says. A load that leant on the lip of a gap in the floor pushed it aside by up to 0.43, and in 36 of 200 runs
// the lift then caught on the floor at one side of the gap and never came through again.
for (const phys of ['rapier', 'box2d', 'box3d']) {
  test(`${phys}: a load over the lip of a gap does not push a pacing lift aside`, { skip: skip(phys) }, async () => {
    await loadBackend(phys);
    const deep = phys !== 'box2d', z = (v: number): string => (deep ? ` ${v}` : '');
    for (let k = 0; k < 20; k++) {
      const a = 0.6 + 0.045 * k, x = 1.5 - 0.4 * a - 0.02 * a * (k % 4);
      const w = parseScene(`world gravity=0,20 physics=${phys}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}entity fa\n  pos -11.5 0${z(-6)}\n  box 10 1${z(12)}\n  solid\nentity fb\n  pos 1.5 0${z(-6)}\n  box 10 1${z(12)}\n  solid\nentity l\n  pos -1.49 -3${z(-5.5)}\n  box 2.98 0.5${z(11)}\n  vel\n  pace y -3 1 ${(0.6 + (k % 7) * 0.6).toFixed(1)}\nentity c\n  pos ${x.toFixed(3)} -3.71${z(-0.35)}\n  box ${a.toFixed(3)} 0.7${z(0.7)}\n  rigid\n`).world;
      const l = w.ids.get('l')!, from = w.get(l, 'pos')!.x;
      for (let n = 0; n < 300; n++) { step(w); assert.equal(w.get(l, 'pos')!.x, from, `lift ${k} is aside at tick ${n}`); }
      freeLink(w);
    }
  });
}

// A `push` crate has no `body`, so what lies on it is its load, and is asked how far up it can go. Where things fall along x, a hero
// pushes such a crate up: what tells how far was not handed on there, and the tick threw.
for (const phys of ['rapier', 'box2d', 'box3d']) {
  test(`${phys}: where things fall sideways, a hero pushes a crate up with a rigid one on it`, { skip: skip(phys) }, async () => {
    await loadBackend(phys);
    const z = phys === 'box2d' ? '' : ' 0', d = phys === 'box2d' ? '' : ' 1';
    const w = parseScene(`world gravity=20,0 physics=${phys}\n${d && 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n'}entity k\n  pos 6 0${z}\n  box 1 1${d}\n  solid\n  push\n  vel\nentity c\n  pos 4.98 0${z}\n  box 1 1${d}\n  rigid\nentity hero\n  pos 7.05 0${z}\n  box 0.8 1${d}\n  vel -3 0${z}\n`).world;
    const x = (n: string): number => (w.get(w.ids.get(n)!, 'pos')!.x as number) / 65536;
    for (let n = 0; n < 60; n++) step(w);
    freeLink(w);
    assert.ok(x('k') < 4 && Math.abs(x('k') - x('c') - 1) < 0.05, `the crate is at ${x('k').toFixed(2)}, what lay on it at ${x('c').toFixed(2)}`);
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
  // At 0.5 a second the next crate's corner, which Box2D kept as a contact from before the hero was over it, pushed it back as far as it came.
  const slow = gate('slow', '10');
  assert.equal(slow.length, 6);
  assert.ok(sum('stuck', slow) === 0 && sum('late', slow) === 0, slow.join('\n'));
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

// Box2D and Box3D sweep a body that is no bullet against what stands still only. A hero is no such thing: a crate that fell on it at 15 a second
// was up to a tick's way, a quarter of a unit, inside it before they touched, and was then pressed out (7.5 in 100 rooms of `movergate.ts`).
for (const backend of ['box2d', 'box3d']) {
  test(`${backend}: what falls on a hero stops at it, whether it stands, walks or jumps up into it`, async () => {
    const { loadBackend, freeLink } = await import('../src/physics.ts'), { parseScene } = await import('../src/scene.ts'), { parseInput, step } = await import('../src/sim.ts');
    await loadBackend(backend);
    const deep = backend === 'box3d', at = (w: any, n: string, k: string): number => (w.get(w.ids.get(n)!, 'pos')[k] as number) / 65536;
    for (const shape of ['box', 'ball']) for (const input of ['', '1 right down\n', deep ? '20 a down\n26 a up\n' : '20 up down\n26 up up\n']) for (let k = 0; k < 12; k++) {
      // Set down above where the hero will be, as fast as it falls after 1 to 7 units.
      const size = 0.5 + 0.08 * k, high = 1 + 0.55 * k, x = 0.4 - size / 2 + 0.08 * ((k % 5) - 2) + (input.includes('right') ? 4 * Math.sqrt(high / 15) : 0);
      const w = parseScene(`world gravity=0,30 physics=${backend}\nentity floor\n  pos -20 0 ${deep ? -20 : 0}\n  box 40 1 40\n  solid\nentity hero\n  pos 0 -1 0\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12${deep ? ' xz' : ''}\nentity c\n  pos ${x.toFixed(3)} ${(-1 - high - size).toFixed(3)} ${deep ? 0.1 : 0}\n  box ${size.toFixed(2)} ${size.toFixed(2)} ${size.toFixed(2)}\n  rigid ${shape} density=${1 + (k % 3)}\n`).world, keys = parseInput(input);
      let most = 0, struck = false;
      for (let n = 0; n < 90; n++) {
        step(w, keys);
        // Until it first turns, a crate is a level box: how far its lower side is below the hero's top, while it is over the hero.
        const q = w.get(w.ids.get('c')!, 'quat') as any, dx = Math.abs(at(w, 'c', 'x') + size / 2 - at(w, 'hero', 'x') - 0.4);
        const low = at(w, 'c', 'y') + size, top = at(w, 'hero', 'y');
        if (shape === 'box' && (Math.abs(q?.z ?? 0) > 200 || Math.abs(q?.x ?? 0) > 200)) break;
        if (dx > 0.35) continue;
        most = Math.max(most, low - top); if (low > top - 0.05) struck = true;
      }
      freeLink(w);
      assert.ok(most < 0.05, `${shape} ${size.toFixed(2)} from ${high.toFixed(2)} up, keys ${JSON.stringify(input)}: ${most.toFixed(3)} inside the hero`);
      assert.ok(struck, `${shape} ${size.toFixed(2)} from ${high.toFixed(2)} up, keys ${JSON.stringify(input)}: it never came down on the hero`);
    }
  });
}

// A lift went up to 0.3 into a crate that a joint holds, for a tenth of a second, and a hero on a lift was taken right through it.
for (const backend of ['box2d', 'box3d']) {
  test(`${backend}: a lift, and a hero on one, stop under a crate that a joint holds in its place, and take up one that hangs on none`, { skip: skip(backend) }, async () => {
    await loadBackend(backend);
    const deep = backend === 'box3d', z = (v: number): string => (deep ? ` ${v}` : '');
    for (const hero of [false, true]) for (const joint of ['fixed', 'slider', '']) for (const [hz, pace] of [[30, 6], [60, 2], [60, 6]]) {
      const top = hero ? 1 : 0, w = parseScene(`world hz=${hz} gravity=0,20 physics=${backend}\nentity l\n  pos -1.5 0${z(-1.5)}\n  box 3 0.4${z(3)}\n  vel\n${hero ? '  solid\n' : ''}  pace y -4 0 ${pace}\n${hero ? `entity h\n  pos -0.4 -1${z(-0.4)}\n  box 0.8 1${z(0.8)}\n  vel\n  body\n` : ''}entity c\n  pos -0.4 ${-2.9 - top}${z(-0.4)}\n  box 0.8 0.8${z(0.8)}\n  rigid\n${joint ? `  joint ${joint} world${joint === 'slider' ? ` 0 0${z(0)} axis=x min=-1 max=1` : ''}\n` : ''}`).world;
      const y = (n: string): number => (w.get(w.ids.get(n)!, 'pos')!.y as number) / 65536; let into = 0, up = 0;
      for (let t = 0; t < 3 * hz; t++) { step(w); const under = y(hero ? 'h' : 'l'); into = Math.max(into, y('c') + 0.8 - under); up = Math.min(up, under); }
      freeLink(w);
      const what = `${hero ? 'hero' : 'lift'}, ${joint || 'loose'}, ${hz} Hz, speed ${pace}`;
      if (joint) assert.ok(into < 0.01, `${what}: ${into.toFixed(3)} into the crate`);
      else assert.ok(up < -3.9 - top, `${what}: went up to ${up.toFixed(3)} only`);
    }
  });
}
