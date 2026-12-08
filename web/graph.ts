// A frame's passes as a graph (borrow 40, after Frostbite's FrameGraph). Each pass names the
// textures it reads and writes; the plan orders the passes so that each runs after those that
// write what it reads, leaves out a pass nothing kept needs, and gives each transient texture a
// slot, sharing one between textures of the same kind whose uses do not overlap. It is plain
// data, made without a GPU, so that a test can hold it; `web/gpu.ts` makes the slots' textures.

/** What a transient texture is: two textures of the same kind can share a slot. */
export interface Kind { w: number; h: number; format: string; samples: number; layers?: number }
export interface Pass { name: string; reads: string[]; writes: string[] }
export interface Plan {
  /** The passes to run, in order. */
  order: string[];
  /** Transient texture -> slot. Textures not given a kind (imported: the frame's own target) have none. */
  slot: Map<string, number>;
  /** Each slot's kind. */
  slots: Kind[];
}

export const same = (a: Kind, b: Kind): boolean => a.w === b.w && a.h === b.h && a.format === b.format && a.samples === b.samples && (a.layers ?? 1) === (b.layers ?? 1);

/**
 * `keep`: the textures the frame is for. A texture is written by one pass. Passes are run in the
 * order given where nothing forces another, so the same graph always gives the same plan.
 */
export function plan(passes: Pass[], keep: string[], kinds: Map<string, Kind>): Plan {
  const writer = new Map<string, Pass>();
  for (const p of passes) for (const t of p.writes) {
    if (writer.has(t)) throw new Error(`render graph: ${t} is written by ${writer.get(t)!.name} and ${p.name}`);
    writer.set(t, p);
  }
  // What is needed: the writers of what is kept, and of what they read, and so on.
  const needed = new Set<Pass>(), state = new Map<Pass, 1 | 2>(), order: Pass[] = [];
  const visit = (p: Pass): void => {
    if (state.get(p) === 2) return;
    if (state.get(p) === 1) throw new Error(`render graph: a cycle through ${p.name}`);
    state.set(p, 1);
    for (const t of p.reads) { const w = writer.get(t); if (w) visit(w); else if (kinds.has(t)) throw new Error(`render graph: ${p.name} reads ${t}, which nothing writes`); }
    state.set(p, 2);
    needed.add(p);
  };
  for (const t of keep) { const w = writer.get(t); if (!w) throw new Error(`render graph: nothing writes ${t}`); visit(w); }
  // In the order given, each pass once all it reads is written.
  const done = new Set<string>(), left = passes.filter((p) => needed.has(p));
  while (left.length) {
    const i = left.findIndex((p) => p.reads.every((t) => done.has(t) || !writer.has(t)));
    const [p] = left.splice(i, 1);
    order.push(p);
    p.writes.forEach((t) => done.add(t));
  }
  // Each transient texture lives from the pass that writes it to the last that reads it.
  const first = new Map<string, number>(), last = new Map<string, number>();
  order.forEach((p, i) => [...p.writes, ...p.reads].forEach((t) => { if (!first.has(t)) first.set(t, i); last.set(t, i); }));
  for (const t of keep) last.set(t, order.length);
  const slot = new Map<string, number>(), slots: Kind[] = [];
  const ends: [number, number][] = [];
  [...first.keys()].filter((t) => kinds.has(t)).forEach((t) => {
    const k = kinds.get(t)!, at = first.get(t)!;
    // A slot whose last texture's uses ended before this one's begin.
    const s = slots.findIndex((x, i) => same(x, k) && ends.every(([j, end]) => j !== i || end < at));
    const n = s >= 0 ? s : slots.push(k) - 1;
    slot.set(t, n);
    ends.push([n, last.get(t)!]);
  });
  return { order: order.map((p) => p.name), slot, slots };
}
