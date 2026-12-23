// Slippery ground and trampolines (the component `surface`, the part `surface`): the friction and the bounce of a solid or of tiles, for
// rigid bodies on every backend and for what the core moves. What is measured here is held to what can be worked out: a crate at
// speed v slides v*v / (2*m*g) far, m the root of the product of the two frictions; a ball that falls h comes back up e*e*h,
// e the greater of the two bounces; a hero under the keys comes to speed and to rest as such a crate does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash, restoreLink, saveLink } from '../src/physics.ts';
import type { Backend, BodyDesc } from '../src/physics.ts';
import { sync } from '../src/rigid.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, probe, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
const at = (w: World, name: string, comp: string, f: string): number => (w.get(w.ids.get(name)!, comp)![f] as number) / ONE;
const near = (got: number, want: number, by: number, what: string): void => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, wanted ${want}`);
const run = (w: World, ticks: number, input = '', each?: (w: World, t: number) => void): World => {
  const keys = parseInput(input);
  for (let t = 0; t < ticks; t++) { step(w, keys); each?.(w, t); }
  return w;
};
const BUILT: Record<string, string> = { box2d: 'box2d/kbox2d.wasm', box3d: 'box3d/kbox3d.wasm', rapier: 'rapier/node_modules' };

for (const [on, deep] of [['box2d', false], ['rapier', false], ['box3d', true], ['rapier', true]] as [string, boolean][]) {
  const skip = existsSync(root(`backends/${BUILT[on]}`)) ? false : `the ${on} backend is not installed`, where = `${on}, ${deep ? '3D' : '2D'}`;
  const z = deep ? ' 0' : '';
  const scene = (text: string): World => parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}${text}`).world;
  const floor = (surface: string): string => `entity floor\n  pos -10 0${deep ? ' -5' : ''}\n  box 200 1${deep ? ' 10' : ''}\n  solid\n${surface && `  surface ${surface}\n`}`;
  const tiles = (surface: string, row: string, solid = '#~'): string => `entity floor\n  pos 0 0\n${surface && `  surface ${surface}\n`}  tiles solid=${solid}\n    ${row}\n`;
  const crate = (rigid = '', more = `  vel 6 0\n`, x = 2, y = -1): string => `entity c\n  pos ${x} ${y}${z}\n  box 1 1 1\n  rigid ${rigid}\n${more}`;
  const slid = (w: World): number => { const x = at(w, 'c', 'pos', 'x'); run(w, 700); const far = at(w, 'c', 'pos', 'x') - x; freeLink(w); return far; };

  test(`surface (${where}): a crate slides as far as the two frictions say`, { skip }, async () => {
    await loadBackend(on);
    for (const [ground, own] of [[0.05, 0.5], [0.2, 0.5], [1, 0.5], [0.05, 0.2]]) {
      const want = 36 / (2 * Math.sqrt(ground * own) * 20);
      near(slid(scene(floor(`friction=${ground}`) + crate(`friction=${own}`))), want, 0.03, `friction ${own} on ${ground}`);
    }
    const free = run(scene(floor('friction=0') + crate()), 300);
    near(at(free, 'c', 'vel', 'x'), 6, 0.01, 'on friction 0 it keeps its speed');
    freeLink(free);
  });

  test(`surface (${where}): over tiles as over one solid, and only on the characters it is for`, { skip }, async () => {
    await loadBackend(on);
    // Placed so that, on a body for each cell, its edge was caught by the next cell's (box2d and box3d stopped it half way, Rapier at once).
    for (const y of [-1, -1.1, -1.2]) near(slid(scene(tiles('friction=0.05', '~'.repeat(40)) + crate('', '  vel 6 0\n', 5, y))), 5.69, 0.12, `from y ${y}`);
    near(slid(scene(tiles('friction=0.05 chars=~', '#'.repeat(20) + '~'.repeat(30)) + crate())), 1.8, 0.03, 'on the plain cells');
    near(slid(scene(tiles('friction=0.05 chars=~', '#'.repeat(20) + '~'.repeat(30)) + crate('', '  vel 6 0\n', 22))), 5.69, on === 'rapier' ? 0.1 : 0.03, 'on the others');
  });

  test(`surface (${where}): the greater bounce counts`, { skip }, async () => {
    await loadBackend(on);
    for (const [ground, own] of [[0.5, 0], [0.9, 0], [0.5, 0.8], [0.8, 0.5]]) {
      let low = false, top = 0;
      const w = run(scene(floor(`bounce=${ground}`) + crate(`ball bounce=${own}`, '', 2, -5)), 110, '', (v) => {
        const y = at(v, 'c', 'pos', 'y') + 1;
        low ||= at(v, 'c', 'vel', 'y') < 0;
        if (low) top = Math.max(top, -y);
      });
      const e = Math.max(ground, own);
      near(top, 4 * e * e, 0.2, `bounce ${own} on ${ground}`);
      freeLink(w);
    }
  });

  test(`surface (${where}): one changed, dropped or added while the game runs counts from then on, and what lay on it wakes`, { skip }, async () => {
    await loadBackend(on);
    const w = scene(floor('friction=0') + crate()), id = w.ids.get('floor')!;
    run(w, 30);
    near(at(w, 'c', 'vel', 'x'), 6, 0.01, 'on friction 0');
    w.get(id, 'surface')!.friction = ONE / 2;
    let x = at(w, 'c', 'pos', 'x');
    near(at(run(w, 120), 'c', 'pos', 'x') - x, 1.8, 0.05, 'after it melted');
    w.get(w.ids.get('c')!, 'vel')!.x = 6 * ONE;
    w.drop(id, 'surface');
    x = at(w, 'c', 'pos', 'x');
    near(at(run(w, 120), 'c', 'pos', 'x') - x, 1.8, 0.05, 'without a surface');
    w.add(id, 'surface', { friction: 0, bounce: 0, chars: '' });
    w.get(w.ids.get('c')!, 'vel')!.x = 6 * ONE;
    near(at(run(w, 60), 'c', 'vel', 'x'), 6, 0.01, 'frozen again');
    freeLink(w);
    const m = scene(tiles('friction=0', '~'.repeat(60)) + crate());
    run(m, 30);
    m.get(m.ids.get('floor')!, 'surface')!.friction = ONE / 2;
    x = at(m, 'c', 'pos', 'x');
    near(at(run(m, 120), 'c', 'pos', 'x') - x, 1.8, 0.05, 'tiles that melted');
    freeLink(m);
  });

  test(`surface (${where}): on a map of both, each cell has the ground its character says, also after cells and characters change`, { skip }, async () => {
    await loadBackend(on);
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const make = (): string[] => Array.from({ length: 9 }, (_, r) => Array.from({ length: 24 }, () => (r === 0 ? '.' : '..#~~#~'[rnd(7)])).join(''));
    const off: string[] = [];
    let cells = 0;
    for (let map = 0; map < 6; map++) {
      let rows = make();
      const w = scene(`entity floor\n  pos 0 0\n  surface friction=0 chars=~\n  tiles solid=#~\n${rows.map((r) => `    ${r}\n`).join('')}`), floor = w.ids.get('floor')!;
      for (let round = 0; round < 3; round++) {
        if (round) {
          // Some cells broken, built, frozen or melted; what the bodies are made from has to follow.
          rows = rows.map((row, r) => (r ? [...row].map((ch) => (rnd(8) ? ch : '.#~'[rnd(3)])).join('') : row));
          w.get(floor, 'tiles')!.rows = rows.join('\n');
        }
        // A small slab on the top of every cell with room over it, moving: on `~` it keeps its speed, on `#` it loses 0.5 * 20 / 60 a tick.
        const on: [number, string][] = [];
        for (let r = 1; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) if (rows[r][c] !== '.' && rows[r - 1][c] === '.') {
          const id = w.spawn(`s${round}_${r}_${c}`);
          w.add(id, 'pos', { x: (c + 0.35) * ONE, y: (r - 0.1) * ONE, z: deep ? 0.35 * ONE : 0 });
          w.add(id, 'box', { w: 0.3 * ONE, h: 0.1 * ONE, d: 0.3 * ONE });
          w.add(id, 'rigid', { shape: 'box', density: ONE, bounce: 0, friction: ONE / 2, damp: 0, spin: 0, ccd: 0 });
          w.add(id, 'vel', { x: ONE, y: 0, z: 0 });
          on.push([id, rows[r][c]]);
        }
        assert.ok(on.length > 20);
        run(w, 4);
        for (const [id, ch] of on) {
          const v = (w.get(id, 'vel')!.x as number) / ONE;
          cells++;
          if (Math.abs(v - (ch === '~' ? 1 : 1 - (4 * 0.5 * 20) / 60)) > 0.2) off.push(`map ${map}, round ${round}, ${w.names[id]} on ${ch}: ${v}`);
          w.despawn(id);
        }
      }
      freeLink(w);
    }
    // (On Rapier the edges brake or push a few such slabs: 27 of 934 in 3D on 2026-12-22.)
    assert.ok(off.length <= (on === 'rapier' ? cells / 15 : 0), `${off.length} of ${cells} cells: ${off.slice(0, 5).join('; ')}`);
  });

  test(`surface (${where}): written while the game runs, it leaves alone who goes through whom and what hangs from it`, { skip }, async () => {
    await loadBackend(on);
    const melt = (w: World): void => { w.get(w.ids.get('f')!, 'surface')!.friction = ONE / 2; };
    // Rapier alone keeps rigid bodies apart by pass.
    if (on === 'rapier') for (const kind of ['  box 10 1\n  solid\n', '  tiles solid=~\n    ~~~~~~~~~~\n']) {
      const w = scene(`entity f\n  pos 0 0\n${kind}  surface friction=0.05\nentity low\n  pos -5 6\n  box 30 1\n  solid\n${crate('', '  pass f\n', 5, -12)}`);
      run(w, 20); melt(w); run(w, 200);
      near(at(w, 'c', 'pos', 'y'), 5, 0.05, 'what passes it falls through');
      freeLink(w);
    }
    // Ice whose first cell is gone when it melts: nothing of it stays.
    const ice = scene(tiles('friction=0', '~'.repeat(60)).replace('entity floor', 'entity f') + crate());
    run(ice, 30);
    const t = ice.get(ice.ids.get('f')!, 'tiles')!, x = at(ice, 'c', 'pos', 'x');
    t.rows = `.${(t.rows as string).slice(1)}`; melt(ice);
    near(at(run(ice, 120), 'c', 'pos', 'x') - x, 1.8, 0.11, 'on what was ice');
    freeLink(ice);
    for (const joint of ['hinge f -1.5 0 min=-30 max=30', 'spring f stiff=20 damp=2']) {
      const [still, melted] = [false, true].map((change) => {
        const w = scene(`entity f\n  pos -1 0${deep ? ' -1' : ''}\n  box 1 1 2\n  solid\n  surface friction=0.05\n${crate('', `  joint ${joint}\n`, 0.1, 0.25).replace('box 1 1 1', 'box 3 0.5 1')}`);
        run(w, 40); if (change) melt(w); run(w, 500);
        const y = at(w, 'c', 'pos', 'y');
        freeLink(w);
        return y;
      });
      near(melted, still, 0.02, joint);
    }
  });

  test(`surface (${where}): a saved state continues exactly, also when a surface changes after it`, { skip }, async () => {
    await loadBackend(on);
    // Two crates, one on the other, sliding: a floor made anew as it is put back would press on them otherwise than the one that stayed.
    const w = scene(floor('friction=0.1 bounce=0.2') + crate('friction=0.3', '  vel 6 0\n', 2, -1.2) + crate('friction=0.3', '  vel 5 0\n', 2.3, -2.3).replace('entity c', 'entity d')), id = w.ids.get('floor')!;
    probe.check = true;
    try {
      run(w, 25);
      const copy = cloneWorld(w);
      restoreLink(copy, saveLink(w));
      run(w, 1); run(copy, 1);
      assert.equal(physicsHash(copy), physicsHash(w), 'the tick after');
      for (const v of [w, copy]) { run(v, 20); v.get(id, 'surface')!.friction = ONE; run(v, 60); }
      assert.equal(hash(copy), hash(w));
      assert.equal(physicsHash(copy), physicsHash(w));
      freeLink(copy);
    } finally { probe.check = false; freeLink(w); }
  });
}

