// Rays (`w.ray` in a script, the part `ray`): what stands between two places, worked out by the core from the components, for
// solids, solid tiles and rigid bodies. Held to scenes whose answers are known and to each physics engine's own shape cast
// over thousands of rays; one state for every OS and thread count, and in a built page.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import type { Link } from '../src/physics.ts';
import { loadBackend } from '../src/physics.ts';
import '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';
import type { Hit, World } from '../src/world.ts';
import { host, openSite } from './site.ts';

const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url)), F = 65536;
const BACKENDS = ['box2d', 'box3d', ...(existsSync(root('backends/rapier/node_modules')) ? ['rapier'] : [])];
const noBrowser = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { for (const b of BACKENDS) await loadBackend(b); if (!noBrowser) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!noBrowser) await browser.close(); });

type How = { pass?: string; also?: string };
const fx = (p: number[]): number[] => p.map((v) => Math.round(v * F)), r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const thing = (name: string, pos: string, box: string, more = '  solid\n'): string => `entity ${name}\n  pos ${pos}\n  box ${box}\n${more}`;
/** Name, place, way it faces and distance of what the ray meets, to three places. */
const met = (scene: string, a: number[], b: number[], how?: How): string => {
  const w = parseScene(scene).world, h = w.ray(fx(a), fx(b), how), t = (v: number): number => r3(v / F);
  return h ? `${w.names[h.id]} ${t(h.x)},${t(h.y)},${t(h.z)} n ${t(h.nx)},${t(h.ny)},${t(h.nz)} ${t(h.dist)}` : 'nothing';
};
const BOX = thing('a', '5 0', '2 2'), EYE = 'entity eye\n  pos 0 0 0\n  eye 0 0 9\n';

test('ray: a box is met at its near face, from every side; past its end, beside it and along its face it is not', () => {
  assert.equal(met(BOX, [0, 1, 0.5], [10, 1, 0.5]), 'a 5,1,0.5 n -1,0,0 5');
  assert.equal(met(BOX, [10, 1, 0.5], [0, 1, 0.5]), 'a 7,1,0.5 n 1,0,0 3');
  assert.equal(met(BOX, [6, -4, 0.5], [6, 9, 0.5]), 'a 6,0,0.5 n 0,-1,0 4');
  assert.equal(met(BOX, [6, 1, -4], [6, 1, 9]), 'a 6,1,0 n 0,0,-1 4');
  assert.equal(met(BOX, [0, 1, 0.5], [4.9, 1, 0.5]), 'nothing');
  // Grazing: along the very face there is nothing, one 1/65536 further in there is.
  assert.equal(met(BOX, [0, 2, 0.5], [10, 2, 0.5]), 'nothing');
  assert.equal(met(BOX, [0, 0, 0.5], [10, 0, 0.5]), 'nothing');
  assert.equal(met(BOX, [0, 2 - 1 / F, 0.5], [10, 2 - 1 / F, 0.5]), 'a 5,2,0.5 n -1,0,0 5');
  // From the face itself: inwards it is met at once, outwards not.
  assert.equal(met(BOX, [5, 1, 0.5], [9, 1, 0.5]), 'a 5,1,0.5 n -1,0,0 0');
  assert.equal(met(BOX, [5, 1, 0.5], [1, 1, 0.5]), 'nothing');
});

