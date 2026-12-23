// Tile maps as rigid bodies meet them (src/rigid.ts `lay`): what slides or rolls over tiles goes as it does over one solid. With a body
// for each cell a crate was caught by the side of the next cell, which is as high as the floor: at speed 1 it stopped every time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash } from '../src/physics.ts';
import type { Backend, BodyDesc } from '../src/physics.ts';
import { sync } from '../src/rigid.ts';
import { parseScene } from '../src/scene.ts';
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

test('tiles (box3d): over a floor plan with holes a ball rolls as over one solid and few crates are stopped; one a hair thin holds', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  // The top is made up of several broad pieces: there was a gap where two met, and their sides stopped a crate.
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
  // (With a body for each cell: 24. It was 5 when this was written.)
  assert.ok(stopped <= 8, `${stopped} of 24 crates were stopped`);
});

test('tiles (box3d): on a floor plan of steps and lanes balls and stacks put down stay where they are', { skip: existsSync(root(`backends/${BUILT.box3d}`)) ? false : 'the box3d backend is not installed' }, async () => {
  await loadBackend('box3d');
  // Broad pieces that meet along part of a side only: a slope there that nothing lay over set balls rolling, some off the map.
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

test('tiles, 3D: every place of the top of a floor plan is under the level part of some piece, and none sticks out; changed, they are those of the new map', () => {
  let seed = 11;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % n;
  for (let run = 0; run < 150; run++) {
    const R = 2 + rnd(8), C = 2 + rnd(8), fill = 30 + rnd(68), g = Array.from({ length: R }, () => Array.from({ length: C }, () => rnd(100) < fill));
    const rows = (): string[] => g.map((r) => r.map((c) => (c ? '#' : '.')).join('')), full = (x: number, z: number): boolean => g[Math.floor(z)]?.[Math.floor(x)] ?? false;
    const world = (): World => parseScene(`world physics=box3d\n${EYE}${mapOf(rows(), ' plane=xz')}`).world;
    const w = world(), { bodies, backend } = laid(true);
    sync(w, backend);
    for (let change = 0; change < 2; change++) {
      if (change) { const r = rnd(R), c = rnd(C); g[r][c] = !g[r][c]; w.get(w.ids.get('map')!, 'tiles')!.rows = rows().join('\n'); sync(w, backend); }
      const says = `run ${run}, change ${change}:\n${rows().join('\n')}\n`, level: number[][] = [];
      for (const b of bodies.values()) {
        // From where to where it is as high as the top (0; y grows down), and all of it.
        const h = b.hull ? b.hull[0] : [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [x * b.half[0], -b.half[1], z * b.half[2]])), at = (k: number, top: boolean): number[] => { const v: number[] = []; for (let i = 0; i < h.length; i += 3) if (!top || b.at[1] + h[i + 1] < 1e-9) v.push(b.at[k] + h[i + k]); return v; };
        const xs = at(0, true), zs = at(2, true), X = at(0, false), Z = at(2, false);
        if (xs.length) level.push([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]);
        for (let z = Math.min(...Z) + 0.01; z < Math.max(...Z); z += 0.2) for (let x = Math.min(...X) + 0.01; x < Math.max(...X); x += 0.2) assert.ok(full(x, z), `${says}a body in the empty cell at ${x}, ${z}`);
      }
      for (let z = 0.03; z < R; z += 0.094) for (let x = 0.03; x < C; x += 0.094) {
        // (The rim is 0.05 of a cell in.)
        if (![-0.06, 0, 0.06].every((a) => [-0.06, 0, 0.06].every((b) => full(x + a, z + b)))) continue;
        assert.ok(level.some(([x0, x1, z0, z1]) => x >= x0 - 1e-6 && x <= x1 + 1e-6 && z >= z0 - 1e-6 && z <= z1 + 1e-6), `${says}nothing level at ${x}, ${z}`);
        // Away from the rim well inside one: where two level parts only met, a slow crate tipped into the floor as it went from one to the next.
        if ([-0.11, 0, 0.11].every((a) => [-0.11, 0, 0.11].every((b) => full(x + a, z + b)))) assert.ok(level.some(([x0, x1, z0, z1]) => x > x0 + 0.04 && x < x1 - 0.04 && z > z0 + 0.04 && z < z1 - 0.04), `${says}only the edge of a level part at ${x}, ${z}`);
      }
      const fresh = laid(true);
      sync(world(), fresh.backend);
      assert.deepEqual([...bodies].sort((a, b) => a[0] - b[0]), [...fresh.bodies].sort((a, b) => a[0] - b[0]), says);
    }
  }
});

test('tiles: a cell broken in a large map makes a few bodies anew, not the map', () => {
  const n = 120, rows = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (r % 10 === 0 || c % 10 === 0) && r % 10 !== 5 && c % 10 !== 5 ? '#' : '.').join(''));
  for (const deep of [false, true]) {
    const w = parseScene(`world physics=${deep ? 'box3d' : 'box2d'}\n${deep ? EYE : ''}${mapOf(rows, deep ? ' plane=xz' : '')}`).world, { bodies, made, backend } = laid(deep);
    sync(w, backend);
    assert.ok(bodies.size > 500);
    made.length = 0;
    const t = w.get(w.ids.get('map')!, 'tiles')!;
    t.rows = rows.map((r, i) => (i === 50 ? `${r.slice(0, 53)}.${r.slice(54)}` : r)).join('\n');
    sync(w, backend);
    assert.ok(made.length > 0 && made.length < 12, `${made.length} of ${bodies.size}`);
    made.length = 0;
    sync(w, backend);
    assert.equal(made.length, 0);
  }
});
