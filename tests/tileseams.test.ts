// Tile maps as rigid bodies meet them (src/rigid.ts `lay`): what slides or rolls over tiles goes as it does over one solid. With a body
// for each cell a crate was caught by the side of the next cell, which is as high as the floor: at speed 1 it stopped every time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash } from '../src/physics.ts';
import type { Backend, BodyDesc, TilePiece } from '../src/physics.ts';
import { sync, tileKey } from '../src/rigid.ts';
import { parseScene } from '../src/scene.ts';
import { MODELS } from '../src/shapes.ts';
import { step } from '../src/sim.ts';
import { restore, save } from '../src/net.ts';
import type { World } from '../src/world.ts';

const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
const at = (w: World, name: string, comp: string, f: string): number => (w.get(w.ids.get(name)!, comp)![f] as number) / ONE;
const BUILT: Record<string, string> = { box2d: 'box2d/kbox2d.wasm', box3d: 'box3d/kbox3d.wasm', rapier: 'rapier/node_modules' };
const EYE = 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n';
const mapOf = (rows: string[], more = ''): string => `entity map\n  pos 0 0 0\n  tiles solid=#${more || ' depth=1'}\n${rows.map((r) => `    ${r}\n`).join('')}`;
const one = (x: number, y: number, z: number, w: number, h: number, d: number): string => `entity one\n  pos ${x} ${y} ${z}\n  box ${w} ${h} ${d}\n  solid\n`;