test('ray: no length meets nothing, a very long one is exact, and what it begins in is not met, in any part of it', () => {
  assert.equal(met(BOX, [0, 1, 0.5], [0, 1, 0.5]), 'nothing');
  assert.equal(met(BOX, [6, 1, 0.5], [6, 1, 0.5]), 'nothing');
  assert.equal(met(thing('far', '29000 0', '2 2') + thing('z', '29003 0', '1 1'), [-29000, 1, 0.5], [29999, 1, 0.5]), 'far 29000,1,0.5 n -1,0,0 58000');
  assert.equal(met(thing('far', '29000 0', '2 2') + thing('z', '29003 0', '1 1'), [-3000, 1, 0.5], [29999, 1, 0.5]), 'far 29000,1,0.5 n -1,0,0 32000');
  assert.equal(met(thing('ball', '29000 0', '2 2', '  solid\n  round\n'), [-3000, 1, 0.5], [29999, 1, 0.5]), 'ball 29000,1,0.5 n -1,0,0 32000');
  assert.equal(met(BOX, [6, 1, 0.5], [20, 1, 0.5]), 'nothing');
  assert.equal(met(BOX + thing('b', '9 0', '1 2'), [6, 1, 0.5], [20, 1, 0.5]), 'b 9,1,0.5 n -1,0,0 3');
  // A capsule is two circles and what is between, a bent polygon several pieces: begun in one, the others are not met.
  assert.equal(met(thing('c', '0 0', '2 6', '  solid\n  round\n'), [1, 3, 0.5], [1, 20, 0.5]), 'nothing');
  assert.equal(met(thing('l', '0 0', '4 4', '  solid\n  poly 0,0,1,0,1,3,4,3,4,4,0,4\n'), [0.5, 0.5, 0.5], [3.5, 3.9, 0.5]), 'nothing');
  for (const b of BACKENDS) assert.equal(met(`world physics=${b}\n${thing('c', '0 0', '2 6', '  rigid capsule\n')}`, [1, 3, 0.5], [1, 20, 0.5]), 'nothing', b);
});

test('ray: in a 2D scene z is no matter: places given as [x, y], as z = 0 or as a pos has it meet what stands between them', () => {
  const each: [string, string][] = [['solid', BOX], ['turned', thing('a', '5 0', '2 2', '  solid\n  rot 90\n')], ['round', thing('a', '5 0', '2 2', '  solid\n  round\n')], ['ramp', thing('a', '5 0', '2 2', '  solid\n  poly 0,0,2,0,2,2,0,2\n')],
    ['deep', thing('a', '5 0', '2 2 9')], ['thin', thing('a', '5 0', '2 2 0.25')], ['tiles', 'entity a\n  pos 5 0\n  tiles 1 depth=3\n    ##\n    ##\n'],
    ...BACKENDS.flatMap((b) => ['box', 'ball', 'capsule', 'cylinder'].map((s): [string, string] => [`${b} ${s}`, `world physics=${b}\n${thing('a', '5 0', '2 2', `  rigid ${s}\n`)}`]))];
  for (const [name, scene] of each) {
    for (const z of [[], [0], [0.5], [1], [-3], [40]]) assert.equal(met(scene, [0, 1, ...z], [10, 1, ...z]).replace(/(\S+),(\S+),\S+ n/, '$1,$2 n'), 'a 5,1 n -1,0,0 5', `${name}, z ${z}`);
    // From one z to another it is no longer a way: how far is along x and y.
    assert.equal(met(scene, [0, 1, 0.5], [10, 1]), 'a 5,1,0.5 n -1,0,0 5', name);
    // Beside it there is nothing, whatever z.
    assert.equal(met(scene, [0, 3], [10, 3]), 'nothing', name);
  }
  // The examples of the guide: a ledge ahead, a laser that also meets a mover, and a guard who sees the hero.
  const floor = thing('floor', '0 5', '10 1'), w = parseScene(floor + thing('foe', '8 4', '1 1', '  vel\n') + thing('guard', '1 4', '1 1', '  vel\n') + thing('hero', '5 4', '1 1', '  vel\n')).world, id = (n: string): number => w.ids.get(n)!;
  assert.equal(w.ray(fx([9.5, 5, 0]), fx([9.5, 6, 0]))?.id, id('floor'));
  assert.equal(w.ray(fx([10.5, 5, 0]), fx([10.5, 6, 0])), null);
  assert.equal(w.ray(fx([6.5, 4.5, 0]), fx([26.5, 4.5, 0]), { also: 'foe' })?.id, id('foe'));
  assert.equal(w.ray(id('guard'), id('hero')), null);
  // With an eye, or a floor plan of tiles, the scene is 3D and z counts.
  assert.equal(met(BOX + EYE, [0, 1], [10, 1]), 'nothing');
  assert.equal(met('entity m\n  pos 0 0 0\n  tiles 1 plane=xz\n    ..#.\n', [0, 0.5, 3], [9, 0.5, 3]), 'nothing');
});