const HERO = (surface: string, more = '', pos = '0 -1', keys = '6 9'): World => parseScene(`world hz=60 gravity=0,20
entity floor
  pos -20 0
  box 200 1
  solid
${surface && `  surface ${surface}\n`}entity hero
  pos ${pos}
  box 1 1
  vel
  body
  ctrl ${keys}
${more}`).world;

test('surface: a hero gains and loses speed on ice as a crate slides, and at once on any other ground', () => {
  for (const f of [0.05, 0.2]) {
    const w = HERO(`friction=${f}`), want = 36 / (2 * Math.sqrt(f * 0.5) * 20);
    let up = 0;
    run(w, 300, '5 right down', (v) => { if (at(v, 'hero', 'vel', 'x') < 6) up = at(v, 'hero', 'pos', 'x'); });
    near(up, want, 0.12, `friction ${f}: how far it went to come to speed`);
    const x = at(w, 'hero', 'pos', 'x');
    run(w, 300, '300 right up');
    near(at(w, 'hero', 'pos', 'x') - x, want, 0.12, `friction ${f}: how far it slid`);
    assert.equal(at(w, 'hero', 'vel', 'x'), 0);
  }
  const none = run(HERO('friction=0'), 200, '5 right down');
  assert.equal(at(none, 'hero', 'pos', 'x'), 0, 'on friction 0 it cannot start');
  // Plain ground, a surface that is as good, and one foot on ground beside the ice: the same path, to the bit.
  const path = (w: World): number[] => { const xs: number[] = []; run(w, 80, '5 right down\n40 right up', (v) => xs.push(at(v, 'hero', 'pos', 'x'))); return xs; };
  const plain = path(HERO(''));
  assert.equal(plain.at(-1), 3.5);
  assert.deepEqual(path(HERO('friction=0.5')), plain);
  assert.deepEqual(path(HERO('friction=2 bounce=0')), plain);
  assert.deepEqual(path(HERO('friction=0.05', 'entity rug\n  pos -9 0\n  box 40 1\n  solid\n')), plain);
  // In the air the keys hold it as ever.
  const air = HERO('friction=0.05');
  run(air, 12, '0 up down\n6 right down');
  assert.equal(at(air, 'hero', 'vel', 'x'), 6);
});

