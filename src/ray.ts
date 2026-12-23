// Rays (the part `ray`): `w.ray(from, to, also)` in a script says what stands between two places. What blocks a mover
// stops a ray: solids, solid tiles and rigid bodies, by the outline each has (turned boxes, polygons, circles). Every shape
// is worked out here, from what the components say, with + - * / and sqrt on numbers taken from fixed-point: the same bits on
// every machine, with any backend and any number of threads. What is nearer is decided by the distance as it is handed
// back, in fixed-point; of those equally near, the lowest id. A ray sees everything where it stands as the script runs: before the tick's move in a plain system, after it (rigid bodies too) in a 'post' one.
// A 2D scene has no z: there a ray that goes along x or y at all is one in the plane, and meets what it goes through whatever z
// either was given (`flat` below). Every place in 2D is at z = 0, the very face of a box of depth 1, along which nothing is met.
import { ONE, sinCos24 } from './fx.ts';
import type { Link } from './physics.ts';
import { KilnFail, flatScene } from './scene.ts';
import { ask, find, gather, FOUND, round, solidsOf, tileRows } from './sim.ts';
import type { SolidIndex } from './sim.ts';
import { changes } from './store.ts';
/*pass*/import { lets } from './sim.ts';/*/pass*/
import { World } from './world.ts';
import type { Vals } from './world.ts';

const MAPS = ask('tiles', 'pos');
/** Where the ray starts and how far it goes, in the shape's own axes, from its middle; and the hit found last: its share of the way and its normal there. */
const O = [0, 0, 0], D = [0, 0, 0], N = [0, 0, 0];
let share = 2;
/** Whether the ray begins inside some part of the shape: then the whole of it is not met, though it may come into another part of it from there. */
let within = false;
const take = (t: number, x: number, y: number, z: number): void => { if (t >= 0 && t < share) { share = t; N[0] = x; N[1] = y; N[2] = z; } };

// A convex shape as half spaces n.p <= d, four numbers each, in a list filled again for every shape (as sim.ts: a tick makes nothing new).
const HALF: number[] = [];
let halves = 0;
function half(x: number, y: number, z: number, d: number): void { HALF[halves] = x; HALF[halves + 1] = y; HALF[halves + 2] = z; HALF[halves + 3] = d; halves += 4; }
/** The convex shape in HALF, which is emptied: met where the ray comes into the last of its half spaces. One it begins in is not met. */
function convex(): void {
  const of = HALF, n = halves;
  halves = 0;
  let enter = -1, exit = Infinity, at = -1, all = true;
  for (let i = 0; i < n; i += 4) {
    const v = of[i] * D[0] + of[i + 1] * D[1] + of[i + 2] * D[2], gap = of[i + 3] - of[i] * O[0] - of[i + 1] * O[1] - of[i + 2] * O[2];
    if (gap <= 0) { if (v >= 0) return; all = false; }
    if (v === 0) continue;
    const t = gap / v;
    if (v < 0) { if (t > enter) { enter = t; at = i; } } else if (t < exit) exit = t;
  }
  if (all) within = true;
  if (all || at < 0 || enter < 0 || enter >= exit) return;
  const l = Math.sqrt(of[at] * of[at] + of[at + 1] * of[at + 1] + of[at + 2] * of[at + 2]);
  take(enter, of[at] / l, of[at + 1] / l, of[at + 2] / l);
}
function block(x: number, y: number, z: number): void { half(1, 0, 0, x); half(-1, 0, 0, x); half(0, 1, 0, y); half(0, -1, 0, y); half(0, 0, 1, z); half(0, 0, -1, z); convex(); }

