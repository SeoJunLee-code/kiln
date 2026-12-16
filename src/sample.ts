// What `profile` says of a game's own functions: where its scripts spend time and where the bytes
// they and the engine allocate are made. V8's sampling profilers (the ones Chrome DevTools uses)
// watch one more run of the scene; they read the stack now and then and never touch the world, so
// the run ends as the others do. Only `profile` uses this: a built game carries none of it.
import { Session } from 'node:inspector/promises';

/** One function: where it is, and what was measured of it. */
export interface Fn { name: string; at: string; self: number; total: number }

interface Frame { functionName: string; url: string; lineNumber: number }
interface CpuNode { id: number; callFrame: Frame; children?: number[] }
interface HeapNode { callFrame: Frame; selfSize: number; children: HeapNode[] }

/** Microseconds between two samples of the stack. */
const EVERY_US = 50;
/** Bytes between two samples of the heap, on average. */
const EVERY_BYTES = 1024;

/**
 * Run `go` under the CPU and heap sampling profilers. `mine(url)` says whether a function is
 * the game's, `ours(url)` whether it is the game's or the engine's (not Node's or the profiler's); `where(url, line)` names it for a person. `cpu`: the game's functions by
 * milliseconds, `self` in the function's own lines and `total` with all it called (engine
 * included); `heap`: every function (engine and game) by the bytes allocated in its own lines,
 * those the collector took back meanwhile included. `share`: the part of the run's samples that
 * were in a game function or below one.
 */
export async function sampled(go: () => void, mine: (url: string) => boolean, ours: (url: string) => boolean, where: (url: string, line: number) => string): Promise<{ cpu: Fn[]; heap: Fn[]; ms: number; share: number }> {
  const s = new Session();
  s.connect();
  try {
    await s.post('Profiler.enable');
    await s.post('Profiler.setSamplingInterval', { interval: EVERY_US });
    await s.post('HeapProfiler.enable');
    await s.post('HeapProfiler.startSampling', { samplingInterval: EVERY_BYTES, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await s.post('Profiler.start');
    go();
    const { profile } = await s.post('Profiler.stop') as { profile: { nodes: CpuNode[]; samples: number[]; timeDeltas: number[]; startTime: number; endTime: number } };
    const { profile: heap } = await s.post('HeapProfiler.stopSampling') as { profile: { head: HeapNode } };
    const key = (f: Frame): string => `${f.functionName || '(anonymous)'}\n${where(f.url, f.lineNumber + 1)}`;
    const fn = (m: Map<string, Fn>, f: Frame): Fn => {
      const k = key(f);
      let x = m.get(k);
      if (!x) m.set(k, x = { name: f.functionName || '(anonymous)', at: where(f.url, f.lineNumber + 1), self: 0, total: 0 });
      return x;
    };

    // CPU: each sample's time goes to its own function (self) and once to each game function on its stack (total).
    const byId = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map<number, number>();
    for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id);
    const cpu = new Map<string, Fn>();
    let inGame = 0, all = 0;
    for (let i = 0; i < profile.samples.length; i++) {
      // A sample stands for the time until the next one.
      const ms = ((i + 1 < profile.timeDeltas.length ? profile.timeDeltas[i + 1] : EVERY_US)) / 1000;
      all += ms;
      const seen = new Set<string>();
      for (let id: number | undefined = profile.samples[i]; id !== undefined; id = up.get(id)) {
        const f = byId.get(id)!.callFrame;
        if (!mine(f.url)) continue;
        const x = fn(cpu, f);
        if (id === profile.samples[i]) x.self += ms;
        if (!seen.has(key(f))) { seen.add(key(f)); x.total += ms; }
      }
      if (seen.size) inGame += ms;
    }

    // Heap: the bytes each function's own lines allocated, game or engine.
    const bytes = new Map<string, Fn>();
    const walk = (n: HeapNode): void => {
      if (n.selfSize && ours(n.callFrame.url)) fn(bytes, n.callFrame).self += n.selfSize;
      for (const c of n.children) walk(c);
    };
    walk(heap.head);
    const order = (m: Map<string, Fn>, by: 'self' | 'total'): Fn[] => [...m.values()].sort((a, b) => b[by] - a[by] || a.at.localeCompare(b.at));
    return { cpu: order(cpu, 'total'), heap: order(bytes, 'self'), ms: all, share: all ? inGame / all : 0 };
  } finally {
    await s.post('Profiler.disable').catch(() => {});
    await s.post('HeapProfiler.disable').catch(() => {});
    s.disconnect();
  }
}