test('surface: seen from above in 3D the ice carries a hero on along the ground, whichever way it turns', () => {
  const w = parseScene('world hz=60 gravity=0,20\nentity floor\n  pos -50 0 -50\n  box 100 1 100\n  solid\n  surface friction=0.05\nentity hero\n  pos 0 -1 0\n  box 1 1 1\n  vel\n  body\n  ctrl 6 9 plane=xz\n  eye 0 -8 9\n').world;
  run(w, 200, '0 right down');
  assert.deepEqual([at(w, 'hero', 'vel', 'x'), at(w, 'hero', 'vel', 'z')], [6, 0]);
  // From right to down: the change is a straight one, no faster in all than the ice allows.
  let last = [6, 0];
  run(w, 200, '200 right up\n200 down down', (v) => {
    const now = [at(v, 'hero', 'vel', 'x'), at(v, 'hero', 'vel', 'z')];
    assert.ok(Math.hypot(now[0] - last[0], now[1] - last[1]) <= (Math.sqrt(0.025) * 20) / 60 + 1e-3);
    last = now;
  });
  assert.deepEqual(last, [0, 6]);
});

test('surface: on tiles the ice is where its characters are', () => {
  const w = (x: number): World => parseScene(`world hz=60 gravity=0,20\nentity map\n  pos 0 0\n  surface friction=0.05 chars=~\n  tiles solid=#~\n    ${'.'.repeat(40)}\n    ${'#'.repeat(20)}${'~'.repeat(20)}\nentity hero\n  pos ${x} 0\n  box 1 1\n  vel\n  body\n  ctrl 6 9\n`).world;
  assert.equal(at(run(w(5), 10, '5 right down'), 'hero', 'vel', 'x'), 6);
  // Half on it: the foot on the ground holds.
  assert.equal(at(run(w(19.5), 6, '5 right down'), 'hero', 'vel', 'x'), 6);
  assert.ok(at(run(w(25), 10, '5 right down'), 'hero', 'vel', 'x') < 0.4);
});