/** A ball of radius r at (cx, cy, 0); `flat`: a disc through all of z between -hz and hz instead. */
function ball(cx: number, cy: number, r: number, flat: boolean, hz: number): void {
  const x = O[0] - cx, y = O[1] - cy, z = flat ? 0 : O[2], w = flat ? 0 : D[2];
  const a = D[0] * D[0] + D[1] * D[1] + w * w, b = x * D[0] + y * D[1] + z * w, c = x * x + y * y + z * z - r * r, q = b * b - a * c;
  if (c < 0 && (!flat || Math.abs(O[2]) < hz)) { within = true; return; }
  if (c < 0 || a === 0 || q <= 0) { if (flat && c < 0) lids(cx, cy, r, hz); return; }
  const t = (-b - Math.sqrt(q)) / a, pz = O[2] + D[2] * t;
  if (!flat) take(t, (x + D[0] * t) / r, (y + D[1] * t) / r, (z + w * t) / r);
  else if (pz > -hz && pz < hz) take(t, (x + D[0] * t) / r, (y + D[1] * t) / r, 0);
  else lids(cx, cy, r, hz);
}
/** The two flat ends of a disc through z. */
function lids(cx: number, cy: number, r: number, hz: number): void {
  if (D[2] === 0 || Math.abs(O[2]) < hz) return;
  const s = O[2] > 0 ? 1 : -1, t = (s * hz - O[2]) / D[2], x = O[0] + D[0] * t - cx, y = O[1] + D[1] * t - cy;
  if (x * x + y * y < r * r) take(t, 0, 0, s);
}
/** A tube of radius r along y between -h and h, without its ends. */
function tube(r: number, h: number): void {
  const a = D[0] * D[0] + D[2] * D[2], b = O[0] * D[0] + O[2] * D[2], c = O[0] * O[0] + O[2] * O[2] - r * r, q = b * b - a * c;
  if (c < 0 && Math.abs(O[1]) <= h) within = true;
  if (c < 0 || a === 0 || q <= 0) return;
  const t = (-b - Math.sqrt(q)) / a, y = O[1] + D[1] * t;
  if (y >= -h && y <= h) take(t, (O[0] + D[0] * t) / r, 0, (O[2] + D[2] * t) / r);
}
/** A cylinder or cone along y as Box3D has it: 16 sides, corners on the circle; y grows down, the point is at +y as the backends make it. */
const SC: [number, number] = [0, 0];
function sided(r: number, h: number, cone: boolean): void {
  half(0, -1, 0, h);
  if (!cone) half(0, 1, 0, h);
  sinCos24(11.25 * ONE, SC);
  const near = (r * SC[1]) / 16777216;
  for (let i = 0; i < 16; i++) {
    sinCos24((11.25 + 22.5 * i) * ONE, SC);
    const x = SC[1] / 16777216, z = SC[0] / 16777216;
    half(2 * h * x, cone ? near : 0, 2 * h * z, cone ? near * h : 2 * h * near);
  }
  convex();
}

const M = new Float64Array(9), C = [0, 0, 0], FROM = [0, 0, 0], WAY = [0, 0, 0];
/** Fills M with the way the sides of `id` run: turned by its `quat` or `rot`, or (`turned` false) along the axes. */
function pose(w: World, id: number, turned: boolean, onlyZ: boolean): void {
  const q: Vals | undefined = w.get(id, 'quat'), rot: Vals | undefined = w.get(id, 'rot');
  for (let i = 0; i < 9; i++) M[i] = i % 4 ? 0 : 1;
  if (!turned) return;
  if (q && !onlyZ) {
    const x = q.x, y = q.y, z = q.z, v = q.w, l = x * x + y * y + z * z + v * v, k = l ? 2 / l : 0;
    M[0] = 1 - (y * y + z * z) * k; M[1] = (x * y + z * v) * k; M[2] = (x * z - y * v) * k;
    M[3] = (x * y - z * v) * k; M[4] = 1 - (x * x + z * z) * k; M[5] = (y * z + x * v) * k;
    M[6] = (x * z + y * v) * k; M[7] = (y * z - x * v) * k; M[8] = 1 - (x * x + y * y) * k;
  } else if (rot?.angle && (!onlyZ || rot.axis === 'z')) {
    const k = rot.axis === 'x' ? 0 : rot.axis === 'y' ? 1 : 2, u = (k + 1) % 3, v = (k + 2) % 3;
    sinCos24(rot.angle, SC);
    M[4 * u] = M[4 * v] = SC[1] / 16777216; M[3 * u + v] = SC[0] / 16777216; M[3 * v + u] = -M[3 * u + v];
  }
}

