// Where the CPU of `solve` goes, per state, by stage: the dodge demo by default.
//
//   node bench/solvecost.ts [--max-states N] [--scene FILE] [--step T] [--coarse] [--plain] [--threads K [--after MS] [--lazy some|none|all]]
//
// Runs the same search as `kiln solve FILE --step 20 --max-states N --budget 300` (one way:
// the hold is given; N = 0 is the command's default of 200,000, i.e. the full run) and prints
// its result line in the command's words, then a table of stages: ms, % of the run, µs per
// state, calls.
//
// Nothing in src/ is changed. The timers are put in as the modules load (node:module
// registerHooks rewrites the source text of src/solve.ts, src/sim.ts and src/expect.ts in
// memory, PATCHES below); a patch that no longer finds its line stops the bench, so it fails
// loudly when src/ moves on. The stages of step() come from sim.ts's own `probe.at` (the hook
// `kiln profile` uses), which a built game does not carry.
//   --coarse  only the search's own timers (no probe.at, no timers inside step or evalTick):
//             compare its wall with the full one to see what the timers themselves cost
//   --plain   no timers at all: the wall of the unpatched search, run by this same script
//   --threads K  (with --plain) the search shared out over K threads (src/solvethreads.ts) as `solve --threads K`
//             runs it: this thread alone until they are ready, then with them; --after MS starts them only after
//             that long, as `solve` does without --threads. Prints where the time went: this thread waiting for
//             answers and putting them in order, each thread busy, idle, its CPU (startup included, and apart),
//             its GC pauses, and how many children were kept without their worlds. --lazy none keeps every
//             child's world (as before 2026-12-17), --lazy all none (each new one made again): see `lazy` there.
// GC is from a PerformanceObserver ('gc' entries). It is not a stage of its own: a pause is
// counted in whatever stage was allocating when it came, as well as on its own line.
import { registerHooks } from 'node:module';
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name: string, def?: string): string | undefined => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : def; };
const MAX = Number(arg('--max-states', '15000'));
const SCENE = resolve(ROOT, arg('--scene', 'proof/demos/dodge/play.kiln')!);
const STEP = Number(arg('--step', '20'));
const COARSE = process.argv.includes('--coarse'), PLAIN = process.argv.includes('--plain');
const THREADS = Number(arg('--threads', '0')), AFTER = Number(arg('--after', '0'));
if (THREADS && !PLAIN) throw new Error('bench/solvecost.ts: --threads goes with --plain (the timers are this thread\'s)');

// ---- accumulators the patched source calls (global, so the rewritten modules can reach them) ----
const NAMES: string[] = [];
const id = (name: string): number => { const i = NAMES.indexOf(name); if (i >= 0) return i; NAMES.push(name); return NAMES.length - 1; };
const ms = new Float64Array(64), calls = new Float64Array(64);
const STAGE_IDS = new Map<string, number>();
let last = 0, inStep = false, ticks = 0, keyChars = 0;
const sc = {
  ms, calls,
  /** Time an expression: `__sc.x(ID, performance.now(), expr)` (arguments are read left to right). */
  x<T>(i: number, t0: number, v: T): T { ms[i] += performance.now() - t0; calls[i]++; return v; },
  /** Length of a state key (its bytes, src/solve.ts Seen), summed. */
  kl(n: number): void { keyChars += n; },
  /** End a span begun at t0. */
  add(i: number, t0: number): void { ms[i] += performance.now() - t0; calls[i]++; },
  /** Around a search step() call: the stages probe.at reports count only inside it. */
  s0(): number { inStep = true; return (last = performance.now()); },
  s1(t0: number): void { const t = performance.now(); ms[STEPI] += t - t0; calls[STEPI]++; ticks++; inStep = false; },
};
(globalThis as any).__sc = sc;
const STEPI = id('step');

// Ids used in the patches. Fixed here so the patch text can name them as numbers.
const I = {
  pop: id('heap pop'), push: id('heap push'), options: id('options(n)'), clone: id('cloneWorld'), tables: id('  cloneWorld: tables'),
  exclone: id('expect copy (ex.map)'), advance: id('advance (20 ticks)'), eval: id('evalTick'), gap: id('  evalTick: gap'), note: id('  evalTick: note string'),
  key: id('state key'), has: id('seen.add (look up, keep)'), addk: id('fresh'), count: id('count(ex)'), rank: id('rank (heuristic)'), meet: id('    triggers: meet'), settle: id('    triggers: settle'),
};