// The bodies themselves, taken from a backend that only writes them down: random floor plans of ice (~) and other ground (#).
test('surface: on a floor plan each place is under the level part of a body of its own ground, and of the other only within 0.05 of an edge', () => {
  let seed = 5;
  const rnd = (n: number): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521) % n;
  for (const boxes of [false, true]) for (let run = 0; run < 150; run++) {
    const R = 2 + rnd(7), C = 2 + rnd(7), fill = 40 + rnd(60), ice = 20 + rnd(60);
    const g = Array.from({ length: R }, () => Array.from({ length: C }, () => (rnd(100) >= fill ? '.' : rnd(100) < ice ? '~' : '#')));
    const bodies = new Map<number, BodyDesc>();
    const backend = { name: 'written', create: () => ({ boxes, addBody: (k: number, b: BodyDesc) => { bodies.set(k, structuredClone(b)); }, removeBody: (k: number) => { bodies.delete(k); } }) } as unknown as Backend;
    const text = (): string => g.map((r) => r.join('')).join('\n');
    const w = parseScene(`world physics=box3d\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity map\n  pos 0 0 0\n  surface friction=0.1 chars=~\n  tiles solid=#~ plane=xz depth=1\n${g.map((r) => `    ${r.join('')}\n`).join('')}`).world;
    for (let change = 0; change < 2; change++) {
      if (change) { g[rnd(R)][rnd(C)] = '.#~'[rnd(3)]; w.get(w.ids.get('map')!, 'tiles')!.rows = text(); }
      sync(w, backend);
      const says = `${boxes ? 'boxes, ' : ''}run ${run}, change ${change}:\n${text()}\n`, at = (x: number, z: number): string => g[Math.floor(z)]?.[Math.floor(x)] ?? '.';
      const level: { ch: string; x0: number; x1: number; z0: number; z1: number }[] = [];
      for (const b of bodies.values()) {
        const h = b.hull ? b.hull[0] : [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [x * b.half[0], -b.half[1], z * b.half[2]]));
        const of = (k: number, top: boolean): number[] => { const v: number[] = []; for (let i = 0; i < h.length; i += 3) if (!top || b.at[1] + h[i + 1] < 1e-6) v.push(b.at[k] + h[i + k]); return v; };
        const xs = of(0, true), zs = of(2, true), X = of(0, false), Z = of(2, false);
        if (xs.length) level.push({ ch: b.friction < 0.4 ? '~' : '#', x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
        for (let z = Math.min(...Z) + 0.01; z < Math.max(...Z); z += 0.2) for (let x = Math.min(...X) + 0.01; x < Math.max(...X); x += 0.2) assert.notEqual(at(x, z), '.', `${says}a body in the empty cell at ${x}, ${z}`);
      }
      for (let z = 0.03; z < R; z += 0.094) for (let x = 0.03; x < C; x += 0.094) {
        const ch = at(x, z), on = level.filter((l) => x > l.x0 - 1e-6 && x < l.x1 + 1e-6 && z > l.z0 - 1e-6 && z < l.z1 + 1e-6);
        if (ch === '.') continue;
        const by = (d: number): string => [-d, 0, d].flatMap((a) => [-d, 0, d].map((b) => at(x + a, z + b))).join('');
        for (const l of on) assert.ok(l.ch === ch || by(0.0501).includes(l.ch), `${says}${l.ch} is level on ${ch} at ${x}, ${z}`);
        // By an edge between two whole cells both are: where they only met there, a slow crate tipped into the floor as it went over (12 of 12,000).
        if (!boxes && !by(0.3).includes('.')) for (const other of ['~', '#']) if ([[0.04, 0], [-0.04, 0], [0, 0.04], [0, -0.04]].some(([a, b]) => at(x + a, z + b) === other)) assert.ok(on.some((l) => l.ch === other), `${says}${other} ends before ${x}, ${z}`);
        // (The rim is 0.05 of a cell in.)
        if (!boxes && [-0.06, 0, 0.06].every((a) => [-0.06, 0, 0.06].every((b) => at(x + a, z + b) !== '.'))) assert.ok(on.length, `${says}nothing level at ${x}, ${z}`);
      }
    }
  }
});

