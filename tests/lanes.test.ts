// Parallel simulation reaches the serial hash (docs/PARITY.md): the kernel's plain runs split over K threads
// (src/lanes.ts, `run --threads K`) give the hash of one thread, at every tick looked at. Every run is split here
// (`least` 1), so the shares are short and uneven; the counts sit on both sides of 2,048 (the fewest movers the
// kernel takes, src/sim.ts) and do not divide by K.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { crowd } from '../bench/crowd.ts';
import type { Kind } from '../bench/crowd.ts';
import { MAKE } from '../bench/workloads.ts';
import { command } from '../src/commands.ts';
import { lanes } from '../src/kernel.ts';
import { stopThreads, tally, useThreads } from '../src/lanes.ts';
import { hash, step } from '../src/sim.ts';
import { mem } from '../src/store.ts';
import type { World } from '../src/world.ts';

after(() => stopThreads());

/** The hash every `every` ticks of a world made by `make`, and how many places went over threads. */
function play(make: () => World, ticks: number, every = 30): { hashes: string[]; split: number } {
  const w = make(), hashes: string[] = [];
  let split = 0;
  const run = lanes.run;
  const count: typeof run = run && ((job, n0, ...rest) => { const m = run(job, n0, ...rest); if (m > n0) split += m - n0; return m; });
  lanes.run = count;
  try {
    for (let t = 1; t <= ticks; t++) { step(w); if (t % every === 0) hashes.push(hash(w)); }
  } finally { if (lanes.run === count) lanes.run = run; } // a thread that failed has taken the hook off
  return { hashes, split };
}

const KINDS: Kind[] = ['drift', 'fall'];
// 2,047 movers: the general way (no kernel); 2,048 and 2,049: the kernel, every run split; 5,003: the memo of shares on too.
const COUNTS = [2047, 2048, 2049, 5003];
const TICKS = 150;

test('lanes: drift and fall over 1, 2 and 4 threads reach the serial hash, by 2,048 and at counts K does not divide', async () => {
  await stopThreads();
  const serial = new Map<string, string[]>();
  for (const kind of KINDS) for (const n of COUNTS) serial.set(`${kind} ${n}`, play(() => crowd(n, kind), TICKS).hashes);
  for (const k of [1, 2, 4]) {
    await useThreads(k, 1);
    assert.equal(!!lanes.run, k > 1, `threads ${k}: the hook is set only for more than one`);
    assert.equal(mem.shared, k > 1);
    for (const kind of KINDS) for (const n of COUNTS) {
      const r = play(() => crowd(n, kind), TICKS);
      assert.deepEqual(r.hashes, serial.get(`${kind} ${n}`), `${kind} ${n} over ${k} threads`);
      // The threads did move them (not the one-thread loop): every tick from 2,048 movers on, none under.
      if (k > 1) assert.ok(n < 2048 ? r.split === 0 : r.split >= n * (TICKS / 2), `${kind} ${n} over ${k} threads: ${r.split} places split`);
    }
  }
  await stopThreads();
});

test('lanes: two worlds stepped in turn (columns posted again each time) and the W1 scenes, 3 threads', async () => {
  await stopThreads();
  const scenes = ['floor3d', 'round', 'agents', 'mixed', 'sparse'] as const;
  const serial = scenes.map((s) => play(() => MAKE[s](3001), 120).hashes);
  const make = () => [crowd(4099, 'drift'), crowd(3001, 'fall')];
  const one = make(), seen: string[] = [];
  for (let t = 1; t <= 120; t++) { for (const w of one) step(w); if (t % 20 === 0) seen.push(...one.map(hash)); }
  await useThreads(3, 1);
  for (const [i, s] of scenes.entries()) {
    const r = play(() => MAKE[s](3001), 120);
    assert.deepEqual(r.hashes, serial[i], s);
    // The scenes with runs of plain movers did go over the threads (agents and sparse have none of 2,048 here).
    if (s !== 'agents' && s !== 'sparse') assert.ok(r.split > 0, `${s}: ${r.split} places split`);
  }
  const two = make(), got: string[] = [];
  let split = 0;
  const run = lanes.run!;
  lanes.run = (job, n0, ...rest) => { const m = run(job, n0, ...rest); if (m > n0) split += m - n0; return m; };
  try {
    for (let t = 1; t <= 120; t++) { for (const w of two) step(w); if (t % 20 === 0) got.push(...two.map(hash)); }
  } finally { lanes.run = run; }
  assert.deepEqual(got, seen);
  assert.ok(split > 4099 * 100, `${split} places split`);
  await stopThreads();
});

