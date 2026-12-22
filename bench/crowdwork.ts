// How much work a tick is, counted instead of timed: V8 counts how often every block of the engine's own
// code runs, and the count over many entities is the same on every machine and every run. It does not say
// how long a tick takes (a block can be cheap or dear, and compiled code is not looked at); it says when a
// change makes a tick do more. tests/crowdwork.test.ts holds the numbers for 100,000 entities.
//   node bench/crowdwork.ts [COUNT]        one JSON line per scene and stretch
import { Session } from 'node:inspector/promises';
import { fileURLToPath } from 'node:url';

export interface Work { kind: string; entities: number; tick: number; perEntity: number; most: string; hash: string }

/** Blocks of src/ run per entity and tick, over the ten ticks after each of `at`. Call once in a process, before src/ is loaded: only code compiled after counting began is counted by block. */
export async function work(count: number, asked: [kind: string, at: number[]][]): Promise<Work[]> {
  const v8 = new Session();
  v8.connect();
  await v8.post('Profiler.enable');
  await v8.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const { crowd } = await import('./crowd.ts');
  const { hash, step } = await import('../src/sim.ts');
  const src = new URL('../src/', import.meta.url).href, out: Work[] = [];
  // Reading the counts sets them back to nothing.
  const taken = async (): Promise<Map<string, number>> => {
    const by = new Map<string, number>();
    for (const f of (await v8.post('Profiler.takePreciseCoverage')).result) {
      if (!f.url.startsWith(src)) continue;
      for (const g of f.functions) for (const r of g.ranges) {
        const name = `${f.url.slice(src.length)} ${g.functionName}`;
        by.set(name, (by.get(name) ?? 0) + r.count);
      }
    }
    return by;
  };
  for (const [kind, at] of asked) {
    const w = crowd(count, kind as Parameters<typeof crowd>[1]);
    let tick = 0;
    for (const from of at) {
      for (; tick < from; tick++) step(w);
      await taken();
      for (let i = 0; i < 10; i++, tick++) step(w);
      const by = [...await taken()].sort((a, b) => b[1] - a[1]);
      out.push({ kind, entities: count, tick: from, perEntity: by.reduce((n, [, c]) => n + c, 0) / count / 10, most: by[0][0], hash: hash(w) });
    }
  }
  v8.disconnect();
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const r of await work(Number(process.argv[2]) || 100_000, [['drift', [30]], ['fall', [30, 120]]])) console.log(JSON.stringify(r));
}