// (Rapier's broad pieces came as hulls on any map once, and moved every 3D tile map there.)
test('surface: a map of one ground, ice or not, has the bodies of a map without a surface; on Rapier only edges to other ground are hulls', () => {
  const plan = ['######..####', '######..####', '############', '..###.....##', '############'];
  for (const boxes of [false, true]) for (const planar of [false, true]) for (const plane of planar ? [''] : ['', ' plane=xz']) {
    const made = (surface: string, rows: string[]): BodyDesc[] => {
      const all: BodyDesc[] = [];
      const backend = { name: 'written', create: () => ({ boxes, planar, addBody: (_: number, b: BodyDesc) => { all.push(structuredClone({ ...b, friction: 0 })); }, removeBody: () => {} }) } as unknown as Backend;
      sync(parseScene(`world physics=box3d\n${planar ? '' : 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n'}entity map\n  pos 0 0\n${surface}  tiles solid=#~${plane}\n${rows.map((r) => `    ${r}\n`).join('')}`).world, backend);
      return all;
    };
    const plain = made('', plan), hulls = (of: BodyDesc[]): number => of.filter((b) => b.hull).length;
    assert.deepEqual(made('  surface friction=0.05\n', plan), plain);
    assert.deepEqual(made('  surface friction=0.05 chars=~\n', plan), plain);
    if (boxes) assert.equal(hulls(plain), 0);
    assert.ok(hulls(made('  surface friction=0.05 chars=~\n', plan.map((r) => r.replace('####', '##~~')))) > hulls(plain));
  }
});

test('surface (box3d): on a floor plan of both what is put down stays, by the edges too, and what slides goes by its own cell', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not built' }, async () => {
  await loadBackend('box3d');
  const plan = Array.from({ length: 16 }, (_, z) => Array.from({ length: 16 }, (_, x) => ((x * 7 + z * 5) % 13 === 0 ? '.' : (x * x + 3 * z + x * z) % 5 < 2 ? '~' : '#')).join('')), cell = (x: number, z: number): string => plan[Math.floor(z)]?.[Math.floor(x)] ?? '.';
  const world = (friction: number, more: string): World => parseScene(`world hz=60 gravity=0,20 physics=box3d\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity floor\n  pos 0 0 0\n  surface friction=${friction} chars=~\n  tiles solid=#~ plane=xz depth=1\n${plan.map((r) => `    ${r}\n`).join('')}${more}`).world;
  for (const off of [0, 0.02, 0.3]) {
    let balls = '', slabs = '';
    const put: [number, number][] = [], slid: [string, string][] = [];
    for (let z = 1; z < 15; z++) for (let x = 0; x < 16; x++) {
      if ((x + z) % 2 === 0 && [z - 0.3, z + 0.3 + off].every((q) => cell(x + 0.2, q) !== '.')) { balls += `entity b${put.length}\n  pos ${x + 0.25} -0.5 ${(z + off - 0.25).toFixed(3)}\n  box 0.5 0.5 0.5\n  rigid ball\n`; put.push([x + 0.5, z + off]); }
      if (cell(x, z) !== '.') { slabs += `entity s${slid.length}\n  pos ${x + 0.35} -0.1 ${z + 0.35}\n  box 0.3 0.1 0.3\n  rigid\n  vel ${off ? '1 0 0' : '0 0 1'}\n`; slid.push([`s${slid.length}`, cell(x, z)]); }
    }
    assert.ok(put.length > 50);
    const w = run(world(0.05, balls), 240), u = run(world(0, slabs), 4);
    put.forEach(([x, z], i) => near(Math.hypot(at(w, `b${i}`, 'pos', 'x') + 0.25 - x, at(w, `b${i}`, 'pos', 'z') + 0.25 - z), 0, 0.05, `a ball at ${x}, ${z}`));
    for (const [id, ch] of slid) near(Math.hypot(at(u, id, 'vel', 'x'), at(u, id, 'vel', 'z')), ch === '~' ? 1 : 1 / 3, 0.05, `${id} on ${ch}`);
    for (const v of [w, u]) freeLink(v);
  }
});

