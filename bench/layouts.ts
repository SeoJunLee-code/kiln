// Architecture alternatives under the same conditions (docs/AMBITION-2026-12-08.ko.md, A). Not
// the engine: one small fixed-point kernel written four ways, so that only the way entities are
// stored and the solids are looked up differs. Every layout must end on the same hash, or the
// comparison is void. The kernel, per tick, in id order, Q16.16 integers only:
//   drift   (half the entities)   pos += vel
//   agent   (three tenths)        pos += vel on its axis; past either end of its beat: turn and clamp
//   body    (one fifth)           vel.y += gravity; move x (bounce off the world's sides), then y:
//                                 the highest static peg or the floor it overlaps stops it on top
//   pegs    (one per 50 entities) static boxes in a grid of 4-unit cells
// Layouts:
//   object   Map per component of objects keyed by id, the way src/world.ts keeps them; Map grid
//   soa      one Int32Array per field over all entities, a list of ids per kind; Map grid
//   soa-csr  as soa, the grid a flat array of cells (start offsets + items), no Map
//   chunks   archetypes (drift, agent, body), each in chunks of 16,384 with Int32Array columns; flat grid
// What it measures: ms per tick (median of 30 chunks of ticks, one process per layout and size),
// heap and array bytes per entity, and the hash. What it does not: anything else in Kiln's tick
// (triggers, rules, scripts, events, the cache of answers). Results say which storage and index
// shapes are worth trying in the engine, not what the engine would gain.
//   node --expose-gc bench/layouts.ts [--sizes 100000,1000000] [--only soa,chunks] [--ticks 120]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ONE = 65536, G = 546, CELL = 2; // gravity 30 units/s² at 60 Hz in Q16.16; cells of 4 units (shift 2 + 16)
const SHIFT = 16 + CELL;

export interface Scene { n: number; width: number; kind: Uint8Array; x: Int32Array; y: Int32Array; vx: Int32Array; vy: Int32Array; lo: Int32Array; hi: Int32Array; pegs: Int32Array; floor: number }

/** The same entities for every layout, from one seed. */
export function scene(n: number): Scene {
  let seed = 99;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const width = Math.ceil(Math.sqrt(n) * 4), kind = new Uint8Array(n), x = new Int32Array(n), y = new Int32Array(n);
  const vx = new Int32Array(n), vy = new Int32Array(n), lo = new Int32Array(n), hi = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rnd(10), k = r < 5 ? 0 : r < 8 ? 1 : 2;
    kind[i] = k;
    x[i] = rnd(width - 12) * ONE + rnd(ONE);
    y[i] = rnd(width - 12) * ONE + rnd(ONE);
    if (k === 0) { vx[i] = rnd(2 * ONE / 30) - ONE / 30; vy[i] = rnd(2 * ONE / 30) - ONE / 30; }
    if (k === 1) { vx[i] = (1 + rnd(3)) * ONE / 60; lo[i] = x[i]; hi[i] = x[i] + (4 + rnd(8)) * ONE; }
    if (k === 2) vx[i] = rnd(2 * ONE / 20) - ONE / 20;
  }
  const np = Math.max(1, Math.floor(n / 50)), pegs = new Int32Array(np * 2);
  for (let p = 0; p < np; p++) { pegs[2 * p] = rnd(width - 2) * ONE; pegs[2 * p + 1] = (4 + rnd(width - 8)) * ONE; }
  return { n, width, kind, x, y, vx, vy, lo, hi, pegs, floor: width * ONE };
}

export const BW = ONE / 2, PW = ONE; // body and peg sizes (square)