/** What the ray meets of `id`: its share of the way into `share` and the way out of it, in the world's axes, into N. */
function meet(w: World, id: number): void {
  const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!, pl = w.get(id, 'poly')?.pts as string | undefined, rigid: Vals | undefined = w.physics ? w.get(id, 'rigid') : undefined;
  const hx = b.w / 2, hy = b.h / 2, hz = b.d / 2, disc = !rigid && w.has(id, 'round'), cut = pl && pl !== 'turned' ? round.parts?.(pl) : undefined;
  // As src/turnbox.ts `polyOf`: what moves by itself keeps its box unless it says `poly turned`; an outline turns about z alone.
  const outline = !rigid && (disc || !!cut);
  pose(w, id, !!rigid || outline || pl === 'turned' || !w.has(id, 'vel'), outline);
  C[0] = p.x + hx; C[1] = p.y + hy; C[2] = flat ? FROM[2] : p.z + hz;
  for (let i = 0; i < 3; i++) {
    const m = 3 * i;
    O[i] = (FROM[0] - C[0]) * M[m] + (FROM[1] - C[1]) * M[m + 1] + (FROM[2] - C[2]) * M[m + 2];
    D[i] = WAY[0] * M[m] + WAY[1] * M[m + 1] + WAY[2] * M[m + 2];
  }
  within = false;
  const had = share, shape: string = rigid ? (cut ? 'poly' : rigid.shape) : disc ? 'round' : cut ? 'poly' : 'box';
  if (shape === 'round') {
    const r = Math.min(hx, hy), x = hx - r, y = hy - r;
    ball(-x, -y, r, true, hz);
    if (x || y) { ball(x, y, r, true, hz); if (x) block(x, r, hz); else block(r, y, hz); }
  } else if (shape === 'poly') for (const c of cut!) {
    half(0, 0, 1, hz); half(0, 0, -1, hz);
    // Corners go round clockwise as drawn, doubled from the corner of the box.
    let area = 0;
    for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) area += c[j] * c[i + 1] - c[i] * c[j + 1];
    for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) {
      const x = c[j] / 2 - hx, y = c[j + 1] / 2 - hy, s = area > 0 ? 1 : -1, nx = (s * (c[i + 1] - c[j + 1])) / 2, ny = (s * (c[j] - c[i])) / 2;
      half(nx, ny, 0, nx * x + ny * y);
    }
    convex();
  } else if (shape === 'ball') ball(0, 0, hx, false, 0);
  else if (shape === 'capsule') { const l = Math.max(0, hy - hx); ball(0, -l, hx, false, 0); if (l) { ball(0, l, hx, false, 0); tube(hx, l); } }
  else if ((shape === 'cylinder' || shape === 'cone') && !((w.link as Link | undefined)?.flat ?? plane)) sided(hx, hy, shape === 'cone');
  else if (shape === 'cone') { half(0, 0, 1, hz); half(0, 0, -1, hz); half(0, -1, 0, hy); half(2 * hy, hx, 0, hx * hy); half(-2 * hy, hx, 0, hx * hy); convex(); }
  else if (shape === 'hull' || shape === 'mesh') said(`cannot meet '${w.names[id]}', a rigid ${shape}, yet`, `let it through ({ pass: '${w.names[id]}' }), or give it another shape`);
  else block(hx, hy, hz);
  if (within) share = had;
  if (share < had) { const x = N[0], y = N[1], z = N[2]; for (let a = 0; a < 3; a++) N[a] = x * M[a] + y * M[3 + a] + z * M[6 + a]; }
}