// A crate as any other, sliding from ice to ground and back: at that edge none may stop dead, on any backend.
test('surface: no crate stops dead at the edge between ice and other ground', async () => {
  for (const [on, deep] of [['box2d', false], ['rapier', false], ['box3d', true], ['rapier', true]] as [string, boolean][]) {
    if (!existsSync(root(`backends/${BUILT[on]}`))) continue;
    await loadBackend(on);
    for (const size of [0.5, 1]) for (const [row, v] of [['~'.repeat(12) + '#'.repeat(40), 6], ['#'.repeat(12) + '~'.repeat(60), 9]] as [string, number][]) for (let k = 0; k < 5; k++) {
      const edge = 12 * size, w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}entity f\n  pos 0 0${deep ? ' -2' : ''}\n  surface friction=0.05 chars=~\n  tiles solid=#~ size=${size} depth=4\n    ${row}\nentity c\n  pos ${edge - 1.9 + k * 0.07} -0.5${deep ? ' -0.5' : ''}\n  box 1 0.5 1\n  rigid\n  vel ${v} 0\n`).world;
      run(w, 150);
      // Its front is over the edge as it comes to rest (with bodies that end flush there it stood 0.02 before it).
      const over = at(w, 'c', 'pos', 'x') + 1 - edge;
      assert.ok(over > 0.1, `${on} ${deep ? '3D' : '2D'}, cells of ${size}, ${row[0]} first, start ${k}: at rest ${over} over the edge`);
      freeLink(w);
    }
  }
});

// Where ice meets other ground a crate meets the edge of another body. Each goes on a little under the other, so that it is no step.
test('surface: a crate goes over the edge between ice and other ground', { skip: existsSync(root('backends/box2d/kbox2d.wasm')) ? false : 'the box2d backend is not built' }, async () => {
  await loadBackend('box2d');
  for (const row of [`${'~'.repeat(8)}${'#'.repeat(40)}`, `${'#'.repeat(8)}${'~'.repeat(40)}`, '~#'.repeat(24)]) for (const v of [1, 3, 6]) for (let k = 0; k < 4; k++) {
    const w = parseScene(`world hz=60 gravity=0,20 physics=box2d\nentity f\n  pos 0 0\n  surface friction=0 chars=~\n  tiles solid=#~\n    ${row}\nentity c\n  pos ${6.5 - v * 0.2 + k * 0.137} -0.6\n  box 1 0.6\n  rigid friction=0\n  vel ${v} 0\n`).world;
    run(w, 80, '', (u, t) => near(at(u, 'c', 'vel', 'x'), v, v * 0.05, `${row.slice(0, 9)} at ${v}, start ${k}, tick ${t}`));
    freeLink(w);
  }
});

test('surface: a hero on a rigid crate that lies on ice stands on the crate', { skip: existsSync(root('backends/box2d/kbox2d.wasm')) ? false : 'the box2d backend is not built' }, async () => {
  await loadBackend('box2d');
  const w = parseScene('world hz=60 gravity=0,20 physics=box2d\nentity floor\n  pos -20 0\n  box 200 1\n  solid\n  surface friction=0.05\nentity c\n  pos -2 -1\n  box 6 1\n  rigid density=50\nentity hero\n  pos 0 -2.1\n  box 1 1\n  vel\n  body\n  ctrl 3 9\n').world;
  run(w, 40);
  assert.equal(w.get(w.ids.get('hero')!, 'body')!.ride, 'c');
  assert.equal(at(run(w, 1, '40 right down'), 'hero', 'vel', 'x'), 3);
  freeLink(w);
});