// Each face something can slide along, with the walls behind it that split it when tiles were laid as cells or as large rectangles.
const N = 40, line = '#'.repeat(N);
const stick = (r: string): string[] => Array.from({ length: N }, (_, i) => (i % 3 ? '###' : r));
const plan = Array.from({ length: 12 }, (_, r) => (r < 3 || r === 11 ? line : '####.....'.repeat(5).slice(0, N)));
interface Slide { what: string; deep?: true; g: string; map: string; one: string; at: (k: number) => string; along: 'x' | 'y' }
const SLIDES: Slide[] = [
  { what: 'a floor on pillars', g: '0,20', map: mapOf([line, '#...'.repeat(10), '#...'.repeat(10)]), one: one(0, 0, 0, N, 1, 1), at: (k) => `${2 + k} -1 0`, along: 'x' },
  { what: 'a ceiling under pillars', g: '0,-20', map: mapOf(['#...'.repeat(10), '#...'.repeat(10), line]), one: one(0, 2, 0, N, 1, 1), at: (k) => `${2 + k} 3 0`, along: 'x' },
  { what: 'a wall with ledges behind it', g: '20,0', map: mapOf(stick('######')), one: one(0, 0, 0, 3, N, 1), at: (k) => `-1 ${2 + k} 0`, along: 'y' },
  { what: 'the long side of a floor plan', deep: true, g: '0,0,-20', map: mapOf(plan, ' plane=xz depth=3'), one: one(0, 0, 0, N, 3, 12), at: (k) => `${2 + k} 1 12`, along: 'x' },
];
for (const on of ['box2d', 'box3d', 'rapier']) {
  const skip = existsSync(root(`backends/${BUILT[on]}`)) ? false : `the ${on} backend is not installed`;
  test(`tiles (${on}): what slides or rolls along them goes as along one solid`, { skip }, async () => {
    await loadBackend(on);
    for (const s of SLIDES) for (const deep of s.deep ? [true] : on === 'rapier' ? [false, true] : [on === 'box3d']) {
      if (deep && on === 'box2d') continue;
      for (const size of [1, 0.25]) for (const body of ['friction=0', 'ball']) for (const v of [1, 6, deep ? 9 : 20]) for (const k of [0, 0.31]) {
        // (The numbers of places and sizes, for cells of this size.)
        const sized = (t: string): string => t.replace(/-?\d+(\.\d+)?/g, (x) => `${Number(x) * size}`);
        const go = (ground: string): number[] => {
          const w = parseScene(`world hz=60 gravity=${s.g} physics=${on}\n${deep ? EYE : ''}${ground}entity c\n  pos ${sized(s.at(k))}\n  box ${sized('1 1 1')}\n  rigid ${body}\n  vel ${sized(s.along === 'x' ? `${v} 0` : `0 ${v}`)}\n`).world, out: number[] = [];
          for (let t = 0; t < Math.min(240, (30 / v) * 60); t++) { step(w); out.push(at(w, 'c', 'vel', s.along) / size); }
          freeLink(w);
          return out;
        };
        const want = go(sized(s.one)), got = go(sized(s.map).replace('solid=#', `solid=# size=${size}`)), t = got.findIndex((x, i) => Math.abs(x - want[i]) > 0.02 * v);
        assert.equal(t, -1, `${on}${deep ? ' 3D' : ''}, ${s.what}, cells of ${size}, ${body} at ${v}: ${got[t]} at tick ${t}, over one solid ${want[t]}`);
      }
    }
  });

  test(`tiles (${on}): in rooms of small and large cells a crate rests on each wall, not in it, and without bounce it does not hop as it lands`, { skip }, async () => {
    await loadBackend(on);
    for (const deep of on === 'rapier' ? [false, true] : [on === 'box3d']) {
      const head = (g: string): string => `world hz=60 gravity=${g} physics=${on}\n${deep ? EYE : ''}`, z = (v: number): string => (deep ? ` ${v}` : '');
      const room = [line.slice(0, 12), ...Array.from({ length: 6 }, () => '#..........#'), line.slice(0, 12)];
      for (const size of [0.1, 0.25, 0.5, 0.6, 1, 2]) for (const [g, axis, want] of [['0,20', 'y', 6.5], ['0,-20', 'y', 1], ['20,0', 'x', 10.5], ['-20,0', 'x', 1]] as [string, string, number][]) {
        const w = parseScene(`${head(g)}entity map\n  pos 0 0${z(-2 * size)}\n  tiles solid=# size=${size} depth=${4 * size}\n${room.map((r) => `    ${r}\n`).join('')}entity c\n  pos ${5 * size} ${4 * size}${z(0)}\n  box ${size / 2} ${size / 2} ${size / 2}\n  rigid\n`).world;
        for (let t = 0; t < 200; t++) step(w);
        const got = at(w, 'c', 'pos', axis);
        assert.ok(Math.abs(got - want * size) < 0.1 * size + 0.02, `${on}${deep ? ' 3D' : ''}, cells of ${size}, gravity ${g}: at ${got}, wanted ${want * size}`);
        freeLink(w);
      }
      // Dropped on steps and holes: once it has come down it does not go up again.
      let seed = 9;
      const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % n;
      for (let i = 0; i < 60; i++) {
        const rows = Array.from({ length: 5 }, (_, r) => Array.from({ length: 14 }, () => (r === 4 || (r > 1 && rnd(10) < 3) ? '#' : '.')).join(''));
        const w = parseScene(`${head('0,20')}entity map\n  pos 0 0${z(-2)}\n  tiles solid=# depth=4\n${rows.map((r) => `    ${r}\n`).join('')}entity c\n  pos ${1 + rnd(120) / 10} -3${z(0)}\n  box 0.8 0.8 0.8\n  rigid\n`).world;
        let low = -9;
        for (let t = 0; t < 150; t++) { step(w); const y = at(w, 'c', 'pos', 'y'); low = Math.max(low, y); assert.ok(low - y < 0.35, `${on}${deep ? ' 3D' : ''}, ground ${i}: up again by ${low - y}\n${rows.join('\n')}`); }
        freeLink(w);
      }
    }
  });

  test(`tiles (${on}): a cell broken or built while the game runs counts from then on; saved and put back, it goes on the same`, { skip }, async () => {
    await loadBackend(on);
    const deep = on === 'box3d', put = (w: World, r: number, c: number, ch: string): void => {
      const t = w.get(w.ids.get('map')!, 'tiles')!, rows = (t.rows as string).split('\n');
      rows[r] = rows[r].slice(0, c) + ch + rows[r].slice(c + 1);
      t.rows = rows.join('\n');
    };
    // Two crates asleep on a floor; the cell under one breaks, and it falls through; a wall is built in the way of a third.
    const crate = (name: string, x: number, more = ''): string => `entity ${name}\n  pos ${x} 1.2${deep ? ' 0.1' : ''}\n  box 0.8 0.8 0.8\n  rigid friction=0\n${more}`;
    const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? EYE : ''}${mapOf(['................', '................', '################'])}${crate('a', 3.1)}${crate('b', 8.1)}`).world;
    for (let t = 0; t < 200; t++) step(w);
    put(w, 2, 3, '.');
    for (let t = 0; t < 60; t++) step(w);
    assert.ok(at(w, 'a', 'pos', 'y') > 4, `it fell: ${at(w, 'a', 'pos', 'y')}`);
    assert.ok(Math.abs(at(w, 'b', 'pos', 'y') - 1.2) < 0.02, `the other lies as it lay: ${at(w, 'b', 'pos', 'y')}`);
    put(w, 1, 12, '#');
    w.get(w.ids.get('b')!, 'vel')!.x = 4 * ONE;
    step(w);
    const snap = save(w), on1 = (): string => { for (let t = 0; t < 120; t++) { if (t === 90) put(w, 1, 12, '.'); step(w); } return physicsHash(w); };
    const once = on1();
    restore(w, snap);
    for (let t = 0; t < 89; t++) step(w);
    assert.ok(at(w, 'b', 'pos', 'x') < 11.25, `the new wall holds it: ${at(w, 'b', 'pos', 'x')}`);
    restore(w, snap);
    assert.equal(on1(), once);
    // The map gone, nothing holds.
    w.despawn(w.ids.get('map')!);
    for (let t = 0; t < 60; t++) step(w);
    assert.ok(at(w, 'b', 'pos', 'y') > 4, `nothing under it: ${at(w, 'b', 'pos', 'y')}`);
    freeLink(w);
  });
}

test('tiles (box3d): over a floor plan with holes a ball rolls as over one solid and no crate is stopped; one a hair thin holds', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  // (Of several broad bodies the top had gaps where two met, and their sides stopped a crate.)
  const floor = Array.from({ length: 12 }, (_, z) => Array.from({ length: 30 }, (_, x) => ((x % 6 === 4 && z % 5 === 0) || (z === 0 && x % 3 === 0) ? '.' : '#')).join(''));
  const go = (ground: string, body: string, v: number, z: number, depth = 1): number[] => {
    const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}${ground.replace('DEEP', `${depth}`)}entity c\n  pos 1.75 -0.5 ${z - 0.25}\n  box 0.5 0.5 0.5\n  rigid ${body}\n  vel ${v} 0 0.05\n`).world, out: number[] = [];
    for (let t = 0; t < (18 / v) * 60; t++) { step(w); out.push(at(w, 'c', 'vel', 'x'), at(w, 'c', 'pos', 'x'), at(w, 'c', 'pos', 'y')); }
    freeLink(w);
    return out;
  };
  const tiles = mapOf(floor, ' plane=xz depth=DEEP');
  let stopped = 0;
  for (const v of [2, 4, 8]) for (const z of [1.5, 1.77, 2.04, 2.37, 2.58, 2.85, 3.12, 3.5]) {
    const got = go(tiles, 'ball', v, z), want = go(one(0, 0, 0, 30, 1, 12), 'ball', v, z);
    for (let t = 0; t < got.length; t += 3) assert.ok(Math.abs(got[t] - want[t]) < 0.2 * v, `a ball at ${v}, row ${z}: ${got[t]} at tick ${t / 3}, over one solid ${want[t]}`);
    if (go(tiles, 'friction=0', v, z).at(-2)! < 1.75 + 0.6 * 18) stopped++;
    for (const depth of [1 / 128, 1 / 32, 1 / 16]) assert.ok(go(tiles, '', v, z, depth).at(-1)! < 0, `through a floor ${depth} thick`);
  }
  // (With a body for each cell: 24. With broad bodies that overlap: 5.)
  assert.equal(stopped, 0, `${stopped} of 24 crates were stopped`);
});