type Patch = { file: string; find: string; repl: string; fine?: boolean };
const PATCHES: Patch[] = [
  // ---- src/solve.ts: the search loop ----
  { file: 'src/solve.ts', find: '    const n = pop();', repl: `    const n = __sc.x(${I.pop}, performance.now(), pop());` },
  { file: 'src/solve.ts', find: '    for (const keys of options(n)) {', repl: `    for (const keys of __sc.x(${I.options}, performance.now(), options(n))) {` },
  {
    file: 'src/solve.ts',
    find: '      const c: Node = { w: cloneWorld(n.w), ex: n.ex.map((e) => ({ ...e })), parent: n,',
    repl: `      const c: Node = { w: __sc.x(${I.clone}, performance.now(), cloneWorld(n.w)), ex: __sc.x(${I.exclone}, performance.now(), n.ex.map((e) => ({ ...e }))), parent: n,`,
  },
  { file: 'src/solve.ts', find: '  for (const [name, m] of w.comps) c.comps.set(name, m.clone());', repl: `  { const __t = performance.now(); for (const [name, m] of w.comps) c.comps.set(name, m.clone()); __sc.add(${I.tables}, __t); }` },
  { file: 'src/solve.ts', find: '      const alive = advance(c.w, c.ex, keys);', repl: `      const alive = __sc.x(${I.advance}, performance.now(), advance(c.w, c.ex, keys));` },
  {
    file: 'src/solve.ts',
    find: '      if (!i && down.length) step(w, new Map([[w.tick, down.map((k): [string, boolean] => [k, true])]]));\n      else step(w);\n      evalTick(w, ex);\n',
    repl: `      { const __t = __sc.s0(); if (!i && down.length) step(w, new Map([[w.tick, down.map((k): [string, boolean] => [k, true])]]));\n      else step(w); __sc.s1(__t); }\n      __sc.x(${I.eval}, performance.now(), evalTick(w, ex));\n`,
  },
  { file: 'src/solve.ts', find: '      if (alive) key(c);\n', repl: `      if (alive) { __sc.x(${I.key}, performance.now(), key(c)); __sc.kl(seen.n); }\n` },
  { file: 'src/solve.ts', find: '      const fresh = alive && seen.add();', repl: `      const fresh = alive && __sc.x(${I.has}, performance.now(), seen.add());\n      if (fresh) __sc.calls[${I.addk}]++;` },
  { file: 'src/solve.ts', find: '      c.done = count(c.ex);', repl: `      c.done = __sc.x(${I.count}, performance.now(), count(c.ex));` },
  { file: 'src/solve.ts', find: '      c.f = rank(c);', repl: `      c.f = __sc.x(${I.rank}, performance.now(), rank(c));` },
  { file: 'src/solve.ts', find: '      push(c);\n    }\n  }\n', repl: `      __sc.x(${I.push}, performance.now(), push(c));\n    }\n  }\n` },
  // ---- src/expect.ts: inside evalTick (fine) ----
  { file: 'src/expect.ts', fine: true, find: '        const g = a === b ? null : gap(w, a, b);', repl: `        const g = a === b ? null : __sc.x(${I.gap}, performance.now(), gap(w, a, b));` },
  {
    file: 'src/expect.ts', fine: true,
    find: '        else if (g < e.best) { e.best = g; e.note = `closest gap ${fmtFx(g)} at tick ${w.tick}, ${where(w, e.a)}`; }',
    repl: '        else if (g < e.best) { const __t = performance.now(); e.best = g; e.note = `closest gap ${fmtFx(g)} at tick ${w.tick}, ${where(w, e.a)}`; __sc.add(' + I.note + ', __t); }',
  },
  // ---- src/sim.ts: inside the `triggers` stage of step (fine) ----
  { file: 'src/sim.ts', fine: true, find: '  if (find(w, TRIGGER).length) meet(w);\n  settle(w);\n', repl: `  if (find(w, TRIGGER).length) { const __t = performance.now(); meet(w); __sc.add(${I.meet}, __t); }\n  { const __t = performance.now(); settle(w); __sc.add(${I.settle}, __t); }\n` },
];