test('ray: along the line between two rows or columns of solid tiles there is no gap; beside the last of them there is nothing', () => {
  // Two high, a guard and a hero have their middles on such a line, all the way.
  const who = thing('guard', '0 0', '1 2', '  vel\n') + thing('hero', '8 0', '1 2', '  vel\n');
  for (const [rows, seen] of [[['....#', '....#'], false], [['....#', '.....'], true], [['....#', '...#.'], true]] as [string[], boolean][]) {
    const w = parseScene(`${who}entity m\n  pos 0 0\n  tiles\n${rows.map((r) => `    ${r}\n`).join('')}`).world;
    assert.equal(w.ray(w.ids.get('guard')!, w.ids.get('hero')!) === null, seen, rows.join(' '));
  }
  const map = 'entity m\n  pos 0 0\n  tiles\n    ......\n    ..##..\n    ..##..\n';
  assert.equal(met(map, [0, 2], [9, 2]), 'm 2,2,0 n -1,0,0 2');
  assert.equal(met(map, [3, 0], [3, 9]), 'm 3,1,0 n 0,-1,0 1');
  assert.deepEqual([met(map, [0, 1], [9, 1]), met(map, [0, 3], [9, 3]), met(map, [2, 0], [2, 9]), met(map, [4, 0], [4, 9])], Array(4).fill('nothing'));
  assert.equal(met(`entity m\n  pos 0 0 0\n  tiles 1 plane=xz depth=3\n    ..#\n    ..#\n${EYE}`, [0, 1, 1], [9, 1, 1]), 'm 2,1,1 n -1,0,0 2');
});

test('ray: outlines are met as they stand: turned boxes, circles, capsules, ramps, and boxes a quat turns', () => {
  const x = r3(6 - Math.SQRT2 + 0.1), c = r3(6 - Math.sqrt(0.75));
  assert.equal(met(thing('a', '5 0', '2 2', '  solid\n  rot 45\n'), [0, 0.9, 0.5], [10, 0.9, 0.5]), `a ${x},0.9,0.5 n -0.707,-0.707,0 ${x}`);
  assert.equal(met(thing('a', '5 0', '2 2 2', '  solid\n  rot 45 axis=y\n') + EYE, [0, 1, 0.9], [10, 1, 0.9]), `a ${x},1,0.9 n -0.707,0,-0.707 ${x}`);
  assert.equal(met(thing('a', '5 0', '2 2', '  solid\n  round\n'), [0, 0.5, 0.5], [10, 0.5, 0.5]), `a ${c},0.5,0.5 n -0.866,-0.5,0 ${c}`);
  assert.equal(met(thing('a', '5 0', '4 2', '  solid\n  round\n'), [7, -3, 0.5], [7, 5, 0.5]), 'a 7,0,0.5 n 0,-1,0 3');
  assert.equal(met(thing('a', '5 0', '4 2', '  solid\n  poly 0,2,4,0,4,2\n'), [6, -3, 0.5], [6, 5, 0.5]), 'a 6,1.5,0.5 n -0.447,-0.894,0 4.5');
  // Turned a quarter about x by its quat, 2 high and 6 deep lies as 6 high and 2 deep.
  assert.equal(met(thing('a', '0 0 0', '2 2 6', '  solid\n  quat 0.70711 0 0 0.70711\n'), [1, -5, 3], [1, 9, 3]), 'a 1,-2,3 n 0,-1,0 3');
});