test('tiles (box3d): a crate stays by the very edge of a floor plan, lies level over a hole a hair smaller, falls down a shaft of its own size, and comes out of a floor it starts in', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  const plan = ['######.#', '########', '########', '###.####', '########', '#######.'];
  const rest = (x: number, y: number, z: number, size: number, ticks = 240): number => {
    const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}${mapOf(plan, ' plane=xz depth=1')}entity c\n  pos ${x - size / 2} ${y - size} ${z - size / 2}\n  box ${size} ${size} ${size}\n  rigid\n`).world;
    for (let t = 0; t < ticks; t++) step(w);
    const low = at(w, 'c', 'pos', 'y') + size;
    freeLink(w);
    return low;
  };
  // (Its middle this far in from the edge: with a rim drawn in by 0.05 all of these fell.)
  for (const size of [0.4, 0.8, 1.5]) for (const e of [0.01, 0.02, 0.04]) for (const [x, z] of [[e, 2.5], [8 - e, 2.5], [3.5, 6 - e]]) assert.ok(Math.abs(rest(x, 0, z, size)) < 0.01, `a crate of ${size}, ${e} in from the edge at ${x}, ${z}`);
  for (const size of [1.01, 1.05, 1.09]) assert.ok(Math.abs(rest(3.5, 0, 3.5, size)) < 0.01, `a crate of ${size} over a hole of 1 sank`);
  assert.ok(rest(3.5, -0.2, 3.5, 1) > 2, 'a crate as wide as the hole stuck in it');
  // Its middle under the floor's face: the triangles there hold it no more, what fills them does.
  for (const into of [0.3, 0.42, 0.5]) assert.ok(Math.abs(rest(1.5, into, 2.5, 0.8)) < 0.03, `put down ${into} into the floor`);
});

test('tiles (box3d): a small thing that a crate falls on is not left in the floor, and a crate that comes from a solid or a model as high as the tiles goes on', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  let seed = 3;
  const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296, f = (v: number): string => v.toFixed(4);
  // What fills the floor lies 0.15 under its face: once its middle was under the face, a thing of 0.1 was held by nothing down to there, and stayed (3 of these 180).
  for (const body of ['', 'ball', 'capsule']) for (let k = 0; k < 60; k++) {
    const size = 0.05 + 0.15 * rnd(), tall = body === 'capsule' ? 2 * size : size, x = 3 + 2 * rnd(), z = 3 + 2 * rnd();
    const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}${mapOf(Array(8).fill('########'), ' plane=xz depth=1')}entity c\n  pos ${f(x)} ${f(-tall)} ${f(z)}\n  box ${f(size)} ${f(tall)} ${f(size)}\n  rigid ${body}\nentity on\n  pos ${f(x - 0.4 + 0.2 * rnd())} ${f(-1.4 - tall)} ${f(z - 0.4 + 0.2 * rnd())}\n  box 1 1 1\n  rigid density=${k % 2 ? 1 : 20}\n  vel 0 ${f(2 + 20 * rnd())} 0\n`).world;
    for (let t = 0; t < 40; t++) step(w);
    w.despawn(w.ids.get('on')!);
    for (let t = 0; t < 90; t++) step(w);
    const low = at(w, 'c', 'pos', 'y') + tall / 2;
    assert.ok(low < 0, `${body || 'crate'} ${k} of ${f(size)}: its middle is ${low} under the top`);
    freeLink(w);
  }
  // Even one that lies on what fills the floor, whole under its face, comes out: nothing but that is near it.
  for (const body of ['', 'ball', 'capsule']) for (const size of [0.05, 0.06, 0.08, 0.1]) {
    const tall = body === 'capsule' ? 1.4 * size : size, w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}${mapOf(Array(8).fill('########'), ' plane=xz depth=1')}entity c\n  pos 3.3 ${f(0.148 - tall)} 3.4\n  box ${size} ${f(tall)} ${size}\n  rigid ${body}\n`).world;
    for (let t = 0; t < 90; t++) step(w);
    const low = at(w, 'c', 'pos', 'y') + tall;
    assert.ok(Math.abs(low) < 0.02, `${body || 'crate'} of ${size}: it lies ${low} under the top`);
    freeLink(w);
  }
  // A corner of the tiles that is only near pushed at what went over it: of 40 crates 9 from a solid were held up, and 5 from a model.
  const flat = { pts: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), tris: Uint32Array.from([0, 2, 1, 0, 3, 2]) };
  MODELS.set('flat', flat as never);
  const floors = ['  solid\n', '  sprite mesh=flat\n  rigid mesh\n'];
  for (const from of floors) for (let k = 0; k < 40; k++) {
    const size = [0.5, 1, 2][k % 3], v = 3 + 6 * rnd(), a = (rnd() - 0.5) * 0.6, turn = 90 * (rnd() - 0.5);
    const go = (ground: string): number => {
      const w = parseScene(`world hz=${[30, 60, 120][k % 4 % 3]} gravity=0,20 physics=box3d\n${EYE}${ground}entity c\n  pos ${f(9 - size)} ${-size} ${f(5 - size / 2)}\n  box ${size} ${size} ${size}\n  rigid friction=0.1\n  rot ${f(turn)} 0 y\n  vel ${f(v * Math.cos(a))} 0 ${f(v * Math.sin(a))}\n`).world;
      for (let t = 0; t < 2 * w.hz; t++) step(w);
      const x = at(w, 'c', 'pos', 'x') - 9 + size;
      freeLink(w);
      return x;
    };
    const way = go(`entity a\n  pos 0 0 0\n  box 30 1 10\n${floors[0]}`), got = go(`entity a\n  pos 0 0 0\n  box 10 1 10\n${from}entity b\n  pos 10 0 0\n  tiles solid=# plane=xz depth=1\n${'    ####################\n'.repeat(10)}`);
    assert.ok(got > 0.8 * way, `${from.trim()}, crate ${k} of ${size} at ${f(v)}: ${got} of ${way}`);
  }
});