test('surface: a trampoline throws a hero back by its bounce, a mover off its sides, and jumping never slows the throw', () => {
  const rise = (surface: string, input = ''): number => {
    let low = false, top = 0;
    run(HERO(surface, '', '0 -5'), 110, input, (v) => { const y = at(v, 'hero', 'pos', 'y') + 1; low ||= y >= 0; if (low) top = Math.max(top, -y); });
    return top;
  };
  assert.equal(rise(''), 0);
  near(rise('bounce=0.5'), 1, 0.12, 'bounce 0.5');
  near(rise('bounce=0.9'), 3.24, 0.12, 'bounce 0.9');
  // A jump alone rises 9*9/40 = 2: off 0.5 it is the higher, off 0.9 the throw is.
  near(rise('bounce=0.5', '0 up down'), 2.02, 0.1, 'jumping off 0.5');
  near(rise('bounce=0.9', '0 up down'), 3.24, 0.12, 'jumping off 0.9');
  // It comes to rest, and then stands.
  const w = run(HERO('bounce=0.5', '', '0 -5'), 400);
  assert.deepEqual([at(w, 'hero', 'pos', 'y'), at(w, 'hero', 'vel', 'y'), w.get(w.ids.get('hero')!, 'body')!.grounded], [-1, 0, 1]);
  // A puck between a bumper and a plain wall; its own bounce where that is the greater.
  const puck = (own: string, wall: string): number => at(run(parseScene(`world hz=60\nentity wall\n  pos 5 0\n  box 1 9\n  solid\n${wall}entity puck\n  pos 0 4\n  box 1 1\n  vel 6 0\n${own}`).world, 60), 'puck', 'vel', 'x');
  assert.equal(puck('', ''), 0);
  assert.equal(puck('', '  surface bounce=0.5\n'), -3);
  assert.equal(puck('  bounce 0.75\n', '  surface bounce=0.5\n'), -4.5);
  assert.equal(puck('  bounce 0.5\n', '  surface bounce=1\n'), -6);
});

test('surface: something round leaves a slope that bounces at its true angle', () => {
  const ball = (own: string, surface: string): number[] => {
    const w = run(parseScene(`world hz=60\nentity ramp\n  pos 5 0\n  box 4 4\n  solid\n  poly 0,4,4,0,4,4\n${surface}entity ball\n  pos 0 1.6\n  box 0.8 0.8\n  round\n  vel 6 0\n${own}`).world, 90);
    return [at(w, 'ball', 'vel', 'x'), at(w, 'ball', 'vel', 'y')];
  };
  const own = ball('  bounce 1\n', '');
  assert.ok(own[1] < -5.9 && Math.abs(own[0]) < 0.01, `off a 45 degree slope, up: ${own}`);
  assert.deepEqual(ball('', '  surface bounce=1\n'), own);
});

// What the core alone moves, the same on every OS and with the kernel asked for (it hands such a scene back).
test('surface: the core ends alike on every OS, by the kernel or not', () => {
  const scene = `world hz=60 gravity=0,25\nentity map\n  pos 0 0\n  surface friction=0.07 bounce=0.8 chars=~\n  tiles solid=#~\n    ${'.'.repeat(30)}\n    ${'.'.repeat(30)}\n    ###~~~~~~~..~~~~..~~~~~~######\nentity hero\n  pos 0.5 0\n  box 0.8 1\n  vel\n  body step=0.2\n  ctrl 6 10\n`;
  const input = '0 right down\n40 up down\n90 up up\n130 right up\n131 left down\n200 left up';
  const all = [undefined, true, false].map((kernel) => { probe.kernel = kernel; try { return hash(run(parseScene(scene).world, 260, input)); } finally { probe.kernel = undefined; } });
  assert.deepEqual(all, Array(3).fill('360077bf'));
});

// (Not one of examples/: all of those together are held to the Standard byte budget, and no example brings `oneway` or `pass` either.)
test('surface: the rink: over the ice, off the mat and over a wall no jump clears, to the flag', async () => {
  const [text, input] = ['kiln', 'input'].map((x) => readFileSync(root(`tests/fixtures/surface/rink.${x}`), 'utf8').replace(/\r\n/g, '\n'));
  const scene = root('tests/fixtures/surface/rink.kiln'), judged = await command('test', { file: scene, input });
  assert.equal(judged.code, 0, judged.text);
  assert.equal(hash(run(parseScene(text).world, 400, input)), '06244ce5');
  assert.notEqual((await command('test', { scene: text.replace(/^ {2}surface .*\n/gm, ''), input })).code, 0, 'without the surfaces the same keys do not get there');
  const solved = await command('solve', { file: scene });
  assert.equal(solved.code, 0, solved.text);
});

