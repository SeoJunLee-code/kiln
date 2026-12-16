// Navigation: movers find their way around solids, the same way everywhere.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { firstStep } from '../src/nav.ts';
import { KilnFail, parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const at = (w: World, name: string, f: string): number => (w.get(w.ids.get(name)!, 'pos')![f] as number) / ONE;
const steps = (w: World, n: number): void => { for (let t = 0; t < n; t++) step(w); };
const mover = (name: string, x: number, y: number, nav: string): string => `entity ${name}\n  pos ${x} ${y}\n  box 0.8 0.8\n  vel\n  nav ${nav}\n`;
const goal = (x: number, y: number): string => `entity goal\n  pos ${x} ${y}\n  box 0.8 0.8\n`;
// A wall with its only gap at the bottom.
const MAZE = 'entity walls\n  pos 0 0\n  tiles\n    ##########\n    #...#....#\n    #...#....#\n    #...#....#\n    #........#\n    ##########\n';

test('nav: the first step goes around, takes no corner, and gets as close as it can', () => {
  const wall = new Set(['1,0', '1,1']);
  const open = (u: number, v: number): boolean => Math.abs(u) < 6 && Math.abs(v) < 6 && !wall.has(`${u},${v}`);
  assert.deepEqual(firstStep(open, [0, 0], [3, 0]), [0, -1]);
  assert.equal(firstStep(open, [0, 0], [0, 0]), null);
  assert.deepEqual(firstStep(open, [0, 0], [9, 9]), [0, 1]);
});

test('nav: a mover walks round the wall to its target, says so once, and never enters a wall', () => {
  const w = parseScene(`${MAZE}${mover('wolf', 1.1, 1.1, 'goal 4 event=bitten')}${goal(7.1, 1.1)}`).world;
  let lowest = 0, events = 0;
  for (let t = 0; t < 400; t++) {
    step(w);
    events += w.events.filter((e) => e.name === 'bitten' && e.tick === w.tick - 1).length;
    lowest = Math.max(lowest, at(w, 'wolf', 'y'));
    const x = at(w, 'wolf', 'x'), y = at(w, 'wolf', 'y');
    assert.ok(!(x + 0.8 > 4 && x < 5 && y < 4), `in the wall at ${x},${y}`);
  }
  assert.ok(lowest > 3.9, `went down only to ${lowest}`);
  assert.ok(Math.abs(at(w, 'wolf', 'x') - 7.1) < 0.01 && Math.abs(at(w, 'wolf', 'y') - 1.1) < 0.01, `ended at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')}`);
  assert.equal(events, 1);
});

// Pinned: CI runs this on three operating systems.
const PINNED = '96ba5cad';
const scene = `world seed=3\n${MAZE}${mover('wolf', 1.1, 1.1, '#prey 3 reach=1')}${mover('cub', 2.1, 3.1, 'wolf 2')}entity goal\n  pos 7.1 1.1\n  box 0.8 0.8\n  tag prey\n  vel\n  pace y 1.1 3.9 1\n`;

test('nav: same scene, same walk; a saved state goes on the same way', () => {
  const w = parseScene(scene).world;
  steps(w, 90);
  const copy = parseScene(serialize(w)).world;
  copy.tick = w.tick;
  steps(w, 200);
  steps(copy, 200);
  assert.equal(hash(copy), hash(w));
  assert.equal(hash(w), PINNED);
});

test('nav: with no way through it goes as close as it can; a door that goes opens the way', () => {
  const shut = parseScene(`entity door\n  pos 4 4\n  box 1 1\n  solid\n${MAZE}${mover('wolf', 1.1, 1.1, 'goal 4')}${goal(7.1, 1.1)}`).world;
  steps(shut, 300);
  assert.ok(at(shut, 'wolf', 'x') < 3.2 && at(shut, 'wolf', 'x') > 2.8, `waits at ${at(shut, 'wolf', 'x')}`);
  shut.despawn(shut.ids.get('door')!);
  steps(shut, 300);
  assert.ok(Math.abs(at(shut, 'wolf', 'x') - 7.1) < 0.01, `ended at ${at(shut, 'wolf', 'x')}`);
});

test('nav: on a 3D floor, around a block', () => {
  const w = parseScene(`entity block\n  pos 3 0 -2\n  box 1 1 5\n  solid\nentity a\n  pos 0.1 0 0.1\n  box 0.8 1 0.8\n  vel\n  nav goal 4 plane=xz\nentity goal\n  pos 6.1 0 0.1\n  box 0.8 1 0.8\n`).world;
  steps(w, 400);
  assert.ok(Math.abs(at(w, 'a', 'x') - 6.1) < 0.01 && Math.abs(at(w, 'a', 'z') - 0.1) < 0.01);
});

test('nav: mistakes are errors or warnings, and only games that use it carry it', async () => {
  assert.throws(() => parseScene('entity a\n  pos 0 0\n  box 1 1\n  vel\n  nav b 1 plane=yz\n'), KilnFail);
  const lint = (await command('check', { scene: 'world gravity=0,-20\nentity a\n  pos 0 0\n  box 1 1\n  vel\n  body\n  nav hero 2\n' })).text;
  assert.match(lint, /^W K311 scene nav on 'a' walks to 'hero'/m);
  // A side view plans for gravity down y; gravity up is warned about, gravity down is not.
  assert.match(lint, /^W K323 /m);
  assert.doesNotMatch((await command('check', { scene: 'world gravity=0,20\nentity a\n  pos 0 0\n  box 1 1\n  vel\n  body\n  nav b 2 jump=8\nentity b\n  pos 3 0\n  box 1 1\n' })).text, /K323/);
  const dir = mkdtempSync(join(tmpdir(), 'kiln-nav-'));
  const game = (text: string): { parts: string[]; written: string[] } => {
    writeFileSync(join(dir, 'game.kiln'), text);
    return build(join(dir, 'game.kiln'), mkdtempSync(join(tmpdir(), 'kiln-nav-out-')));
  };
  const withNav = game(scene);
  assert.ok(withNav.parts.includes('nav') && withNav.written.includes('engine/src/nav.js'));
  const without = game(goal(1, 1));
  assert.ok(!without.parts.includes('nav') && !without.written.includes('engine/src/nav.js'));
});

// 2026-12-02: a chaser that is stopped short plans again, and one with gravity keeps to the floor.
const audit = (name: string): string => fileURLToPath(new URL(`./fixtures/audit-2026-12-01/${name}`, import.meta.url));
const rapier = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
const bites = (text: string): number[] => [...text.matchAll(/^event (\d+) bitten /gm)].map((m) => +m[1]);

test('nav: a chaser stopped short by a heavy crate goes round it and bites', { skip: rapier }, async () => {
  const r = await command('run', { file: audit('nav_crate.kiln'), inputFile: audit('nav_crate.input'), ticks: 900, events: true });
  assert.equal(r.code, 0, r.text);
  assert.equal(bites(r.text)[0], 191, r.text);
});

test('nav: on a 3D floor with gravity, the chaser goes round the wall and never walks off the floor', async () => {
  const w = parseScene(readFileSync(audit('nav3d.kiln'), 'utf8')).world, ys: number[] = [];
  for (let t = 0; t < 400; t++) { step(w); ys.push(at(w, 'wolf', 'y')); }
  assert.ok(Math.max(...ys) <= -0.79, `the wolf fell to y=${Math.max(...ys)}`);
  assert.equal(w.events.find((e) => e.name === 'bitten')?.tick, 311);
});

test('nav: it does not plan over a gap with no floor, but round by the bridge', async () => {
  const r = await command('test', { file: audit('nav_gap.kiln'), events: true });
  assert.equal(r.code, 0, r.text);
  assert.doesNotMatch(r.text, /^event \d+ fell /m);
  assert.equal(bites(r.text)[0], 362, r.text);
});

test('nav: on plane=xz a target on a shelf above is out of reach', async () => {
  const r = await command('test', { file: audit('nav_under.kiln'), events: true });
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(bites(r.text), []);
});

/** The search as it was before it kept its tables in typed arrays (Map, Set, a heap of arrays): the answers must not change. */
function firstStepBefore(open: (cu: number, cv: number) => boolean, from: number[], to: number[]): number[] | null {
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  const key = (cu: number, cv: number): number => (cu + 32768) * 65536 + (cv + 32768);
  const guess = (cu: number, cv: number): number => {
    const du = Math.abs(cu - to[0]), dv = Math.abs(cv - to[1]);
    return 10 * Math.max(du, dv) + 4 * Math.min(du, dv);
  };
  const heap: number[][] = [];
  const less = (a: number[], b: number[]): boolean => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0;
  let found = 0;
  const push = (cu: number, cv: number, cost: number, first: number[] | null): void => {
    const h = guess(cu, cv), e: number[] = [cost + h, h, found++, cu, cv, cost, ...(first ?? [])];
    let i = heap.push(e) - 1;
    for (let up = (i - 1) >> 1; i > 0 && less(e, heap[up]); up = (i - 1) >> 1) { heap[i] = heap[up]; i = up; }
    heap[i] = e;
  };
  const pop = (): number[] => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c++;
        if (!less(heap[c], last)) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const best = new Map<number, number>([[key(from[0], from[1]), 0]]);
  const done = new Set<number>();
  push(from[0], from[1], 0, null);
  let closest: number[] = heap[0];
  while (heap.length && done.size < 4096) {
    const at = pop(), cu = at[3], cv = at[4], k = key(cu, cv);
    if (done.has(k)) continue;
    done.add(k);
    if (at[1] < closest[1]) closest = at;
    if (at[1] === 0) break;
    for (let i = 0; i < 8; i++) {
      const [du, dv] = DIRS[i], nu = cu + du, nv = cv + dv, nk = key(nu, nv);
      const cost = at[5] + (i < 4 ? 10 : 14);
      if (done.has(nk) || cost >= (best.get(nk) ?? Infinity)) continue;
      if (!open(nu, nv) || (i >= 4 && (!open(nu, cv) || !open(cu, nv)))) continue;
      best.set(nk, cost);
      push(nu, nv, cost, at.length > 6 ? [at[6], at[7]] : [nu, nv]);
    }
  }
  return closest.length > 6 ? [closest[6], closest[7]] : null;
}

test('nav: the search finds the same first step as it did before, on random ground', () => {
  let seed = 7;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  for (let run = 0; run < 400; run++) {
    // Walls at some density in a field of some size; past its edge everything is open, or (every third) nothing is.
    const size = 4 + rnd(60), density = rnd(45), bounded = run % 3 === 0, walls = new Set<number>();
    for (let i = 0; i < (size * size * density) / 100; i++) walls.add(rnd(size) * 1000 + rnd(size));
    const open = (u: number, v: number): boolean => (u < 0 || v < 0 || u >= size || v >= size ? !bounded : !walls.has(u * 1000 + v));
    const from = [rnd(size), rnd(size)], to = run % 7 === 0 ? [rnd(400) - 200, rnd(400) - 200] : [rnd(size), rnd(size)];
    assert.deepEqual(firstStep(open, from, to), firstStepBefore(open, from, to), `run ${run}: ${size} ${density}% from ${from} to ${to}`);
  }
});

test('nav: on ground with few walls, and to cells far off (the way the search goes straight down its first level), the same first step as before', () => {
  let seed = 11;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  for (let run = 0; run < 600; run++) {
    const size = 4 + rnd(120), density = rnd(5), bounded = run % 3 === 0, walls = new Set<number>();
    for (let i = 0; i < (size * size * density) / 100; i++) walls.add(rnd(size) * 1000 + rnd(size));
    const open = (u: number, v: number): boolean => (u < 0 || v < 0 || u >= size || v >= size ? !bounded : !walls.has(u * 1000 + v));
    // Every fifth far past the limit of the search: it heads for the closest cell it got to.
    const far = run % 5 === 0 ? 9000 : 300, from = [rnd(size), rnd(size)], to = run % 2 ? [rnd(2 * far) - far, rnd(2 * far) - far] : [rnd(size), rnd(size)];
    assert.deepEqual(firstStep(open, from, to), firstStepBefore(open, from, to), `run ${run}: ${size} ${density}% from ${from} to ${to}`);
  }
});

test('nav: movers of four sizes and cells, round pillars and a door that paces, walk as they did (what one learns of the ground serves the next)', () => {
  const sizes = [0.4, 0.6, 0.8, 1.2], cells = [0.5, 1, 1, 2];
  let s = 'world hz=60\nentity hero\n  pos 1 1\n  box 0.8 0.8\n  vel 2 0\n  pace x 0 14 2\n';
  for (let i = 0; i < 6; i++) s += `entity p${i}\n  pos ${3 + 2 * i} ${2 + ((i * 5) % 9)}\n  box 1 2\n  solid\n`;
  s += 'entity door\n  pos 8 1\n  box 1 1\n  solid\n  vel 0 1\n  pace y 1 9 1\n';
  for (let i = 0; i < 12; i++) s += `entity m${i}\n  pos ${(i * 7) % 15}.${i % 10} ${3 + (i * 3) % 8}.5\n  box ${sizes[i % 4]} ${sizes[i % 4]}\n  vel\n  nav ${i % 5 ? 'hero' : `m${(i + 1) % 12}`} ${1 + (i % 3)} cell=${cells[(i >> 2) % 4]}\n`;
  const w = parseScene(s).world;
  steps(w, 900);
  // Pinned before the search kept its tables in typed arrays and the cells it found open for the next mover.
  assert.equal(hash(w), 'cb24df64');
});

test('nav: what was found open is kept from tick to tick only while the still ground is as it was', () => {
  // Walls moved, grown, dropped or set moving from outside a step (as a script does, with no count raised), and a map's rows rewritten.
  const wall = (name: string, x: number, y: number): string => `entity ${name}\n  pos ${x} ${y}\n  box 1 1\n  solid\n`;
  const make = (): World => parseScene(`world hz=60\n${MAZE}${wall('a', 6, 2)}${wall('b', 2, 2)}${wall('c', 5, 4)}${mover('wolf', 1.1, 1.1, 'goal 2')}${mover('fox', 1.1, 3.1, 'goal 2')}${goal(7.1, 2.1)}`).world;
  const pos = (w: World, name: string): Record<string, unknown> => w.get(w.ids.get(name)!, 'pos')!;
  const changes: [number, (w: World) => void][] = [
    // The gap at the bottom shut by a wall put in it; then a way opened higher up, and shut by a wall grown into it.
    [20, (w) => { pos(w, 'a').x = 4 * ONE; pos(w, 'a').y = 4 * ONE; }],
    [60, (w) => { const t = w.get(w.ids.get('walls')!, 'tiles')!; t.rows = (t.rows as string).replace('#...#....#\n#...#....#\n#...', '#...#....#\n#........#\n#...'); }],
    [100, (w) => { w.get(w.ids.get('b')!, 'box')!.w = 3 * ONE; }],
    // The bottom gap opened again: its wall taken away, then one beside it set moving.
    [140, (w) => w.drop(w.ids.get('a')!, 'solid')],
    [180, (w) => w.add(w.ids.get('c')!, 'vel', { x: 0, y: 0, z: 0 })],
  ];
  const run = (fresh: boolean, change: boolean): string[] => {
    const w = make(), other = make(), out: string[] = [];
    for (let t = 0; t < 400; t++) {
      if (change) for (const [at, f] of changes) if (at === t) { out.push(hash(w)); f(w); }
      step(w);
      // Another world stepped in between: its ground is not this one's, so nothing found is kept.
      if (fresh) step(other);
    }
    out.push(hash(w));
    return out;
  };
  const kept = run(false, true);
  assert.deepEqual(kept, run(true, true));
  assert.notEqual(kept.at(-1), run(false, false).at(-1));
});