test('ray: tiles, a floor plan of tiles, rigid bodies of every shape; a hull stops the run and says so', () => {
  assert.equal(met('entity m\n  pos 0 0\n  tiles\n    ....#\n    ....#\n', [0.5, 0.5, 0.5], [9, 0.5, 0.5]), 'm 4,0.5,0.5 n -1,0,0 3.5');
  assert.equal(met('entity m\n  pos 0 0 0\n  tiles 1 plane=xz depth=3\n    ....\n    ..#.\n', [2.5, 1, 0.5], [2.5, 1, 9]), 'm 2.5,1,1 n 0,0,-1 0.5');
  for (const [shape, top] of [['box', 0], ['cylinder', 0], ['ball', 1], ['capsule', 0]] as [string, number][]) {
    assert.equal(met(`world physics=box3d\n${thing('a', '5 0 0', '2 4 2', `  rigid ${shape}\n`)}${EYE}`, [6, -3, 1], [6, 9, 1]), `a 6,${top},1 n 0,-1,0 ${3 + top}`, shape);
  }
  // In 2D a cylinder is its rectangle.
  assert.equal(met(`world physics=box2d\n${thing('a', '5 0', '2 4', '  rigid cylinder\n')}`, [0, 1, 0.5], [9, 1, 0.5]), 'a 5,1,0.5 n -1,0,0 5');
  assert.throws(() => met(`world physics=box3d\n${thing('a', '5 0 0', '2 4 2', '  rigid hull\n  sprite mesh=gem.obj\n')}${EYE}`, [0, 1, 1], [9, 1, 1]), /K142 .*cannot meet 'a', a rigid hull, yet \(hint: let it through \(\{ pass: 'a' \}\)/);
});

test('ray: of two as near the lower id; what it goes through, what it meets besides, and the two ends themselves', () => {
  assert.equal(met(thing('b', '5 0', '2 2') + thing('a', '5 0', '2 2'), [0, 1, 0.5], [10, 1, 0.5]), 'b 5,1,0.5 n -1,0,0 5');
  const foes = thing('foe1', '2 0', '1 2', '  vel\n  tag foe\n') + BOX + thing('b', '9 0', '1 2', '  solid\n  tag wall\n'), ray = (how?: How): string => met(foes, [0, 1, 0.5], [20, 1, 0.5], how).split(' ')[0];
  assert.deepEqual([ray(), ray({ also: '#foe' }), ray({ pass: 'a' }), ray({ pass: '#wall,a' })], ['a', 'foe1', 'b', 'nothing']);
  const w = parseScene(thing('me', '0 0', '1 2', '  solid\n  tag ghost\n') + thing('gate', '3 0', '1 2', '  solid\n  pass #ghost\n') + BOX + thing('it', '9 0', '1 2')).world, id = (n: string): number => w.ids.get(n)!;
  step(w);
  // Its own `pass` counts too: the gate that lets it through does not stop what it sees.
  assert.equal(w.ray(id('me'), id('it'))!.id, id('a'));
  w.despawn(id('a'));
  assert.equal(w.ray(id('me'), id('it')), null);
  assert.equal(w.ray(id('it'), fx([0.5, 1, 0.5]))!.id, id('gate'));
});

test('ray: it sees what a script has just moved, and says what is wrong with how it was called', () => {
  const w = parseScene(BOX).world, p = w.get(0, 'pos')!, go = (): number | undefined => w.ray(fx([0, 1, 0.5]), fx([30, 1, 0.5]))?.dist;
  assert.equal(go(), 5 * F);
  p.x = 7 * F; assert.equal(go(), 7 * F);
  w.add(0, 'rot', { angle: 0, spin: 0, axis: 'z' }); w.get(0, 'rot')!.angle = 45 * F; assert.equal(r3(go()! / F), r3(8 - Math.SQRT2));
  w.drop(0, 'solid'); assert.equal(go(), undefined);
  assert.throws(() => w.ray([0.5, 1, 0], [1, 1, 0]), /K142 .*from is \[0\.5,1,0\], .*k\.fx\(1\.5\)/);
  assert.throws(() => w.ray(undefined as never, 0), /K142 .*from is undefined/);
  assert.throws(() => w.ray(0, 99), /K142 .*to is 99, which is no entity with pos/);
  assert.throws(() => w.ray(0, [0, 0], { mask: 1 } as never), /K142 .*there is no 'mask'/);
});

test('ray: over a heap of thrown bodies it says what each physics engine says when it sweeps a tiny box the same way', () => {
  let seed = 7;
  const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32, TINY = [0.001, 0.001, 0.001];
  for (const b of BACKENDS) for (const shape of ['box', 'ball', 'capsule', 'cylinder', 'cone']) {
    const d3 = b !== 'box2d';
    let t = `world hz=60 gravity=0,20 physics=${b}\n${thing('floor', d3 ? '-30 10 -30' : '-30 10', d3 ? '60 1 60' : '60 1')}${d3 ? EYE : ''}`;
    for (let i = 0; i < 60; i++) t += thing(`r${i}`, `${r3(rnd() * 8)} ${r3(-rnd() * 12)}${d3 ? ` ${r3(rnd() * 8)}` : ''}`, `1 ${shape === 'ball' ? 1 : 1.6}${d3 ? ' 1' : ''}`, `  rigid ${shape}\n`);
    const w = parseScene(t).world;
    for (let i = 0; i < 90; i++) step(w);
    const world = (w.link as Link).world;
    let same = 0, apart = 0, other = 0;
    for (let i = 0; i < 800; i++) {
      const place = (): number[] => fx([rnd() * 12 - 2, rnd() * 14 - 4, d3 ? rnd() * 12 - 2 : 0.5]), a = place(), c = place(), from = a.map((v) => v / F);
      const v = c.map((x, k) => (x - a[k]) / F), l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]), dir = v.map((x) => x / l);
      const h = w.ray(a, c);
      // The engines are asked of dynamic bodies alone, so a ray the floor stops says nothing; nor does one begun in a body.
      if ((h && w.names[h.id] === 'floor') || world.cast(TINY, from, dir, 1e-4)) continue;
      const e = world.cast(TINY, from, dir, l);
      if (!h && !e) same++;
      else if (h && e && h.id === e.key) { if (Math.abs(h.dist / F - e.dist) < 0.02) same++; else apart++; }
      else other++;
    }
    // What is left are rays that graze: the engines stop 0.005 short of a body, which is far along a side met at a sharp angle.
    const all = same + apart + other;
    assert.ok(all > 400 && other / all < 0.02 && apart / all < 0.07, `${b} ${shape}: of ${all} rays ${apart} end elsewhere on the body, ${other} at another`);
  }
});