if (!PLAIN) {
  const used = new Set<Patch>();
  registerHooks({
    load(url, context, next) {
      const r = next(url, context);
      for (const f of ['src/solve.ts', 'src/sim.ts', 'src/expect.ts']) {
        if (!url.endsWith('/' + f)) continue;
        let src = String(r.source);
        for (const p of PATCHES) {
          if (p.file !== f || (COARSE && p.fine)) continue;
          const n = src.split(p.find).length - 1;
          if (n !== 1) throw new Error(`bench/solvecost.ts: patch for ${f} found ${n} times (expected once): ${p.find.slice(0, 80)}`);
          src = src.replace(p.find, () => p.repl);
          used.add(p);
        }
        return { ...r, source: src };
      }
      return r;
    },
  });
  process.on('exit', () => { const missed = PATCHES.filter((p) => !used.has(p) && !(COARSE && p.fine)); if (missed.length) console.error(`unused patches: ${missed.length}`); });
}

const { solve } = await import('../src/solve.ts');
const { loadMods } = await import('../src/load.ts');
const { parseScene } = await import('../src/scene.ts');
const { probe, STAGES } = await import('../src/sim.ts');

if (!PLAIN && !COARSE) {
  for (const s of STAGES) STAGE_IDS.set(s, id('  step: ' + s));
  probe.at = (stage: string): void => {
    if (!inStep) return;
    const t = performance.now();
    const i = STAGE_IDS.get(stage)!;
    ms[i] += t - last; calls[i]++;
    last = t;
  };
}

// As the command builds them (src/commands.ts `cmd === 'solve'`).
const text = readFileSync(SCENE, 'utf8');
const mods = await loadMods(text, SCENE);
const scene = parseScene(text, SCENE);
const scripts = scene.uses.map((u: string) => readFileSync(join(dirname(SCENE), u), 'utf8')).join('\n');
const so = { file: SCENE, mods, stepTicks: STEP, maxStates: MAX > 0 ? MAX : undefined, scripts, budgetMs: 300 * 1000, rounds: 2000 };

// GC pauses, by kind.
const gc = { ms: 0, n: 0, byKind: new Map<number, { ms: number; n: number }>() };
const obs = new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    gc.ms += e.duration; gc.n++;
    const k = (e as any).detail?.kind ?? -1, b = gc.byKind.get(k) ?? { ms: 0, n: 0 };
    b.ms += e.duration; b.n++; gc.byKind.set(k, b);
  }
});
obs.observe({ entryTypes: ['gc'] });

const { solveThreads, handTest } = await import('../src/solvethreads.ts');
if (arg('--lazy')) handTest.lazy = arg('--lazy') as typeof handTest.lazy;
const prof = { waitMs: 0, commitMs: 0, busyMs: [] as number[], packMs: [] as number[], cpuMs: [] as number[], idleMs: [] as number[], moved: 0, messages: 0 } as import('../src/solvethreads.ts').ThreadProfile;
const cpu0 = process.cpuUsage(), t0 = performance.now();
const s = THREADS ? await solveThreads(text, so, THREADS, text, AFTER, prof) : solve(text, so);
const wall = performance.now() - t0, cpu = process.cpuUsage(cpu0);
await new Promise((r) => setTimeout(r, 50));
obs.disconnect();