test('tiles (box3d): a ball or a capsule put down on the seam of two triangles stays there', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  // The triangle beside held it by the seam and not under its middle: it rolled off, ever faster to 0.017 a second.
  for (const body of ['ball', 'capsule']) for (const off of [0, 0.002]) {
    let more = '';
    const put: [number, number][] = [], tall = body === 'ball' ? 0.4 : 0.6;
    for (let i = 1; i < 30; i++) for (let j = 1 + i % 3; j < 30; j += 3) {
      const x = i / 2 + off, z = j / 2 + off;
      more += `entity b${put.length}\n  pos ${(x - 0.2).toFixed(3)} ${-tall} ${(z - 0.2).toFixed(3)}\n  box 0.4 ${tall} 0.4\n  rigid ${body}\n`;
      put.push([x, z]);
    }
    const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}${mapOf(Array(16).fill('#'.repeat(16)), ' plane=xz depth=1')}${more}`).world;
    for (let t = 0; t < 180; t++) step(w);
    put.forEach(([x, z], i) => { const far = Math.hypot(at(w, `b${i}`, 'pos', 'x') + 0.2 - x, at(w, `b${i}`, 'pos', 'z') + 0.2 - z); assert.ok(far < 0.001, `a ${body} at ${x}, ${z} went ${far}`); });
    freeLink(w);
  }
});

test('tiles (box3d): over ground that is slippery in places a body goes on at the same height, and a crate straight on', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  const plan = Array.from({ length: 8 }, (_, z) => Array.from({ length: 24 }, (_, x) => ((x + (z % 3)) % 7 < 3 ? '~' : '#')).join(''));
  for (const body of ['friction=0', 'ball']) for (const v of [0.7, 3, 12]) for (const z of [2.2, 3.4]) {
    const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\n${EYE}entity map\n  pos 0 0 0\n  surface friction=0.05 chars=~\n  tiles solid=#~ plane=xz\n${plan.map((r) => `    ${r}\n`).join('')}entity c\n  pos 2 -1 ${z}\n  box 1 1 1\n  rigid ${body}\n  vel ${v} 0 0\n`).world;
    let high = 0;
    for (let t = 0; t < (18 / v) * 60; t++) { step(w); high = Math.max(high, -1 - at(w, 'c', 'pos', 'y')); if (at(w, 'c', 'pos', 'x') > 21) break; }
    // (A ball that rolls has more grip on one ground than on the other, and may bear off a little.)
    assert.ok(high < 0.01 && Math.abs(at(w, 'c', 'pos', 'z') - z) < (body === 'ball' ? 0.3 : 0.1), `${body} at ${v}, row ${z}: ${high} up, ${at(w, 'c', 'pos', 'z') - z} aside`);
    if (body !== 'ball') assert.ok(at(w, 'c', 'pos', 'x') > 19, `stopped at ${at(w, 'c', 'pos', 'x')}`);
    freeLink(w);
  }
});