test('ray: the grid of bodies leaves none out: small, huge, far off and below 0, as when every one is looked at', () => {
  let seed = 11;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  for (const d3 of [true, false]) {
    let t = `world hz=60 physics=${d3 ? 'box3d' : 'box2d'}\n${d3 ? EYE : ''}`;
    for (let i = 0; i < 400; i++) {
      const size = i % 40 ? 0.2 + rnd(30) / 10 : 6 + rnd(20), at = i % 7 ? 0 : 900;
      t += thing(`r${i}`, `${rnd(80) - 40 - at} ${rnd(80) - 40}${d3 ? ` ${rnd(80) - 40 + at}` : ''}`, `${size} ${size / 2}${d3 ? ` ${size}` : ''}`, `  rigid\n  tag r\n${d3 ? '  quat 0.5 0.5 0.5 0.5\n' : ''}`);
    }
    const w = parseScene(t).world;
    let hits = 0;
    for (let i = 0; i < 600; i++) {
      const off = i % 7 ? 0 : 900, a = fx([rnd(90) - 45 - off, rnd(90) - 45, d3 ? rnd(90) - 45 + off : 0.5]), b = fx([rnd(90) - 45 - off, rnd(90) - 45, d3 ? rnd(90) - 45 + off : 0.5]);
      const h = w.ray(a, b);
      assert.deepEqual(h, w.ray(a, b, { also: '#r' }), `ray ${i}`);
      if (h) hits++;
    }
    assert.ok(hits > 100, `${hits} rays met something`);
  }
});