const line = s.ok ? `ok solved tick=${s.tick} states=${s.states}` : `fail tick=${s.tick} states=${s.states}`;
const mem = process.memoryUsage();
console.log(line);
console.log(`mode=${PLAIN ? 'plain' : COARSE ? 'coarse' : 'full'} scene=${SCENE.slice(ROOT.length + 1)} step=${STEP} max-states=${MAX || 'default'}${THREADS ? ` threads=${THREADS}` : ''}`);
console.log(`wall=${wall.toFixed(0)} ms  user=${(cpu.user / 1000).toFixed(0)} ms  sys=${(cpu.system / 1000).toFixed(0)} ms  states=${s.states}  heapUsed=${(mem.heapUsed / 1048576).toFixed(0)} MB rss=${(mem.rss / 1048576).toFixed(0)} MB`);
const KIND: Record<number, string> = { 1: 'minor', 2: 'major', 4: 'incremental', 8: 'weakcb', 16: 'major' };
console.log(`gc=${gc.ms.toFixed(0)} ms in ${gc.n} pauses (${(100 * gc.ms / wall).toFixed(1)}% of wall; ${[...gc.byKind].map(([k, b]) => `${KIND[k] ?? k} ${b.ms.toFixed(0)} ms/${b.n}`).join(', ')})`);
if (THREADS) {
  const ms = (a: number[]): string => a.map((v) => v.toFixed(0)).join('/');
  const h = prof.handedAt;
  console.log(prof.fallback ? `one thread: ${prof.fallback}` : h ? `alone to ${h.ms.toFixed(0)} ms (${h.states} states), then ${THREADS} threads: this thread waited ${prof.waitMs.toFixed(0)} ms, put answers in order ${prof.commitMs.toFixed(0)} ms; threads busy ${ms(prof.busyMs)} ms, idle ${ms(prof.idleMs)} ms, CPU ${ms(prof.cpuMs)} ms (of which start ${ms(prof.readyCpuMs ?? [])}), GC ${ms(prof.gcMs ?? [])} ms; ${prof.lazy ?? 0} children not kept, ${prof.redone ?? 0} of them made again; ${prof.moved} worlds moved, ${prof.messages} messages` : `one thread all along: over before the threads were ready, or deep (${(100 * (prof.deep ?? 0)).toFixed(0)}% of its nodes made by the one before)`);
}
if (PLAIN) process.exit(0);

const per = (v: number): string => ((v * 1000) / s.states).toFixed(1);
const row = (name: string, v: number, n: number | string): string => `${name.padEnd(30)} ${v.toFixed(0).padStart(7)} ${((100 * v) / wall).toFixed(1).padStart(6)} ${per(v).padStart(8)} ${String(n).padStart(10)}`;
console.log(`ticks stepped by the search=${ticks}  expanded(pop)=${calls[I.pop]}  children=${calls[I.clone]}  alive=${calls[I.key]}  fresh=${calls[I.addk]}  mean key length=${(keyChars / calls[I.key]).toFixed(0)} bytes`);
console.log(`${'stage'.padEnd(30)} ${'ms'.padStart(7)} ${'%'.padStart(6)} ${'µs/state'.padStart(8)} ${'calls'.padStart(10)}`);
const top = ['heap pop', 'options(n)', 'cloneWorld', 'expect copy (ex.map)', 'advance (20 ticks)', 'state key', 'seen.add (look up, keep)', 'count(ex)', 'rank (heuristic)', 'heap push'];
let measured = 0;
for (const name of top) {
  const i = NAMES.indexOf(name);
  console.log(row(name, ms[i], calls[i]));
  measured += ms[i];
  if (name === 'cloneWorld') console.log(row('  cloneWorld: tables', ms[I.tables], calls[I.tables]));
  if (name === 'advance (20 ticks)') {
    console.log(row('  step', ms[STEPI], calls[STEPI]));
    if (!COARSE) {
      let stg = 0;
      for (const st of STAGES) {
        const j = STAGE_IDS.get(st)!;
        stg += ms[j];
        if (ms[j] >= 0.0005 * wall) console.log(row(NAMES[j], ms[j], calls[j]));
        if (st === 'triggers') { console.log(row(NAMES[I.meet], ms[I.meet], calls[I.meet])); console.log(row(NAMES[I.settle], ms[I.settle], calls[I.settle])); }
      }
      console.log(row('    step: stages < 0.05% / unmarked', ms[STEPI] - stg, ''));
    }
    console.log(row('  evalTick', ms[I.eval], calls[I.eval]));
    if (!COARSE) { console.log(row(NAMES[I.gap], ms[I.gap], calls[I.gap])); console.log(row(NAMES[I.note], ms[I.note], calls[I.note])); console.log(row('    evalTick: rest (match, met, loop)', ms[I.eval] - ms[I.gap] - ms[I.note], '')); }
    console.log(row('  advance: rest (broke/events/pressed)', ms[I.advance] - ms[STEPI] - ms[I.eval], ''));
  }
}
console.log(row('remainder (setup, node objects, timers)', wall - measured, ''));
console.log(row('total', wall, ''));
console.log(row('gc (inside the stages above)', gc.ms, gc.n));