test('lanes: run --threads K prints the hash of one thread, and leaves one thread after', async () => {
  await stopThreads();
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  let seed = 7;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  const lines = ['world hz=60 gravity=0,30', 'entity floor\n  pos 0 60\n  box 300 2\n  solid'];
  for (let i = 0; i < 2301; i++) lines.push(`entity m${i}\n  pos ${rnd(299)}.${rnd(9)} ${rnd(55)}\n  box 0.8 0.8\n  vel ${rnd(9) - 4} 0\n  body`);
  const file = join(mkdtempSync(join(tmpdir(), 'kiln-lanes-')), 'fall.kiln');
  writeFileSync(file, lines.join('\n') + '\n');
  writeFileSync(file.replace(/kiln$/, 'input'), '');
  for (const cmd of ['run', 'test']) {
    const one = await command(cmd, { file, ticks: 150 });
    for (const threads of [1, 2, 4]) {
      const before = tally.places;
      const r = await command(cmd, { file, ticks: 150, threads });
      assert.equal(r.text, one.text, `${cmd} --threads ${threads}`);
      assert.equal(r.code, one.code);
      // The threads did move them (runs of falling and sliding bodies from 2,048 on).
      if (threads > 1) assert.ok(tally.places - before > 0, `${cmd} --threads ${threads}: ${tally.places - before} places split`);
      assert.equal(lanes.run, undefined);
      assert.equal(mem.shared, false);
    }
    if (cmd === 'run') assert.match(one.text, /hash=/);
  }
  // Not a number of threads: an error, and nothing run (2^32 - 1 was cut to -1 by |0 and gave another hash).
  for (const threads of [4294967295, 0, -2, 2.5, NaN, 257, 1e10]) {
    const r = await command('run', { file, ticks: 150, threads });
    assert.equal(r.code, 2, `--threads ${threads}`);
    assert.match(r.text, /^E K002 threads must be a whole number from 1 to 256/, `--threads ${threads}`);
    assert.equal(lanes.run, undefined);
  }
  await assert.rejects(useThreads(4294967295), RangeError);
});

test('lanes: a thread that fails ends the tick with an error, not a wait for ever, and leaves one thread', async () => {
  await stopThreads();
  const serial = play(() => crowd(3001, 'drift'), 60).hashes;
  // A share that throws (FAIL), a thread that ends without a word (the wait gives up), one that fails at start.
  for (const fault of [{ how: 'throw', job: 5 }, { how: 'exit', job: 5 }, { how: 'start' }] as const) {
    const t0 = Date.now();
    const started = useThreads(3, 1, { patience: 300, fault });
    if (fault.how === 'start') await assert.rejects(started, /at start/);
    else {
      await started;
      assert.ok(lanes.run);
      assert.throws(() => play(() => crowd(3001, 'drift'), 60), fault.how === 'throw' ? /thread 1 failed/ : /no thread finished its share in 300 ms/);
    }
    assert.ok(Date.now() - t0 < 10000, `${fault.how}: ${Date.now() - t0} ms`);
    assert.equal(lanes.run, undefined, fault.how);
    assert.equal(mem.shared, false, fault.how);
    await stopThreads();
    // One thread after it, and threads again after that.
    assert.deepEqual(play(() => crowd(3001, 'drift'), 60).hashes, serial, fault.how);
    await useThreads(2, 1);
    assert.deepEqual(play(() => crowd(3001, 'drift'), 60).hashes, serial, `${fault.how}: threads again`);
    await stopThreads();
  }
});