const LO = [0, 0, 0], HI = [0, 0, 0];
const said = (msg: string, hint: string): never => { throw new KilnFail([{ code: 'K142', file: 'script', line: 0, msg: `w.ray: ${msg}`, hint }]); };
const HOW = "w.ray(from, to, { pass: '#ghost', also: '#foe' }): from and to are an id (w.ids.get('hero')) or [x, y, z] in fixed-point (k.fx(1.5))";
/** Where a ray begins or ends: a place, or the middle of an entity. */
function place(w: World, at: unknown, to: number[], what: string): number {
  if (Array.isArray(at) && at.length > 1 && at.length < 4 && at.every((v) => Number.isSafeInteger(v))) { for (let a = 0; a < 3; a++) to[a] = at[a] ?? 0; return -1; }
  const p: Vals | undefined = typeof at === 'number' ? w.get(at, 'pos') : undefined, b: Vals | undefined = p && w.get(at as number, 'box');
  if (!p) return said(`${what} is ${JSON.stringify(at) ?? 'undefined'}, which is ${typeof at === 'number' ? 'no entity with pos' : 'neither an id nor a place in whole fixed-point numbers'}`, HOW);
  to[0] = p.x + (b ? b.w / 2 : 0); to[1] = p.y + (b ? b.h / 2 : 0); to[2] = p.z + (b ? b.d / 2 : 0);
  return at as number;
}
/** How far a ray is looked along at a time: 4 units, the edge of a cell of the index. */
const LEG = 4 * ONE;

// The solids' index, and a grid of the rigid bodies, brought up to date when something can have moved since the last ray:
// another world or tick, an entity or component come or gone, or a value written.
const RIGID = ask('rigid', 'pos', 'box');
RIGID.tabs = ['pos', 'box'];
const MOVES = ['pos', 'box', 'rot', 'quat', 'poly'], SEEN: unknown[] = [];
let solid: SolidIndex, kept = true;
/** Whether the scene is a 2D one, the lowest and highest z any solid has in it, and whether the ray asked about is one in its plane. */
let plane = false, low = 0, high = 0, flat = false;
/** Puts `v` at place `i` of SEEN; `kept` is false from then on where something else was there. */
function put(i: number, v: unknown): void { if (SEEN[i] !== v) { SEEN[i] = v; kept = false; } }
function refresh(w: World): void {
  kept = true;
  put(0, w); put(1, w.tick); put(2, w.version); put(3, changes.n);
  for (let i = 0; i < MOVES.length; i++) put(4 + i, w.comps.get(MOVES[i])?.writes);
  if (kept) return;
  solid = solidsOf(w);
  // (A floor plan of tiles is drawn by an eye alone: without one it is a 3D scene run headless.)
  plane = ((w.link as Link | undefined)?.flat ?? flatScene(w)) && !find(w, MAPS).some((m) => w.get(m, 'tiles')!.plane === 'xz');
  low = high = 0;
  if (plane) for (const b of solid.box) { if (b[2] < low) low = b[2]; if (b[2] + b[5] > high) high = b[2] + b[5]; }
  scatter(w);
}