test('surface: check says where it does nothing and whom it does not move', async () => {
  const said = async (text: string): Promise<string> => (await command('check', { scene: text })).text;
  const ice = 'entity ice\n  pos 0 5\n  box 9 1\n  solid\n  surface friction=0.05\n', hero = 'entity hero\n  pos 0 0\n  box 1 1\n  vel\n  body step=0.2\n  ctrl 5 9\n';
  assert.doesNotMatch(await said(`world gravity=0,20\n${ice}${hero}`), /K390/);
  assert.match(await said(`world gravity=0,20\n${ice.replace('  solid\n', '')}${hero}`), /^W K390 .*'ice', which is not solid/m);
  assert.match(await said(`world gravity=0,20\n${ice.replace('  solid\n', '  rigid\n')}${hero}`), /^W K390 .*'ice', which is rigid/m);
  assert.match(await said(`world gravity=0,20\n${ice}${hero.replace('  body step=0.2\n', '')}`), /^W K390 .*'hero' does not slide on it, as it has no body/m);
  assert.match(await said(`world\n${ice}${hero}`), /^W K390 .*'hero' does not slide on it, as no gravity/m);
  assert.match(await said(`world gravity=0,20\n${ice.replace('  solid\n', '  solid\n  poly 0,1,9,0,9,1\n')}${hero}`), /^W K390 .*a slope: 'hero' .*does not slide down/m);
  assert.match(await said(`world gravity=0,20\n${ice.replace('friction=0.05', 'bounce=1.5')}${hero}`), /^W K390 .*bounce from 0 to 1/m);
  assert.match(await said(`world gravity=0,20\n${ice.replace('friction=0.05', 'friction=0.05 chars=~')}${hero}`), /^W K390 .*has no tiles/m);
  assert.match(await said(`world gravity=0,20\nentity map\n  pos 0 5\n  surface friction=0.05 chars=~\n  tiles\n    ####\n${hero}`), /^W K390 .*for '~', which its tiles do not have as solid/m);
  // Rapier's contacts with what carries a crate over that edge are rough.
  const both = (physics: string, chars: string): string => `world gravity=0,20 physics=${physics}\nentity map\n  pos 0 5\n  surface friction=0.05${chars}\n  tiles solid=#~\n    ##~~\nentity c\n  pos 0 0\n  box 1 1\n  rigid\n`;
  assert.match(await said(both('rapier', ' chars=~')), /^W K390 .*on physics=rapier a rigid body is jolted/m);
  for (const text of [both('box2d', ' chars=~'), both('rapier', '')]) assert.doesNotMatch(await said(text), /K390/);
  // The words an agent tries first.
  assert.match(await said(`world gravity=0,20\n${ice.replace('surface friction=0.05', 'bounce 0.9')}${hero}`), /^W K390 .*'bounce' on 'ice', a solid that stands still.*surface bounce=0.9/m);
  assert.match(await said(`world gravity=0,20\n${ice.replace('surface friction=0.05', 'friction 0.1')}${hero}`), /^W K390 .*'friction' on 'ice'.*surface friction=0.05/m);
  for (const word of ['ice', 'physics_material', 'trampoline 0.9']) assert.match(await said(`world gravity=0,20\n${ice.replace('surface friction=0.05', word)}${hero}`), /^E K102 .*surface friction=0.05/m);
});

test('surface: a game without it carries none of its code; with it, about 1.8 kB more', () => {
  const game = (extra: string): { out: string; parts: string[]; bytes: number } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-surface-'));
    for (const f of ['maze.kiln', 'platformer.kiln', 'hero.svg']) copyFileSync(root(`examples/${f}`), join(dir, f));
    if (extra) writeFileSync(join(dir, 'one.kiln'), extra);
    const out = mkdtempSync(join(tmpdir(), 'kiln-surface-out-')), b = build(join(dir, 'maze.kiln'), out);
    return { out, parts: b.parts, bytes: b.engineBytes };
  };
  const plain = game(''), one = game('entity ice\n  pos 0 3\n  box 3 0.5\n  solid\n  surface friction=0.05\n');
  const files = ['src/sim.js', 'src/world.js', 'src/kernel.js'].filter((f) => existsSync(join(one.out, `engine/${f}`)));
  const text = (o: string): string => files.map((f) => readFileSync(join(o, `engine/${f}`), 'utf8')).join('\n');
  assert.deepEqual([plain.parts.includes('surface'), one.parts.includes('surface')], [false, true]);
  assert.doesNotMatch(text(plain.out), /surface|\bskins\b|\bslip\b/);
  assert.match(text(one.out), /'surface'/);
  assert.doesNotMatch(text(one.out), /\/\*\/?surface\*\//);
  // Measured 1,723 bytes (2D Lite) on 2026-12-22.
  assert.ok(one.bytes - plain.bytes < 1_850, `the part surface is ${one.bytes - plain.bytes} bytes`);
  // The Rapier adapter's side too.
  if (existsSync(root('backends/rapier/node_modules'))) {
    const adapter = (surface: string): string => {
      const dir = mkdtempSync(join(tmpdir(), 'kiln-surface-')), out = mkdtempSync(join(tmpdir(), 'kiln-surface-out-'));
      writeFileSync(join(dir, 'a.kiln'), `world gravity=0,20 physics=rapier\nentity f\n  pos 0 5\n  box 9 1\n  solid\n${surface}entity c\n  pos 2 2\n  box 1 1\n  rigid\n`);
      build(join(dir, 'a.kiln'), out);
      return readFileSync(join(out, 'engine/backends/rapier/index.js'), 'utf8');
    };
    assert.doesNotMatch(adapter(''), /mixed|surface/);
    assert.match(adapter('  surface friction=0.05\n'), /mix\(\)/);
  }
  for (const f of files) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(one.out, `engine/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
});