/** FNV-1a over x, y, vx, vy of every entity in id order. */
export function fnv(get: (i: number, out: Int32Array) => void, n: number): string {
  let h = 0x811c9dc5;
  const v = new Int32Array(4);
  for (let i = 0; i < n; i++) {
    get(i, v);
    for (let k = 0; k < 4; k++) { h ^= v[k]; h = Math.imul(h, 16777619); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---- Grids of the static pegs ----

export interface Grid { near(x: number, y: number, out: number[]): number; any?(x0: number, y0: number, x1: number, y1: number, pegs: Int32Array): boolean }

const key = (cx: number, cy: number): number => cx * 1048576 + cy;

function mapGrid(pegs: Int32Array): Grid {
  const cells = new Map<number, number[]>();
  for (let p = 0; p < pegs.length / 2; p++) {
    const x0 = pegs[2 * p] >> SHIFT, x1 = (pegs[2 * p] + PW - 1) >> SHIFT, y0 = pegs[2 * p + 1] >> SHIFT, y1 = (pegs[2 * p + 1] + PW - 1) >> SHIFT;
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      let l = cells.get(key(cx, cy));
      if (!l) cells.set(key(cx, cy), (l = []));
      l.push(p);
    }
  }
  return {
    near(x, y, out) {
      let n = 0;
      for (let cx = x >> SHIFT; cx <= (x + BW - 1) >> SHIFT; cx++) for (let cy = y >> SHIFT; cy <= (y + BW - 1) >> SHIFT; cy++) {
        const l = cells.get(key(cx, cy));
        if (l) for (let i = 0; i < l.length; i++) out[n++] = l[i];
      }
      return n;
    },
  };
}

export function csrGrid(pegs: Int32Array, width: number): Grid {
  const cw = (width >> CELL) + 2, count = new Int32Array(cw * cw + 1);
  const each = (p: number, f: (c: number) => void): void => {
    const x0 = pegs[2 * p] >> SHIFT, x1 = (pegs[2 * p] + PW - 1) >> SHIFT, y0 = pegs[2 * p + 1] >> SHIFT, y1 = (pegs[2 * p + 1] + PW - 1) >> SHIFT;
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) if (cx >= 0 && cy >= 0 && cx < cw && cy < cw) f(cx * cw + cy);
  };
  const np = pegs.length / 2;
  for (let p = 0; p < np; p++) each(p, (c) => count[c + 1]++);
  for (let c = 0; c < cw * cw; c++) count[c + 1] += count[c];
  const fill = count.slice(), items = new Int32Array(count[cw * cw]);
  for (let p = 0; p < np; p++) each(p, (c) => { items[fill[c]++] = p; });
  return {
    near(x, y, out) {
      let n = 0;
      for (let cx = Math.max(0, x >> SHIFT); cx <= Math.min(cw - 1, (x + BW - 1) >> SHIFT); cx++) for (let cy = Math.max(0, y >> SHIFT); cy <= Math.min(cw - 1, (y + BW - 1) >> SHIFT); cy++) {
        const c = cx * cw + cy;
        for (let i = count[c]; i < count[c + 1]; i++) out[n++] = items[i];
      }
      return n;
    },
    // Whether any peg overlaps the region x0..x1, y0..y1 (bench/simlod.ts: can a fall of many ticks meet one?).
    any(x0, y0, x1, y1, pegs) {
      for (let cx = Math.max(0, x0 >> SHIFT); cx <= Math.min(cw - 1, (x1 - 1) >> SHIFT); cx++) for (let cy = Math.max(0, y0 >> SHIFT); cy <= Math.min(cw - 1, (y1 - 1) >> SHIFT); cy++) {
        const c = cx * cw + cy;
        for (let i = count[c]; i < count[c + 1]; i++) {
          const p = items[i], px = pegs[2 * p], py = pegs[2 * p + 1];
          if (x0 < px + PW && x1 > px && y0 < py + PW && y1 > py) return true;
        }
      }
      return false;
    },
  };
}

const NEAR: number[] = [];

/** Where a body at x, falling to y, comes to rest this tick (or y if nothing stops it); vy is zeroed by the caller when it changed. */
export function land(g: Grid, pegs: Int32Array, floor: number, x: number, y: number): number {
  let top = floor - BW;
  const n = g.near(x, y, NEAR);
  for (let i = 0; i < n; i++) {
    const p = NEAR[i], px = pegs[2 * p], py = pegs[2 * p + 1];
    if (x < px + PW && x + BW > px && y < py + PW && y + BW > py && py - BW < top) top = py - BW;
  }
  return y > top ? top : y;
}

/** The shared body step on plain numbers: returns [x, y, vx, vy]. */
export function bodyStep(g: Grid, s: Scene, x: number, y: number, vx: number, vy: number, out: Int32Array): void {
  vy += G;
  x += vx;
  if (x < 0 || x > s.floor - BW) { vx = -vx; x = x < 0 ? 0 : s.floor - BW; }
  const ny = y + vy, at = land(g, s.pegs, s.floor, x, ny);
  if (at !== ny) vy = 0;
  out[0] = x; out[1] = at; out[2] = vx; out[3] = vy;
}

export function agentStep(x: number, vx: number, lo: number, hi: number, out: Int32Array): void {
  x += vx;
  if (x < lo) { x = lo; vx = -vx; } else if (x > hi) { x = hi; vx = -vx; }
  out[0] = x; out[1] = vx;
}

// ---- Layouts ----

interface Layout { tick(): void; hash(): string }
const T = new Int32Array(4);

function objectLayout(s: Scene): Layout {
  type V = { x: number; y: number };
  const comps = new Map<string, Map<number, any>>([['pos', new Map()], ['vel', new Map()], ['pace', new Map()], ['body', new Map()]]);
  for (let i = 0; i < s.n; i++) {
    comps.get('pos')!.set(i, { x: s.x[i], y: s.y[i] });
    comps.get('vel')!.set(i, { x: s.vx[i], y: s.vy[i] });
    if (s.kind[i] === 1) comps.get('pace')!.set(i, { lo: s.lo[i], hi: s.hi[i] });
    if (s.kind[i] === 2) comps.get('body')!.set(i, {});
  }
  const g = mapGrid(s.pegs), pos = comps.get('pos')!, vel = comps.get('vel')!, pace = comps.get('pace')!, body = comps.get('body')!;
  return {
    tick() {
      for (const id of pos.keys()) {
        if (pace.has(id) || body.has(id)) continue;
        const p: V = pos.get(id), v: V = vel.get(id);
        p.x += v.x; p.y += v.y;
      }
      for (const [id, c] of pace) {
        const p: V = pos.get(id), v: V = vel.get(id);
        agentStep(p.x, v.x, c.lo, c.hi, T); p.x = T[0]; v.x = T[1];
      }
      for (const id of body.keys()) {
        const p: V = pos.get(id), v: V = vel.get(id);
        bodyStep(g, s, p.x, p.y, v.x, v.y, T); p.x = T[0]; p.y = T[1]; v.x = T[2]; v.y = T[3];
      }
    },
    hash: () => fnv((i, o) => { const p = pos.get(i), v = vel.get(i); o[0] = p.x; o[1] = p.y; o[2] = v.x; o[3] = v.y; }, s.n),
  };
}

function soaLayout(s: Scene, csr: boolean): Layout {
  const x = s.x.slice(), y = s.y.slice(), vx = s.vx.slice(), vy = s.vy.slice(), lo = s.lo.slice(), hi = s.hi.slice();
  const of = (k: number): Int32Array => Int32Array.from([...s.kind.keys()].filter((i) => s.kind[i] === k));
  const drift = of(0), agent = of(1), body = of(2), g = csr ? csrGrid(s.pegs, s.width) : mapGrid(s.pegs);
  return {
    tick() {
      for (let j = 0; j < drift.length; j++) { const i = drift[j]; x[i] += vx[i]; y[i] += vy[i]; }
      for (let j = 0; j < agent.length; j++) { const i = agent[j]; agentStep(x[i], vx[i], lo[i], hi[i], T); x[i] = T[0]; vx[i] = T[1]; }
      for (let j = 0; j < body.length; j++) { const i = body[j]; bodyStep(g, s, x[i], y[i], vx[i], vy[i], T); x[i] = T[0]; y[i] = T[1]; vx[i] = T[2]; vy[i] = T[3]; }
    },
    hash: () => fnv((i, o) => { o[0] = x[i]; o[1] = y[i]; o[2] = vx[i]; o[3] = vy[i]; }, s.n),
  };
}

function chunkLayout(s: Scene): Layout {
  const SIZE = 16384;
  interface Chunk { n: number; id: Int32Array; x: Int32Array; y: Int32Array; vx: Int32Array; vy: Int32Array; lo?: Int32Array; hi?: Int32Array }
  const arch: Chunk[][] = [[], [], []], where = new Int32Array(s.n * 3); // archetype, chunk, row of each id
  for (let i = 0; i < s.n; i++) {
    const k = s.kind[i], list = arch[k];
    let c = list[list.length - 1];
    if (!c || c.n === SIZE) {
      c = { n: 0, id: new Int32Array(SIZE), x: new Int32Array(SIZE), y: new Int32Array(SIZE), vx: new Int32Array(SIZE), vy: new Int32Array(SIZE) };
      if (k === 1) { c.lo = new Int32Array(SIZE); c.hi = new Int32Array(SIZE); }
      list.push(c);
    }
    const r = c.n++;
    c.id[r] = i; c.x[r] = s.x[i]; c.y[r] = s.y[i]; c.vx[r] = s.vx[i]; c.vy[r] = s.vy[i];
    if (c.lo) { c.lo[r] = s.lo[i]; c.hi![r] = s.hi[i]; }
    where[3 * i] = k; where[3 * i + 1] = list.length - 1; where[3 * i + 2] = r;
  }
  const g = csrGrid(s.pegs, s.width);
  return {
    tick() {
      for (const c of arch[0]) { const { x, y, vx, vy } = c; for (let r = 0; r < c.n; r++) { x[r] += vx[r]; y[r] += vy[r]; } }
      for (const c of arch[1]) { const { x, vx, lo, hi } = c; for (let r = 0; r < c.n; r++) { agentStep(x[r], vx[r], lo![r], hi![r], T); x[r] = T[0]; vx[r] = T[1]; } }
      for (const c of arch[2]) { const { x, y, vx, vy } = c; for (let r = 0; r < c.n; r++) { bodyStep(g, s, x[r], y[r], vx[r], vy[r], T); x[r] = T[0]; y[r] = T[1]; vx[r] = T[2]; vy[r] = T[3]; } }
    },
    hash: () => fnv((i, o) => { const c = arch[where[3 * i]][where[3 * i + 1]], r = where[3 * i + 2]; o[0] = c.x[r]; o[1] = c.y[r]; o[2] = c.vx[r]; o[3] = c.vy[r]; }, s.n),
  };
}

export const LAYOUTS: Record<string, (s: Scene) => Layout> = {
  object: objectLayout,
  soa: (s) => soaLayout(s, false),
  'soa-csr': (s) => soaLayout(s, true),
  chunks: chunkLayout,
};

/** One layout at one size in this process. */
export function runLayout(name: string, n: number, ticks: number): { ms: number; p95: number; bytes: number; hash: string } {
  const gc = (globalThis as { gc?: () => void }).gc;
  const s = scene(n);
  gc?.();
  const m0 = process.memoryUsage(), before = m0.heapUsed + m0.arrayBuffers;
  const l = LAYOUTS[name](s);
  gc?.();
  const m1 = process.memoryUsage(), bytes = Math.round((m1.heapUsed + m1.arrayBuffers - before) / n);
  for (let i = 0; i < 30; i++) l.tick();
  const chunk = Math.max(1, Math.round(ticks / 30)), ms: number[] = [];
  for (let c = 0; c < 30; c++) {
    const t0 = performance.now();
    for (let i = 0; i < chunk; i++) l.tick();
    ms.push((performance.now() - t0) / chunk);
  }
  ms.sort((a, b) => a - b);
  return { ms: ms[15], p95: ms[28], bytes, hash: l.hash() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv, opt = (k: string): string | undefined => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  if (a[2] === '--one') console.log(JSON.stringify(runLayout(a[3], Number(a[4]), Number(a[5]))));
  else {
    const sizes = (opt('--sizes') ?? '100000,1000000').split(',').map(Number), ticks = Number(opt('--ticks') ?? 120);
    const names = opt('--only')?.split(',') ?? Object.keys(LAYOUTS);
    console.log('| entities | layout | ms per tick, median | P95 | bytes per entity | hash | vs object |\n|---|---|---|---|---|---|---|');
    let bad = false;
    for (const n of sizes) {
      let base = 0, h = '';
      for (const name of names) {
        const p = spawnSync(process.execPath, ['--expose-gc', '--max-old-space-size=12000', fileURLToPath(import.meta.url), '--one', name, String(n), String(ticks)], { encoding: 'utf8' });
        if (p.status !== 0) { console.log(`| ${n} | ${name} | failed: ${(p.stderr.trim().split('\n').find((l) => /Error|heap/i.test(l)) ?? p.stderr.trim().split('\n').pop())?.slice(0, 80)} | | | | |`); continue; }
        const r = JSON.parse(p.stdout.trim());
        if (name === 'object') base = r.ms;
        if (h && r.hash !== h) bad = true;
        h ||= r.hash;
        console.log(`| ${n} | ${name} | ${r.ms.toFixed(2)} | ${r.p95.toFixed(2)} | ${r.bytes} | ${r.hash} | ${base ? `${(base / r.ms).toFixed(1)}x` : '-'} |`);
      }
    }
    if (bad) { console.error('layouts ended on different hashes'); process.exit(1); }
  }
}