test('tiles (box3d): on a floor plan of steps and lanes balls and stacks put down stay where they are', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  // (Of broad bodies that slope where they meet: a slope that nothing lay over set balls rolling, some off the map.)
  const plan = Array.from({ length: 24 }, (_, z) => Array.from({ length: 24 }, (_, x) => ((x - z > -4 && x - z < 4) || (x - z > 9 && x - z < 14) ? '#' : '.')).join(''));
  for (const off of [0, 0.21, 0.42, 0.63, 0.84, 1.05]) {
    const full = (x: number, z: number): boolean => [-0.3, 0.3].every((a) => [-0.3, 0.3].every((b) => plan[Math.floor(z + b)]?.[Math.floor(x + a)] === '#'));
    let text = `world hz=60 gravity=0,20 physics=box3d\n${EYE}${mapOf(plan, ' plane=xz')}`, n = 0;
    const from: number[][] = [];
    for (let z = 0.5 + off / 2; z < 23.5; z += 1.3) for (let x = 0.4 + off; x < 23.6; x += 1.37) if (full(x, z)) {
      from.push([x, z]);
      const tall = n % 4 ? 1 : 3;
      for (let k = 0; k < tall; k++) text += `entity b${n}${k ? `_${k}` : ''}\n  pos ${(x - 0.25).toFixed(3)} ${-0.5 * (k + 1)} ${(z - 0.25).toFixed(3)}\n  box 0.5 0.5 0.5\n  rigid ${tall > 1 ? '' : 'ball'}\n`;
      n++;
    }
    assert.ok(n > 20);
    const w = parseScene(text).world;
    for (let t = 0; t < 400; t++) step(w);
    from.forEach(([x, z], i) => { const d = Math.hypot(at(w, `b${i}`, 'pos', 'x') + 0.25 - x, at(w, `b${i}`, 'pos', 'z') + 0.25 - z); assert.ok(d < 0.05, `${i % 4 ? 'a ball' : 'a stack'} at ${x}, ${z} moved ${d}\n${plan.join('\n')}`); });
    freeLink(w);
  }
});