const SCAN = `export default (k) => {
  k.component('scan', 'what its rays met', [{ name: 'sum', type: 'int', def: 0 }, { name: 'hits', type: 'int', def: 0 }]);
  const look = (w) => {
    const s = w.get(w.ids.get('hero'), 'scan'), p = w.get(w.ids.get('hero'), 'pos');
    for (let i = 0; i < 24; i++) {
      const h = w.ray(w.ids.get('hero'), [p.x + k.fx(9) - (w.rand() % k.fx(18)), p.y + k.fx(9) - (w.rand() % k.fx(18)), p.z + DEEP]);
      if (h) { s.hits += 1; s.sum = (Math.imul(s.sum, 31) + h.id + h.x + h.y + h.z + h.nx + h.ny + h.nz + h.dist) | 0; }
    }
  };
  k.system(look);
  k.system(look, 'post');
};
`;
const HEAP = (b: string): string => {
  const d3 = b === 'box3d', z = (v: number): string => (d3 ? ` ${v}` : '');
  return `world hz=60 gravity=0,20${b ? ` physics=${b}` : ''} seed=5\nuse ./scan.ts\n${thing('hero', `4 2${z(2)}`, '1 1', '  scan\n')}${thing('floor', `-10 10${z(-10)}`, d3 ? '40 1 40' : '40 1')}${thing('ramp', `8 7${z(0)}`, '4 3', '  solid\n  poly 0,3,4,0,4,3\n')}${thing('slab', `-4 4${z(0)}`, '3 1', '  solid\n  rot 30 spin=40\n')}${d3 ? EYE : ''}`
    + (b ? Array.from({ length: 40 }, (_, i) => thing(`r${i}`, `${(i * 7) % 11} ${-i / 2}${z((i * 3) % 5)}`, `1 1.4${z(1)}`, `  rigid ${['box', 'ball', 'capsule', 'cylinder', 'cone'][i % 5]}\n`)).join('') : '');
};
const PINNED: Record<string, string> = { '': '914180ea', box2d: 'a91f0e2a', box3d: '36a8046c' };

test('ray: what 24 rays before and 24 after each tick met is pinned for every OS, with 1, 2 and 4 threads and without SIMD', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-ray-')), file = join(dir, 'heap.kiln');
  for (const b of ['', 'box2d', 'box3d']) {
    writeFileSync(file, HEAP(b)); writeFileSync(join(dir, 'scan.ts'), SCAN.replace('DEEP', b === 'box3d' ? 'k.fx(3) - (w.rand() % k.fx(6))' : '0'));
    for (const extra of b ? [{}, { KILN_PHYS_THREADS: '2' }, { KILN_PHYS_THREADS: '4' }, { KILN_BOX2D_BUILD: 'compat', KILN_BOX3D_BUILD: 'compat' }] : [{}]) {
      const out = execFileSync(process.execPath, [root('src/cli.ts'), 'run', file, '--ticks', '150', '--watch', 'hero.scan.hits', '--at', '150'], { encoding: 'utf8', env: { ...process.env, KILN_BOX2D_PAR_MIN: '1', KILN_BOX3D_PAR_MIN: '1', ...extra } });
      assert.ok(Number(/hits=(\d+)/.exec(out)?.[1]) > 500, `${b}: the rays met something\n${out}`);
      assert.equal(/ hash=(\w+)/.exec(out)?.[1], PINNED[b], `${b || 'no backend'} ${JSON.stringify(extra)}`);
    }
  }
});

test('browser: a built game whose script calls w.ray carries the part and reaches the headless hash; another does not carry it', { skip: noBrowser }, async () => {
  for (const b of ['', 'box2d', 'box3d']) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-ray-'));
    writeFileSync(join(dir, 'heap.kiln'), HEAP(b)); writeFileSync(join(dir, 'scan.ts'), SCAN.replace('DEEP', b === 'box3d' ? 'k.fx(3) - (w.rand() % k.fx(6))' : '0'));
    assert.ok(build(join(dir, 'heap.kiln'), join(dir, 'out')).parts.includes('ray'));
    const site = await host(join(dir, 'out'), false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen', { width: 640, height: 400 });
      assert.equal(await page.eval<string>('kiln.runTo(150)'), PINNED[b], b);
      assert.deepEqual(page.errors(), [], b);
    } finally { site.close(); }
  }
  const dir = mkdtempSync(join(tmpdir(), 'kiln-ray-'));
  writeFileSync(join(dir, 'a.kiln'), BOX);
  const made = build(join(dir, 'a.kiln'), join(dir, 'out'));
  assert.ok(!made.parts.includes('ray') && !existsSync(join(dir, 'out/engine/src/ray.js')));
  assert.doesNotMatch(readFileSync(join(dir, 'out/engine/src/world.js'), 'utf8'), /\bray\b/);
});