// The grid: every body in the one cell its middle is in (4 units along x, y and z, the cells numbered by a hash; in 2D all in one layer of them), laid out
// cell by cell in ITEM from START. In a tick all 10,000 of them may have moved, so it is made anew from the columns, in two
// passes over a few arrays of numbers. A body reaches no further than the ball round it: `far` is the largest such radius,
// but of bodies wider than a cell, which are in HUGE and looked at every time. MID: the middle and the radius of each.
let START = new Int32Array(1), ITEM = new Int32Array(0), CELL = new Int32Array(0), MID = new Float64Array(0), mask = 0, far = 0, held = 0;
const HUGE: number[] = [];
const hashed = (x: number, y: number, z: number): number => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
function scatter(w: World): void {
  const ids = w.physics ? find(w, RIGID) : [], n = held = ids.length;
  HUGE.length = far = 0;
  if (!n) return;
  if (ITEM.length < n) { ITEM = new Int32Array(2 * n); CELL = new Int32Array(2 * n); MID = new Float64Array(8 * n); }
  for (mask = 63; mask < n; mask = 2 * mask + 1);
  if (START.length < mask + 2) START = new Int32Array(mask + 2);
  START.fill(0);
  const p = RIGID.t[0]!, b = RIGID.t[1]!, X = p.read(0), Y = p.read(1), Z = p.read(2), W = b.read(0), H = b.read(1), T = b.read(2), pr = RIGID.r[0], br = RIGID.r[1];
  for (let i = 0; i < n; i++) {
    const k = pr[i], q = br[i], hx = (W[q] as number) / 2, hy = (H[q] as number) / 2, hz = (T[q] as number) / 2, r = Math.sqrt(hx * hx + hy * hy + hz * hz), m = 4 * i;
    const x = MID[m] = (X[k] as number) + hx, y = MID[m + 1] = (Y[k] as number) + hy, z = MID[m + 2] = (Z[k] as number) + hz;
    MID[m + 3] = r;
    if (r > LEG) { HUGE.push(i); CELL[i] = -1; continue; }
    if (r > far) far = r;
    START[(CELL[i] = hashed(Math.floor(x / LEG), Math.floor(y / LEG), plane ? 0 : Math.floor(z / LEG))) + 1]++;
  }
  for (let c = 0; c <= mask; c++) START[c + 1] += START[c];
  // (Filled from the last to the first, each START then stands where its cell begins.)
  for (let i = n - 1; i >= 0; i--) if (CELL[i] >= 0) ITEM[--START[CELL[i] + 1]] = i;
}
/** Looks at body `i` of the grid if the ball round it comes into LO to HI. */
function touch(w: World, i: number): void {
  const m = 4 * i, r = MID[m + 3];
  for (let a = 0; a < (flat ? 2 : 3); a++) if (MID[m + a] + r < LO[a] || MID[m + a] - r > HI[a]) return;
  look(w, RIGID.out[i]);
}
/** The bodies near LO to HI. (One may be looked at twice, where two cells have one number: it is met the same.) */
function near(w: World): void {
  for (let i = 0; i < HUGE.length; i++) touch(w, HUGE[i]);
  if (HUGE.length === held) return;
  const x1 = Math.floor((HI[0] + far) / LEG), y1 = Math.floor((HI[1] + far) / LEG), z1 = plane ? 0 : Math.floor((HI[2] + far) / LEG);
  for (let x = Math.floor((LO[0] - far) / LEG); x <= x1; x++) for (let y = Math.floor((LO[1] - far) / LEG); y <= y1; y++) for (let z = plane ? 0 : Math.floor((LO[2] - far) / LEG); z <= z1; z++) {
    const c = hashed(x, y, z);
    for (let k = START[c + 1], e = c < mask ? START[c + 2] : held - HUGE.length; k < e; k++) touch(w, ITEM[k]);
  }
}

// The ray asked about: its two entities (-1: a place), its length, what it goes through besides, and the nearest found so far.
let me = -1, it = -1, long = 0, id = -1, dist = Infinity, at = 2;
const THROUGH = new Set<number>(), NEAR = [0, 0, 0], ONLY = new Set(['pass', 'also']);
/** What was just met, of entity `i`, if it is nearer than what was met before (as near, as it is handed back: the lower id). */
function keep(i: number): void {
  if (share > 1) return;
  const far = Math.round(share * long);
  if (far > dist || (far === dist && i >= id)) return;
  id = i; dist = far; at = share; NEAR[0] = N[0]; NEAR[1] = N[1]; NEAR[2] = N[2];
}
const skips = (w: World, i: number): boolean => i === me || i === it || THROUGH.has(i) /*pass*/|| (me >= 0 && lets(w, me, i))/*/pass*/;
function look(w: World, i: number): void { if (!skips(w, i)) { share = 2; meet(w, i); keep(i); } }