/** The bodies of the map of a scene, by key, as a backend is given them; `sync` again after a change goes on with the same ones. */
function laid(deep: boolean): { bodies: Map<number, BodyDesc>; made: number[]; backend: Backend } {
  const bodies = new Map<number, BodyDesc>(), made: number[] = [];
  const world = { planar: !deep, addBody: (k: number, b: BodyDesc) => { made.push(k); assert.ok(!bodies.has(k), 'a key given twice'); bodies.set(k, { ...b, half: [...b.half], at: [...b.at], hull: b.hull?.map((h) => [...h]) }); }, removeBody: (k: number) => { assert.ok(bodies.delete(k), 'one taken away that is not there'); } };
  return { bodies, made, backend: { name: 'none', create: () => world, restore: () => world } as unknown as Backend };
}
/** The outline of a body on the plane of the map: its corners in order, at the height `z` (0 the bottom, 1 the top; left out, all of it). */
function corners(b: BodyDesc): number[][] {
  if (!b.hull) return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [b.at[0] + x * b.half[0], b.at[1] + y * b.half[1]]);
  const h = b.hull[0], p = [0, 1, 3, 2].map((k) => [b.at[0] + h[3 * k], b.at[1] + h[3 * k + 1]]);
  const turn = p.reduce((s, a, i) => s + a[0] * p[(i + 1) % 4][1] - a[1] * p[(i + 1) % 4][0], 0);
  return turn < 0 ? p.reverse() : p;
}
const inside = (p: number[][], x: number, y: number): boolean => p.every((a, i) => { const b = p[(i + 1) % p.length]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9; });

test('tiles: the bodies of any map cover it to its faces, none sticks out, and none has a corner on a face but at its ends; changed, they are those of the new map', () => {
  let seed = 5;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % n;
  for (let run = 0; run < 400; run++) {
    const R = 1 + rnd(9), C = 1 + rnd(9), fill = 20 + rnd(75), g = Array.from({ length: R }, () => Array.from({ length: C }, () => rnd(100) < fill));
    const rows = (): string => g.map((r) => r.map((c) => (c ? '#' : '.')).join('')).join('\n'), full = (r: number, c: number): boolean => g[r]?.[c] ?? false;
    const w = parseScene(`world physics=box2d\n${mapOf(rows().split('\n')).replace(' 0\n', '\n')}`).world, { bodies, made, backend } = laid(false);
    sync(w, backend);
    for (let change = 0; change < 3; change++) {
      if (change) { const r = rnd(R), c = rnd(C); g[r][c] = !g[r][c]; w.get(w.ids.get('map')!, 'tiles')!.rows = rows(); made.length = 0; sync(w, backend); }
      const all = [...bodies.values()].map(corners), says = `run ${run}, change ${change}:\n${rows()}\n`;
      const covered = (x: number, y: number): boolean => all.some((p) => inside(p, x, y));
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) for (const [x, y] of [[0.5, 0.5], [0.001, 0.3], [0.999, 0.7], [0.3, 0.001], [0.7, 0.999], [0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98], [0.06, 0.93]]) {
        // Nothing where the cell is empty. Where it is solid, its middle and what lies by a face; a crack deep inside is nothing to anyone.
        const by = [[-0.03, 0], [0.03, 0], [0, -0.03], [0, 0.03]].some(([a, b]) => !full(Math.floor(r + y + b), Math.floor(c + x + a)));
        if (!full(r, c) || by || x === 0.5) assert.equal(covered(c + x, r + y), full(r, c), `${says}(${c + x}, ${r + y})`);
      }
      // A corner nearer to a face than a crate sinks into it is at an end of that face (a corner of the outline).
      for (const p of all) for (const [x, y] of p) {
        const X = Math.round(x), Y = Math.round(y), fx = Math.abs(x - X) < 0.03, fy = Math.abs(y - Y) < 0.03, c = Math.floor(x), r = Math.floor(y);
        if (fx && fy) { const n = +full(Y - 1, X - 1) + +full(Y - 1, X) + +full(Y, X - 1) + +full(Y, X); assert.ok(n !== 2 || full(Y - 1, X - 1) === full(Y, X), `${says}a corner on a face (${x}, ${y})`); }
        else if (fx) assert.equal(full(r, X - 1), full(r, X), `${says}a corner on a face (${x}, ${y})`);
        else if (fy) assert.equal(full(Y - 1, c), full(Y, c), `${says}a corner on a face (${x}, ${y})`);
      }
      // The same bodies as the map would be given from the start.
      const v = parseScene(`world physics=box2d\n${mapOf(rows().split('\n')).replace(' 0\n', '\n')}`).world, fresh = laid(false);
      sync(v, fresh.backend);
      assert.deepEqual([...bodies].sort((a, b) => a[0] - b[0]), [...fresh.bodies].sort((a, b) => a[0] - b[0]), says);
    }
  }
});

