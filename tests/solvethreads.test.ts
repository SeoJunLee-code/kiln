// solve, one search shared out over threads (src/solvethreads.ts): the nodes are taken in the order one thread takes
// them, so the input, the states and every line said are the same for any number of threads.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';
import { cloneWorld, solve } from '../src/solve.ts';
import type { SolveOptions } from '../src/solve.ts';
import { handTest, pack, solveThreads, unpack } from '../src/solvethreads.ts';
import type { ThreadProfile } from '../src/solvethreads.ts';
import { serialize } from '../src/scene.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const DODGE = root('proof/demos/dodge/play.kiln');
const profile = (): ThreadProfile => ({ waitMs: 0, commitMs: 0, busyMs: [], packMs: [], cpuMs: [], idleMs: [], moved: 0, messages: 0 });

/** What `solve` is given for a scene, as the command makes it (src/commands.ts). */
async function options(file: string, more: SolveOptions = {}): Promise<{ text: string; opts: SolveOptions & { file: string } }> {
  // (The scripts first: they may declare components the scene uses.)
  const text = readFileSync(file, 'utf8'), mods = await loadMods(text, file), scene = parseScene(text, file);
  const scripts = scene.uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
  return { text, opts: { file, mods, scripts, ...more } };
}

test('solve threads, one search: dodge to 3,000 states says the same with 1, 2 and 4 threads, to the letter', { timeout: 120000 }, async () => {
  const said: string[] = [];
  for (const threads of [1, 2, 4]) {
    const r = await command('solve', { file: DODGE, stepTicks: 20, maxStates: 3000, budget: 300, threads });
    assert.equal(r.code, 1, r.text);
    said.push(r.text);
  }
  assert.match(said[0], /^fail tick=\d+ states=\d+$/m);
  assert.equal(said[1], said[0]);
  assert.equal(said[2], said[0]);
  // And the threads did take the search (it goes wide: each node's children wait behind the rest of its depth).
  const { text, opts } = await options(DODGE, { stepTicks: 20, maxStates: 3000 });
  const prof = profile(), shared = await solveThreads(text, opts, 4, text, 0, prof);
  assert.equal(prof.fallback, undefined);
  assert.ok(prof.handedAt && prof.handedAt.states < 3000, JSON.stringify(prof.handedAt));
  assert.ok(prof.moved > 0, 'worlds moved between threads');
  assert.deepEqual(shared, solve(text, opts));
});

test('solve threads, one search: a child kept without its world and made again when it is new says what one thread says', { timeout: 120000 }, async () => {
  const { text, opts } = await options(DODGE, { stepTicks: 20, maxStates: 3000 });
  const alone = solve(text, opts);
  try {
    for (const lazy of ['all', 'none', 'some'] as const) {
      handTest.lazy = lazy;
      const prof = profile();
      assert.deepEqual(await solveThreads(text, opts, 4, text, 0, prof), alone, lazy);
      assert.equal(prof.fallback, undefined);
      assert.ok(prof.handedAt, lazy);
      const taken = alone.states - prof.handedAt!.states;
      // All: each child that turns out new is made again when it is gone on from or moved (most of the states the
      // threads took: not those still waiting at the end).
      if (lazy === 'all') assert.ok(prof.redone! > taken / 2 && prof.lazy! > prof.redone!, JSON.stringify([prof.lazy, prof.redone, taken]));
      if (lazy === 'none') assert.equal(prof.lazy, 0);
      // Some (as solve does): most children whose state is seen, and few made again.
      if (lazy === 'some') assert.ok(prof.lazy! > taken && prof.redone! < taken / 10, JSON.stringify([prof.lazy, prof.redone, taken]));
    }
  } finally { handTest.lazy = 'some'; }
});

test('solve threads, one search: ferry is solved with the same input and states, the threads taking it from its first node', { timeout: 120000 }, async () => {
  const file = root('examples/ferry.kiln'), { text, opts } = await options(file);
  const alone = solve(text, opts);
  assert.ok(alone.ok, alone.note);
  for (const threads of [2, 4]) {
    const prof = profile();
    assert.deepEqual(await solveThreads(text, opts, threads, text, -1, prof), alone, `${threads} threads`);
    assert.deepEqual(prof.handedAt?.states, 1);
    assert.equal(prof.fallback, undefined);
  }
  // The command, with the threads it takes by itself: ferry goes deep (a node's best child is mostly the next), so it stays on one.
  const one = await command('solve', { file, threads: 1 }), auto = await command('solve', { file });
  assert.equal(auto.text, one.text);
  assert.match(one.text, /^ok solved tick=\d+ states=\d+$/m);
});

test('solve threads, one search: every example searched by threads from its first node gives what one thread gives', { timeout: 600000 }, async () => {
  const dir = root('examples'), names = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort();
  const why = new Map<string, string>();
  let shared = 0;
  for (const name of names) {
    // A 3D example with one hold, so that it is one search.
    const { text, opts } = await options(join(dir, name), { maxStates: 2500, stepTicks: /3d\.kiln$/.test(name) ? 10 : undefined });
    let alone: unknown, threads: unknown;
    try { alone = solve(text, opts); } catch (e) { alone = (e as Error).message; }
    const prof = profile();
    try { threads = await solveThreads(text, opts, 3, text, -1, prof); } catch (e) { threads = (e as Error).message; }
    assert.deepEqual(threads, alone, name);
    if (prof.fallback) why.set(name, prof.fallback);
    else if (prof.handedAt) shared++;
  }
  // Physics scenes stay on one thread; most others are shared out.
  assert.ok(shared >= names.length / 2, `shared ${shared} of ${names.length}; one thread: ${[...why].map(([n, w]) => `${n}: ${w}`).join('; ')}`);
});