World.cast = (w, from, to, how) => {
  THROUGH.clear();
  if (how) {
    for (const k in how) if (!ONLY.has(k)) said(`there is no '${k}'`, `${HOW}. pass: what it goes through; also: what it meets besides what blocks`);
    if (how.pass) for (const r of how.pass.split(',')) for (const i of w.match(r)) THROUGH.add(i);
  }
  me = place(w, from, FROM, 'from'); it = place(w, to, WAY, 'to');
  for (let a = 0; a < 3; a++) WAY[a] -= FROM[a];
  refresh(w);
  flat = plane && (WAY[0] !== 0 || WAY[1] !== 0);
  if (flat) WAY[2] = 0;
  long = Math.sqrt(WAY[0] * WAY[0] + WAY[1] * WAY[1] + WAY[2] * WAY[2]);
  if (!(long > 0)) return null;
  id = -1; dist = Infinity;
  if (how?.also) for (const r of how.also.split(',')) for (const i of w.match(r)) if (w.has(i, 'pos') && w.has(i, 'box')) look(w, i);
  const maps = find(w, MAPS);
  for (let gone = 0; gone < long && dist >= gone; gone += LEG) {
    const t0 = gone / long, t1 = Math.min(1, (gone + LEG) / long);
    for (let a = 0; a < 3; a++) {
      const x = FROM[a] + WAY[a] * t0, y = FROM[a] + WAY[a] * t1;
      LO[a] = Math.floor(Math.min(x, y)) - 1; HI[a] = Math.ceil(Math.max(x, y)) + 1;
    }
    if (flat) { LO[2] = low; HI[2] = high + 1; }
    for (let k = 0, found = gather(solid, me, LO, HI); k < found; k++) look(w, solid.ids[FOUND[k]]);
    for (let k = 0; k < maps.length; k++) if (!skips(w, maps[k])) tiles(w, maps[k]);
    if (held) near(w);
  }
  if (id < 0) return null;
  // (The distance is not cut to 32 bits: across the whole world is further than those hold, and would come out below 0.)
  return {
    id, x: Math.round(FROM[0] + WAY[0] * at) | 0, y: Math.round(FROM[1] + WAY[1] * at) | 0, z: Math.round(FROM[2] + WAY[2] * at) | 0,
    nx: Math.round(NEAR[0] * ONE) | 0, ny: Math.round(NEAR[1] * ONE) | 0, nz: Math.round(NEAR[2] * ONE) | 0, dist,
  };
};

/** The solid cells of map `m` in LO to HI, each as a box; for a ray along the line between two rows (or columns), two solid ones as one: a wall has no gap there. */
function tiles(w: World, m: number): void {
  const c: Vals = w.get(m, 'tiles')!, p: Vals = w.get(m, 'pos')!, rows = tileRows(c), v = c.plane === 'xz' ? 2 : 1, u = 3 - v, size = c.size, o = [p.x, p.y, p.z];
  if (!flat && (LO[u] >= o[u] + c.depth || HI[u] <= o[u])) return;
  const cell = (x: number, a: number): number => Math.floor((x - o[a]) / size), solid = (r: number, q: number): boolean => !!rows[r]?.[q] && c.solid.includes(rows[r][q]);
  const line = (a: number): boolean => WAY[a] === 0 && (FROM[a] - o[a]) % size === 0, across = line(v), down = line(0);
  for (let r = Math.max(0, cell(LO[v], v)); r <= Math.min(rows.length - 1, cell(HI[v], v)); r++) {
    for (let q = Math.max(0, cell(LO[0], 0)); q <= Math.min(rows[r].length - 1, cell(HI[0], 0)); q++) {
      if (!solid(r, q)) continue;
      const v2 = across && solid(r + 1, q) ? 1 : 0.5, x2 = down && solid(r, q + 1) ? 1 : 0.5;
      C[0] = o[0] + (q + x2) * size; C[v] = o[v] + (r + v2) * size; C[u] = flat ? FROM[u] : o[u] + c.depth / 2;
      for (let a = 0; a < 3; a++) { O[a] = FROM[a] - C[a]; D[a] = WAY[a]; }
      share = 2;
      if (v === 2) block(size * x2, c.depth / 2, size * v2); else block(size * x2, size * v2, c.depth / 2);
      keep(m);
    }
  }
}