// On Box3D the bodies of a map in a 3D scene are the skin of its cells, made in the backend: read back from it.
test('tiles (box3d): the skin of any map covers each face of its cells once and nothing else, knows of each edge what the map has beside it, and changed is that of the new map', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  let seed = 11;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % n;
  for (let run = 0; run < 120; run++) {
    // (Every eighth may be larger than one piece of a map, 16 cells.)
    const most = run % 8 ? 9 : 34, R = 1 + rnd(most), C = 1 + rnd(most), fill = 25 + rnd(76), ice = run % 3 ? 0 : 50, flat = run % 2 === 0;
    const g = Array.from({ length: R }, () => Array.from({ length: C }, () => (rnd(100) >= fill ? '.' : rnd(100) < ice ? '~' : '#')));
    const rows = (): string[] => g.map((r) => r.join('')), cell = (a: number, b: number): string => g[Math.floor(b)]?.[Math.floor(a)] ?? '.';
    const world = (): World => parseScene(`world physics=box3d gravity=0,20\n${EYE}entity map\n  pos 0 0 0\n${ice ? '  surface friction=0.1 chars=~\n' : ''}  tiles solid=#~ depth=1${flat ? ' plane=xz' : ''}\n${rows().map((r) => `    ${r}\n`).join('')}entity far\n  pos 0 -900 0\n  box 1 1 1\n  rigid\n`).world;
    // Its triangles, by body: along a row, down the rows, into the depth.
    const skin = (w: World): Map<number, Float32Array> => new Map([...w.link!.maps.get(w.ids.get('map')!)!.ids].map((n) => [n, w.link!.world.triangles!(tileKey(w.ids.get('map')!, n))]));
    const w = world();
    step(w);
    for (let change = 0; change < 2; change++) {
      if (change) { g[rnd(R)][rnd(C)] = '.#~'[rnd(ice ? 3 : 2)]; w.get(w.ids.get('map')!, 'tiles')!.rows = rows().join('\n'); step(w); }
      const says = `run ${run}, change ${change}, ${flat ? 'xz' : 'xy'}:\n${rows().join('\n')}\n`, tris: { ch: string; p: number[][]; angle: number[]; axis: number; to: number }[] = [];
      for (const [n, all] of skin(w)) for (let i = 0; i < all.length; i += 12) {
        const p = [0, 1, 2].map((k) => { const [x, y, z] = all.subarray(i + 3 * k, i + 3 * k + 3); return flat ? [x, z, y] : [x, y, z]; });
        // The axis it faces along, and which way (its corners go round it the other way in the mirror that a floor plan's axes are).
        const u = [0, 1, 2].map((k) => p[1][k] - p[0][k]), v = [0, 1, 2].map((k) => p[2][k] - p[0][k]), c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const axis = c.reduce((m, x, k) => (Math.abs(x) > Math.abs(c[m]) ? k : m), 0);
        tris.push({ ch: (n & 15) === 5 ? '~' : '#', p, angle: [...all.subarray(i + 9, i + 12)], axis, to: Math.sign(c[axis]) * (flat ? -1 : 1) });
      }
      const within = (t: { p: number[][]; axis: number }, q: number[]): boolean => {
        const [i, j] = [0, 1, 2].filter((k) => k !== t.axis), s = t.p.map((a, k) => { const b = t.p[(k + 1) % 3]; return (b[i] - a[i]) * (q[j] - a[j]) - (b[j] - a[j]) * (q[i] - a[i]); });
        return s.every((x) => x > 0) || s.every((x) => x < 0);
      };
      const by = Map.groupBy(tris, (t) => `${t.axis} ${t.to} ${Math.round(t.p[0][t.axis])}`);
      const cover = (axis: number, to: number, q: number[]): string => (by.get(`${axis} ${to} ${q[axis]}`) ?? []).filter((t) => within(t, q)).map((t) => t.ch).join('');
      for (let b = 0; b < R; b++) for (let a = 0; a < C; a++) {
        const ch = g[b][a], own = ch === '.' ? '' : ch;
        for (const [x, y] of [[0.503, 0.471], [0.0123, 0.31], [0.9871, 0.7123], [0.29, 0.0117], [0.713, 0.9891]]) for (const d of [0, 1]) assert.equal(cover(2, d ? 1 : -1, [a + x, b + y, d]), own, `${says}broad face ${d} at ${a + x}, ${b + y}`);
        for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) for (const along of [0.0131, 0.517, 0.9877]) {
          const q = da ? [a + (da + 1) / 2, b + along, 0.437] : [a + along, b + (db + 1) / 2, 0.437];
          assert.equal(cover(da ? 0 : 1, da + db, q), cell(a + da, b + db) === '.' ? own : '', `${says}side at ${q}`);
        }
      }
      // Past each edge the cells go on: flat, or bent in where one is in front too. Nothing there: it bends away (also where another cell touches by the corner alone).
      for (const t of tris) t.p.forEach((a, k) => {
        const b = t.p[(k + 1) % 3], far = t.p[(k + 2) % 3], [i, j] = [0, 1, 2].filter((x) => x !== t.axis), q = a.map((x, n) => (x + b[n]) / 2), edge = [b[i] - a[i], b[j] - a[j]], long = Math.hypot(edge[0], edge[1]), out = [edge[1] / long, -edge[0] / long];
        if (out[0] * (far[i] - q[i]) + out[1] * (far[j] - q[j]) > 0) { out[0] *= -1; out[1] *= -1; }
        q[i] += 0.03 * out[0]; q[j] += 0.03 * out[1];
        const full = (z: number): boolean => { const r = q.slice(); r[t.axis] += z * t.to; return r[2] > 0 && r[2] < 1 && cell(r[0], r[1]) !== '.'; };
        assert.equal(Math.sign(t.angle[k]), full(-0.03) ? (full(0.03) ? -1 : 0) : 1, `${says}the edge at ${q}, facing ${t.to} along ${t.axis}: ${t.angle[k]}`);
      });
      const v = world();
      step(v);
      assert.deepEqual([...skin(w)].sort((a, b) => a[0] - b[0]), [...skin(v)].sort((a, b) => a[0] - b[0]), says);
      freeLink(v);
    }
    freeLink(w);
  }
});