test('solve threads, one search: a line that reads an early tick sends it round again with the tick in a state, and the threads take both passes', { timeout: 120000 }, async () => {
  // At tick 90 the hero must be past x 6, beyond the wall: the first pass ends with no answer and runs cut by that
  // line, so the search goes round again with the tick in a state (src/solve.ts conclude), both passes counted.
  const scene = 'world hz=60 gravity=0,0\nentity hero\n  pos 1 1\n  vel\n  box 0.8 0.8\n  ctrl 4\nentity wall\n  pos 3 0\n  box 1 4\n  solid\n' +
    'entity flag\n  pos 8 1\n  box 1 1\nexpect reach hero flag by 400\nexpect at 90 hero.pos.x > 6\n';
  const opts = { file: root('examples/early.kiln'), maxStates: 20000 };
  const alone = solve(scene, opts), prof = profile();
  assert.ok(alone.states > 20000, `both passes counted: ${alone.states}`);
  assert.deepEqual(await solveThreads(scene, opts, 3, scene, -1, prof), alone);
  assert.equal(prof.again, true);
  assert.equal(prof.fallback, undefined);
});

test('solve threads: a world packed in one thread and unpacked goes on as a copy of it does', async () => {
  const { text, opts } = await options(DODGE);
  const w = parseScene(text, DODGE).world;
  w.pre = opts.mods!.pre; w.post = opts.mods!.post;
  w.pressed = new Set(['left']);
  for (let i = 0; i < 400; i++) step(w);
  const packed = pack(w)!;
  assert.ok(packed, 'dodge is all numbers and text');
  // Through a thread's messages, as the threads pass it.
  const moved = unpack(structuredClone(packed, { transfer: [packed.b] }), w), copy = cloneWorld(w);
  for (const x of [moved, copy]) { x.pressed = new Set(['up']); for (let i = 0; i < 300; i++) step(x); }
  assert.equal(moved.tick, copy.tick);
  assert.equal(serialize(moved, [], []), serialize(copy, [], []));
  assert.deepEqual(moved.events, copy.events);
});

test('solve threads: a script that adds a field to a component keeps the search on one thread, with the same answer', { timeout: 60000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-solvethreads-'));
  try {
    // maze, with a script that marks on the hero's `ctrl` where it has been: a field no component declares.
    const scene = readFileSync(root('examples/maze.kiln'), 'utf8').replace(/^world .*$/m, (l) => `${l}\nuse ./mark.ts`);
    writeFileSync(join(dir, 'maze.kiln'), scene);
    writeFileSync(join(dir, 'mark.ts'), "export default (k) => { k.system((w) => { for (const id of w.query('ctrl', 'pos')) w.get(id, 'ctrl').been = w.get(id, 'pos').x >> 16; }); };\n");
    // Each in a process of its own: a field a script added stays in the component for the rest of the process, and a
    // search after it keys its states by it at once (one before, from the next copy of a world on), so two searches
    // of this scene in one process need not agree, with threads or without.
    const run = (threads: number): unknown => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { readFileSync } from 'node:fs';
      import { loadMods } from ${JSON.stringify(new URL('../src/load.ts', import.meta.url).href)};
      import { solve } from ${JSON.stringify(new URL('../src/solve.ts', import.meta.url).href)};
      import { solveThreads } from ${JSON.stringify(new URL('../src/solvethreads.ts', import.meta.url).href)};
      const file = ${JSON.stringify(join(dir, 'maze.kiln'))}, text = readFileSync(file, 'utf8');
      const opts = { file, mods: await loadMods(text, file), scripts: readFileSync(${JSON.stringify(join(dir, 'mark.ts'))}, 'utf8') };
      const prof = { waitMs: 0, commitMs: 0, busyMs: [], packMs: [], cpuMs: [], idleMs: [], moved: 0, messages: 0 };
      const r = ${threads} > 1 ? await solveThreads(text, opts, ${threads}, text, -1, prof) : solve(text, opts);
      console.log(JSON.stringify({ r, fallback: prof.fallback }));`], { encoding: 'utf8' }));
    const one = run(1) as { r: unknown }, two = run(2) as { r: unknown; fallback?: string };
    assert.deepEqual(two.r, one.r);
    assert.match(two.fallback ?? '', /adds fields/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 2026-12-22: platformer level1 took 21 s with 4 threads and 11 s with one. A node's children come before most that wait
// there, and nodes were given out ahead without end: 8,192 answers piled up unused, then nothing was given ahead at all.
test('solve threads: only nodes near their turn are given out, however the search is ordered', { timeout: 120000 }, async () => {
  const { text, opts } = await options(root('proof/demos/platformer/level1.kiln'), { maxStates: 14000 });
  const prof = profile(), shared = await solveThreads(text, opts, 4, text, -1, prof);
  assert.equal(prof.fallback, undefined);
  assert.ok(prof.taken! > 4000 && prof.sent! < 2 * prof.taken!, `${prof.sent} given out for ${prof.taken} taken`);
  assert.deepEqual(shared, solve(text, opts));
});

test('solve threads: a search that goes deep starts no threads, one that goes wide does', { timeout: 60000 }, async () => {
  const deep = await options(root('examples/bounce.kiln')), wide = await options(DODGE, { stepTicks: 20, maxStates: 3000 });
  for (const [{ text, opts }, started] of [[deep, undefined], [wide, 256]] as const) {
    const prof = profile();
    assert.deepEqual(await solveThreads(text, opts, 4, text, 1, prof), solve(text, opts));
    assert.equal(prof.started, started);
  }
});