test('tiles: a cell broken in a large map makes a few bodies anew, not the map', () => {
  const n = 120, rows = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r % 10 === 0 || c % 10 === 0) && r % 10 !== 5 && c % 10 !== 5 ? '#' : '.').join(''));
  for (const deep of [false, true]) {
    const w = parseScene(`world physics=${deep ? 'box3d' : 'box2d'}\n${deep ? EYE : ''}${mapOf(rows, deep ? ' plane=xz' : '')}`).world, { bodies, made, backend } = laid(deep), cells: number[] = [];
    // (Box3D makes a body of all cells of a piece of the map in a 3D scene: how many cells it is asked to make anew.)
    const tiles = (_: unknown, pieces: TilePiece[]): void => { for (const p of pieces) { made.push(p.key); cells.push(p.n * p.h); assert.ok(!bodies.has(p.key), 'a key given twice'); bodies.set(p.key, {} as BodyDesc); } };
    if (deep) Object.assign((backend as unknown as { create(): object }).create(), { tiles });
    const of = (): number => cells.splice(0).reduce((a, b) => a + b, 0);
    sync(w, backend);
    // (A piece without a solid cell has no body.)
    if (deep) assert.ok(of() > 0.9 * n * n); else assert.ok(bodies.size > 500);
    const t = w.get(w.ids.get('map')!, 'tiles')!;
    // In the middle of a piece, and at a corner where four meet.
    for (const [r, c] of [[50, 53], [80, 48]]) {
      made.length = 0;
      t.rows = rows.map((q, i) => (i === r ? `${q.slice(0, c)}${q[c] === '#' ? '.' : '#'}${q.slice(c + 1)}` : q)).join('\n');
      sync(w, backend);
      assert.ok(made.length > 0 && made.length < 12, `${made.length} of ${bodies.size}`);
      if (deep) assert.ok(of() <= (n * n) / 8);
      t.rows = rows.join('\n');
      sync(w, backend);
      of();
    }
    made.length = 0;
    sync(w, backend);
    assert.equal(made.length, 0);
  }
});
