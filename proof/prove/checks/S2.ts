// Screen checks for sealed spec S2 (a 3D lap race with physics), written from the spec alone.
//
// Everything here reads the screen: the pinned text (lap, time, place, speed, panels), the 3D boxes
// as drawn (screen box, `depth` = distance from the eye to the box's middle), and rays through
// pixels (`colorAt`/`at`). From those it builds what a person perceives while driving:
//   - the player's car: the drawn thing that stays put near the middle of the view while the view moves;
//   - the road: the colour under and ahead of the car at the start; a driver that steers toward it;
//   - motion of the view (visual odometry): each small drawn thing seen in two frames is a point in
//     front of the eye (its direction from its place on the screen, its distance from `depth`); a
//     rigid motion fitted to those points says how far the view went forward, sideways, up, and how
//     far it turned. Speeds below are in world units a second, measured this way, not read from the game.
// Searches and loops are bounded by game time and counts only; wall clock is a safety cap (OutOfTime).
import type { Checks, Player, Seen } from '../../../src/prove.ts';
import { OutOfTime, colorDistance } from '../../../src/prove.ts';

type It = Seen['items'][number];
const DT = 0.05; // seconds between looks while driving (3 ticks at 60 Hz)
const FOV = 55; // Kiln's default eye fov; refined from the motion when a game uses another (fitFov)
const UP = 'ArrowUp', DOWN = 'ArrowDown', LEFT = 'ArrowLeft', RIGHT = 'ArrowRight';
const one = (s: string): string => s.replace(/\s+/g, ' ').trim();
const flat = (s: Seen): string => one(s.read().replace(/\n/g, ' | '));
const r1 = (n: number): string => (Math.round(n * 10) / 10).toFixed(1);

// ------------------------------------------------------------------ reading the text

/** Seconds from "12.3", "1:02.3", "12.3s". */
const secs = (t: string): number => { const m = /(?:(\d+):)?(\d+(?:\.\d+)?)/.exec(t)!; return (m[1] ? +m[1] * 60 : 0) + +m[2]; };
const TIME = /(?:(\d+):)?(\d+)\.(\d)\d?\b/;
interface Hud { lap?: number; of?: number; place?: number; time?: number; speed?: number; lines: string[] }
function hud(s: Seen): Hud {
  const out: Hud = { lines: s.texts().map((t) => one(t.text!)) };
  for (const t of out.lines) {
    const lap = /\blap\D{0,3}(\d+)\s*(?:\/|of)\s*(\d+)/i.exec(t);
    if (lap && out.lap === undefined) { out.lap = +lap[1]; out.of = +lap[2]; continue; }
    const sp = /(-?\d+(?:\.\d+)?)\s*(?:km\/?h|kph|mph|m\/s|u\/s|units?\/s)\b/i.exec(t) ?? /\b(?:speed|spd|velocity)\b\D{0,4}(-?\d+(?:\.\d+)?)/i.exec(t);
    if (sp && out.speed === undefined) { out.speed = Math.abs(+sp[1]); continue; }
    const pl = /\b(1st|2nd|first|second)\b/i.exec(t);
    if (pl && out.place === undefined && !/finish/i.test(t)) out.place = /^(1st|first)$/i.test(pl[1]) ? 1 : 2;
    const tm = TIME.exec(t);
    if (tm && out.time === undefined && !/\blap\b/i.test(t) && !/best|record/i.test(t)) out.time = secs(tm[0]);
  }
  return out;
}
const countdownToken = (s: Seen): string | undefined => {
  for (const t of s.texts()) {
    const x = one(t.text!);
    if (/^\W*go\W*$/i.test(x)) return 'Go';
    const m = /^\W*([123])\W*$/.exec(x);
    if (m) return m[1];
  }
  return undefined;
};

// ------------------------------------------------------------------ the 3D picture

const solidsOf = (s: Seen): It[] => s.items.filter((i) => i.depth !== undefined && i.color !== 'transparent' && i.kind !== 'text');
const focal = (s: Seen, fov: number): number => s.height / 2 / Math.tan((fov * Math.PI) / 360);
/** A drawn thing as a point in front of the eye (camera frame: x right, y up, looking along -z). */
const point = (s: Seen, i: It, f: number): number[] => {
  const v = [(i.x + i.w / 2 - s.width / 2) / f, -(i.y + i.h / 2 - s.height / 2) / f, -1], l = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => (c / l) * i.depth!);
};
const small = (s: Seen, i: It): boolean => i.w < s.width * 0.4 && i.h < s.height * 0.4 && i.w > 1 && i.h > 1 && i.x > -s.width * 0.2 && i.x + i.w < s.width * 1.2 && i.y > -s.height * 0.2 && i.y + i.h < s.height * 1.2;
/** Its size in world units, about (screen size times distance over focal length). */
const worldSize = (s: Seen, i: It, f: number): number => (Math.max(i.w, i.h) * i.depth!) / f;

function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return undefined;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
  }
  return M.map((r, i) => r[n] / M[i][i]);
}
interface Motion { ok: boolean; n: number; t: number[]; w: number[]; rms: number; jump: boolean }
/** The rigid motion of the drawn still things between two frames: b = a + w x a + t (small motion), fitted, outliers dropped. */
function motion(s0: Seen, s1: Seen, f: number, skip: Set<number>): Motion {
  // A jump (the game put the view somewhere else): what was seen is mostly gone, or everything in common is suddenly at another distance.
  const all0 = new Map(solidsOf(s0).filter((i) => !skip.has(i.id)).map((i) => [i.id, i.depth!]));
  const common = solidsOf(s1).filter((i) => all0.has(i.id)).map((i) => Math.abs(i.depth! - all0.get(i.id)!)).sort((a, b) => a - b);
  const jumped = (all0.size >= 8 && common.length < all0.size * 0.2) || (common.length >= 4 && common[common.length >> 1] > 2.5);
  // Small things are good points; when there are few (a world of big boxes), bigger ones count too, weighted less.
  const medium = (s: Seen, i: It): boolean => i.w < s.width * 0.9 && i.h < s.height * 0.9 && i.w > 1 && i.h > 1 && i.x > -s.width * 0.5 && i.x + i.w < s.width * 1.5 && i.y > -s.height * 0.5 && i.y + i.h < s.height * 1.5;
  let pairs: { a: number[]; b: number[]; wt: number }[] = [];
  for (const sizeOk of [small, medium]) {
    const was = new Map<number, It>();
    for (const i of solidsOf(s0)) if (!skip.has(i.id) && sizeOk(s0, i)) was.set(i.id, i);
    pairs = [];
    for (const i of solidsOf(s1)) {
      const j = was.get(i.id);
      if (!j || !sizeOk(s1, i)) continue;
      pairs.push({ a: point(s0, j, f), b: point(s1, i, f), wt: 1 / (1 + Math.max(j.w, j.h) / 60) });
    }
    if (pairs.length >= 8) break;
  }
  const bad: Motion = { ok: false, n: pairs.length, t: [0, 0, 0], w: [0, 0, 0], rms: 0, jump: jumped };
  if (jumped || pairs.length < 6) return bad;
  let x: number[] | undefined;
  for (let round = 0; round < 3; round++) {
    const A = Array.from({ length: 6 }, () => new Array(6).fill(0)), b = new Array(6).fill(0);
    for (const { a, b: q, wt } of pairs) {
      // rows: (w x a)_k + t_k = (q - a)_k ; w x a = [w1a2... ] linear in w
      const rows = [[0, a[2], -a[1], 1, 0, 0], [-a[2], 0, a[0], 0, 1, 0], [a[1], -a[0], 0, 0, 0, 1]];
      const rhs = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
      for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { b[i] += wt * rows[k][i] * rhs[k]; for (let j = 0; j < 6; j++) A[i][j] += wt * rows[k][i] * rows[k][j]; }
    }
    x = solve(A, b);
    if (!x) return bad;
    const res = pairs.map(({ a, b: q }) => {
      const w = x!.slice(0, 3), t = x!.slice(3);
      const p = [a[0] + w[1] * a[2] - w[2] * a[1] + t[0], a[1] + w[2] * a[0] - w[0] * a[2] + t[1], a[2] + w[0] * a[1] - w[1] * a[0] + t[2]];
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    });
    const med = res.slice().sort((u, v) => u - v)[res.length >> 1];
    if (round === 2) {
      const rms = Math.sqrt(res.reduce((u, v) => u + v * v, 0) / res.length);
      const t = x.slice(3), w = x.slice(0, 3);
      return { ok: true, n: pairs.length, t, w, rms, jump: Math.hypot(t[0], t[1], t[2]) > 3 };
    }
    const keep = pairs.filter((_, i) => res[i] <= Math.max(0.05, med * 2.5));
    if (keep.length < 6) break;
    pairs = keep;
  }
  return bad;
}

/** How far (world units) a drawn thing moved between the last look and this one, against the still things around it. */
function relMove(prev: Seen, smp: Sample, id: number, f: number): number | undefined {
  const a0 = solidsOf(prev).find((i) => i.id === id), b0 = solidsOf(smp.s).find((i) => i.id === id);
  if (!a0 || !b0 || !smp.mt || !smp.mw) return undefined;
  const a = point(prev, a0, f), b = point(smp.s, b0, f), w = smp.mw, t = smp.mt;
  const q = [a[0] + w[1] * a[2] - w[2] * a[1] + t[0], a[1] + w[2] * a[0] - w[0] * a[2] + t[1], a[2] + w[0] * a[1] - w[1] * a[0] + t[2]];
  return Math.hypot(b[0] - q[0], b[1] - q[1], b[2] - q[2]);
}

// ------------------------------------------------------------------ the car, the road

interface CarSeen { id: number; color: string; cx: number; cy: number; w: number; h: number; top: number; bottom: number; depth: number; item: It }
const carView = (i: It): CarSeen => ({ id: i.id, color: i.color, cx: i.x + i.w / 2, cy: i.y + i.h / 2, w: i.w, h: i.h, top: i.y, bottom: i.y + i.h, depth: i.depth!, item: i });

/** Things that stay put on the screen between two frames while the view moved: the car (and what rides with it). */
function stayers(a: Seen, b: Seen): It[] {
  const was = new Map(solidsOf(a).map((i) => [i.id, i]));
  return solidsOf(b).filter((i) => {
    const j = was.get(i.id);
    if (!j) return false;
    const cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    return Math.abs(cx - (j.x + j.w / 2)) < a.width * 0.03 && Math.abs(cy - (j.y + j.h / 2)) < a.height * 0.04 && Math.abs(i.depth! - j.depth!) < 0.4 &&
      cx > a.width * 0.2 && cx < a.width * 0.8 && cy > a.height * 0.15 && i.w < a.width * 0.6 && i.h < a.height * 0.6;
  });
}

// ------------------------------------------------------------------ a drive: keys, looks, odometry

interface Sample { est?: boolean; mt?: number[]; mw?: number[]; t: number; s: Seen; hud: Hud; car?: CarSeen; under?: string; fwd: number; lat: number; up: number; yaw: number; ok: boolean; jump: boolean; x: number; z: number; h: number; psi: number; keys: string }
interface World { k?: number; car: { id: number; color: string; cx: number; cy: number; w: number; h: number; depth: number; size: number }; road: string; fov: number; pitch: number; horizon: number; top: number; rough?: string; wall?: string }

class Drive {
  p: Player; held = new Set<string>(); w: World; log: Sample[] = []; last: Sample | undefined;
  ks: number[] = []; sign = 1; x = 0; z = 0; h = 0; psi = 0; stuckN = 0; backN = 0; backSide = RIGHT;
  constructor(p: Player, w: World) { this.p = p; this.w = w; }
  fork(): Drive { const d = new Drive(this.p.fork(), this.w); d.held = new Set(this.held); d.ks = this.ks.slice(); d.sign = this.sign; d.x = this.x; d.z = this.z; d.h = this.h; d.psi = this.psi; d.last = this.last; return d; }
  keys(want: string[]): void {
    for (const k of [...this.held]) if (!want.includes(k)) { this.p.keyUp(k); this.held.delete(k); }
    for (const k of want) if (!this.held.has(k)) { this.p.keyDown(k); this.held.add(k); }
  }
  /** Find the car on this frame: the same drawn thing, or (if the game made it anew) the thing of its colour nearest its place. */
  carIn(s: Seen): CarSeen | undefined {
    const c = this.w.car, all = solidsOf(s);
    let i = all.find((x) => x.id === c.id);
    if (i && Math.abs(i.x + i.w / 2 - c.cx) < s.width * 0.25 && Math.abs(i.y + i.h / 2 - c.cy) < s.height * 0.3) return carView(i);
    i = all.filter((x) => x.color === c.color && Math.abs(x.x + x.w / 2 - c.cx) < s.width * 0.2 && Math.abs(x.y + x.h / 2 - c.cy) < s.height * 0.25)
      .sort((a, b) => Math.abs(a.depth! - c.depth) - Math.abs(b.depth! - c.depth))[0];
    return i ? carView(i) : undefined;
  }
  /** The colour of the ground just behind the car (the pixels below its box on the screen). */
  underOf(s: Seen, car: CarSeen | undefined): string | undefined {
    if (!car) return undefined;
    const y = Math.min(s.height - 1, car.bottom + Math.max(4, car.h * 0.12)), n = new Map<string, number>();
    for (const dx of [-0.3, 0, 0.3]) { const c = s.colorAt(car.cx + dx * car.w, y); if (c !== car.color) n.set(c, (n.get(c) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  look(): Sample {
    const s = this.p.screen(), car = this.carIn(s), prev = this.last;
    let est = false, fwd = 0, lat = 0, up = 0, yaw = 0, ok = false, jump = false, mt: number[] | undefined, mw: number[] | undefined;
    if (prev) {
      const skip = new Set<number>(car ? [car.id] : []);
      const m = motion(prev.s, s, focal(s, this.w.fov), skip);
      const dt = this.p.seconds - prev.t || DT;
      jump = m.jump;
      if (m.ok && !m.jump) {
        ok = true;
        mt = m.t; mw = m.w;
        const e = m.t.map((v) => -v), cp = Math.cos(this.w.pitch), sp = Math.sin(this.w.pitch);
        fwd = (e[1] * sp - e[2] * cp) / dt; up = (e[1] * cp + e[2] * sp) / dt; lat = e[0] / dt;
        yaw = -(m.w[1] * cp + m.w[2] * sp) / dt; // the view turning left is positive
        this.psi += yaw * dt;
        this.x += (fwd * Math.cos(this.psi) - lat * Math.sin(this.psi)) * dt; this.z += (fwd * Math.sin(this.psi) + lat * Math.cos(this.psi)) * dt; this.h += up * dt;
        const hs = hud(s).speed;
        if (hs && hs > 0 && Math.abs(fwd) > 3) { this.ks.push(Math.abs(fwd) / hs); if (this.ks.length > 40) this.ks.shift(); }
        if (Math.abs(fwd) > 0.5) this.sign = Math.sign(fwd);
      } else if (!m.jump) {
        // Too few small things to fit (a world of big boxes): the turn from how far things far off slid
        // sideways, the speed from the speed readout (scaled to the view's units where both were seen).
        const f = focal(s, this.w.fov), was = new Map(solidsOf(prev.s).map((i) => [i.id, i])), da: number[] = [];
        for (const i of solidsOf(s)) {
          const j = was.get(i.id);
          if (!j || skip.has(i.id) || i.depth! < 6 || i.w > s.width * 1.2 || j.w > s.width * 1.2) continue;
          const cx = i.x + i.w / 2, jx = j.x + j.w / 2;
          if (cx < -s.width * 0.5 || cx > s.width * 1.5 || jx < -s.width * 0.5 || jx > s.width * 1.5) continue;
          da.push(Math.atan((cx - s.width / 2) / f) - Math.atan((jx - s.width / 2) / f));
        }
        const hs = hud(s).speed, k = this.ks.length ? this.ks.slice().sort((a, b) => a - b)[this.ks.length >> 1] : this.w.k;
        if (da.length >= 2 && hs !== undefined) {
          ok = true; est = true;
          yaw = da.sort((a, b) => a - b)[da.length >> 1] / dt;
          fwd = this.sign * hs * (k ?? 1);
          if (this.held.has(DOWN) && !this.held.has(UP) && Math.abs(this.last?.fwd ?? 0) < 0.5) { this.sign = -1; fwd = -hs * (k ?? 1); }
          if (this.held.has(UP) && !this.held.has(DOWN) && Math.abs(this.last?.fwd ?? 0) < 0.5) { this.sign = 1; fwd = hs * (k ?? 1); }
          this.psi += yaw * dt;
          this.x += fwd * Math.cos(this.psi) * dt; this.z += fwd * Math.sin(this.psi) * dt;
        }
      }
    }
    const smp: Sample = { est, mt, mw, t: this.p.seconds, s, hud: hud(s), car, under: this.underOf(s, car), fwd, lat, up, yaw, ok, jump, x: this.x, z: this.z, h: this.h, psi: this.psi, keys: [...this.held].sort().join('+') };
    this.last = smp;
    return smp;
  }
  /** Let DT go by and look. */
  tick(): Sample { this.p.wait(DT); const s = this.look(); this.log.push(s); if (this.log.length > 400) this.log.splice(0, this.log.length - 400); return s; }
  /** Speed now: the mean forward speed over the last n looks (units a second). */
  speed(n = 4): number { const l = this.log.slice(-n).filter((x) => x.ok); return l.length ? l.reduce((a, b) => a + b.fwd, 0) / l.length : 0; }
  moving(n = 4): number { const l = this.log.slice(-n).filter((x) => x.ok); return l.length ? l.reduce((a, b) => a + Math.hypot(b.fwd, b.lat, b.up), 0) / l.length : 0; }
  // ---- the road ahead
  isRoad(c: string): boolean { return colorDistance(c, this.w.road) < 28; }
  /** Road spans along a row of the screen: [x0, x1] pairs. */
  spans(s: Seen, y: number, want: (c: string) => boolean, n = 24): number[][] {
    const out: number[][] = [];
    let open = -1;
    for (let k = 0; k <= n; k++) {
      const x = (k / n) * (s.width - 1), on = want(s.colorAt(x, y));
      if (on && open < 0) open = x;
      if ((!on || k === n) && open >= 0) { out.push([open, on ? x : x - s.width / n]); open = -1; }
    }
    return out;
  }
  /** Steer toward the road ahead; ease off when the road ahead is short. Returns the keys. */
  steer(smp: Sample, o: { want?: (c: string) => boolean; side?: number; cap?: number; target?: number; offset?: number } = {}): string[] {
    // stuck (Up held, going nowhere for a second): back off for a moment, turning the other way each time
    if (this.backN > 0) { this.backN--; return [DOWN, this.backSide]; }
    this.stuckN = this.held.has(UP) && this.moving(10) < 0.4 && this.log.length >= 10 ? this.stuckN + 1 : 0;
    if (this.stuckN >= 10) { this.stuckN = 0; this.backN = 8; this.backSide = this.backSide === LEFT ? RIGHT : LEFT; return [DOWN, this.backSide]; }
    const s = smp.s, car = smp.car ?? ({ cx: s.width / 2, top: this.w.top } as CarSeen), want = o.want ?? ((c: string) => this.isRoad(c));
    const top = Math.min(car.top, s.height - 2), hz = Math.min(this.w.horizon, top - 20);
    const rows = [0.12, 0.3, 0.55].map((f) => top - f * (top - hz));
    let aim = 0, wsum = 0, ahead = 0;
    for (const [k, y] of rows.entries()) {
      const sp = this.spans(s, y, want);
      if (!sp.length) continue;
      const ref = o.side ? car.cx + o.side * s.width : car.cx;
      const best = sp.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - ref) - Math.abs((b[0] + b[1]) / 2 - ref))[0];
      const wt = [1, 1.5, 1][k];
      aim += wt * ((best[0] + best[1]) / 2 + (o.offset ?? 0) * (best[1] - best[0])); wsum += wt;
      if (best[0] <= car.cx && best[1] >= car.cx) ahead = k + 1;
    }
    let x = wsum ? aim / wsum : car.cx;
    if (o.target !== undefined) x = o.target;
    const err = (x - car.cx) / s.width, keys: string[] = [];
    if (err < -0.025) keys.push(LEFT); else if (err > 0.025) keys.push(RIGHT);
    const v = this.speed(), cap = o.cap ?? Infinity;
    if (v > cap) { if (v > cap * 1.4) keys.push(DOWN); }
    else if (ahead >= 2 || v < 4 || Math.abs(err) < 0.08 || o.target !== undefined) keys.push(UP);
    else if (ahead === 0 && v > 9 && Math.abs(err) > 0.15) keys.push(DOWN);
    return keys;
  }
  /** Drive by a policy for at most `seconds` of game time; `look` may stop it (return true). */
  run(seconds: number, policy: (s: Sample, d: Drive) => string[], look?: (s: Sample, d: Drive) => boolean | void, every = 2): Sample {
    const end = this.p.seconds + seconds - 1e-6, t0 = performance.now();
    let smp = this.last ?? this.look(), i = 0;
    while (this.p.seconds < end) {
      if (performance.now() - t0 > 60000) throw new OutOfTime(`a drive ran past its 60 s safety cap at ${r1(this.p.seconds)} s of game time`);
      if (i++ % every === 0) this.keys(policy(smp, this));
      smp = this.tick();
      if (look && look(smp, this)) break;
    }
    return smp;
  }
  /** Coast or brake to a stop (no keys once slow). */
  stop(maxS = 6): boolean {
    let still = 0;
    this.run(maxS, (smp, d) => (d.speed() > 1.5 ? [DOWN] : []), (smp, d) => { still = Math.abs(d.speed(3)) < 0.15 ? still + 1 : 0; return still >= 6; }, 1);
    this.keys([]);
    return still >= 6;
  }
}

// ------------------------------------------------------------------ shared plays

interface Countdown { seen: string[]; order: string; moved: string; car3d: boolean; goAt?: number; texts: string; player: Player }
interface Setup { w?: World; why?: string; go: Player; held: string[] }
interface RaceLog {
  d?: Drive; why: string; samples: Sample[]; lap2?: Player; lap2Text?: string; early: string[]; finish?: Player; finishSample?: Sample; beforeFinish?: Sample; preGap?: Player; preGapSample?: Sample; gapItem?: number;
  gaps: { t: number; kind: string; why: string; at?: Player; road?: boolean }[]; cone?: { why: string; ok?: boolean | null; at?: Player }; cones: Set<number>; coneColor?: string; corners: { left: number; right: number; turns: string[] };
  lap1End?: number; topSpeed: number; plateau?: { v: number; t: number; at?: Player }; laps: number[]; hudTop?: number;
}

export default (c: Checks): void => {
  // ---- A: Enter pressed, Up held through the countdown, stopped at the first frame that shows Go
  let cd: Countdown | undefined;
  const countdown = (): Countdown => {
    if (cd) return cd;
    const p = c.open();
    p.wait(0.5);
    p.tap('Enter');
    p.keyDown(UP);
    const seen: string[] = [];
    let first: Seen | undefined, last: Seen | undefined, car3d = false, goAt: number | undefined;
    p.watch(15, (s) => {
      const tok = countdownToken(s);
      if (tok && seen[seen.length - 1] !== tok) seen.push(tok);
      if (tok === 'Go') { goAt = p.seconds; return false; }
      if (tok && !first && p.seconds > 0) first = s;
      if (tok) { last = s; if (solidsOf(s).length > 3) car3d = true; }
      return true;
    });
    let moved = '';
    if (first && last) {
      const m = last.moved(first).filter((x) => x.item.depth !== undefined && x.item.color !== 'transparent' && (Math.abs(x.dx) > 3 || Math.abs(x.dy) > 3));
      if (m.length) moved = `${m.length} drawn things moved during the countdown (most: ${m.sort((a, b) => Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy)).slice(0, 3).map((x) => `${x.item.color} ${Math.round(x.dx)},${Math.round(x.dy)} px`).join('; ')})`;
    }
    cd = { seen, order: seen.join(' '), moved, car3d, goAt, texts: flat(p.screen()), player: p };
    return cd;
  };

  // ---- B: from Go: the car, the road colour, the camera's pitch and fov
  let su: Setup | undefined;
  const setup = (): Setup => {
    if (su) return su;
    const k = countdown();
    su = { go: k.player.fork(), held: [UP] };
    if (k.goAt === undefined) { su.why = `no Go after Enter (countdown seen: ${k.order || 'none'}; screen: ${k.texts})`; return su; }
    const p = k.player.fork();
    const a = p.screen();
    p.wait(1.2);
    const b = p.screen();
    const st = stayers(a, b), moved = b.moved(a).filter((m) => m.item.depth !== undefined && Math.hypot(m.dx, m.dy) > 4).length;
    if (!st.length || moved < 3) { su.why = `after Go and 1.2 s holding Up nothing on the screen stays put while the view moves (things that moved: ${moved}; screen: ${flat(b)})`; return su; }
    // Of those, the one that also stays put while the view turns (another car keeping pace does not).
    const q = k.player.fork();
    q.wait(1.2);
    const qa = q.screen();
    q.keyDown(LEFT);
    q.wait(0.5);
    const turned = stayers(qa, q.screen()).map((i) => i.id);
    q.dispose();
    const both = st.filter((i) => turned.includes(i.id)), pool = both.length ? both : st;
    const carI = pool.sort((x, y) => x.w * x.h - y.w * y.h)[pool.length - 1];
    const car0 = carView(carI);
    // The road: the commonest colour straight ahead of the car and just behind it.
    const n = new Map<string, number>();
    for (let y = car0.top - 4; y > car0.top - b.height * 0.25 && y > 0; y -= 6) { const col = b.colorAt(car0.cx, y); n.set(col, (n.get(col) ?? 0) + 1); }
    for (const dx of [-0.3, 0, 0.3]) { const col = b.colorAt(car0.cx + dx * car0.w, Math.min(b.height - 1, car0.bottom + 6)); n.set(col, (n.get(col) ?? 0) + 2); }
    n.delete(car0.color);
    const road = [...n].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (!road) { su.why = 'no ground seen around the car'; return su; }
    // The far end of the road straight ahead (where it meets the sky or a wall).
    let horizon = 0;
    for (let y = car0.top - 4; y > 0; y -= 4) { if (colorDistance(b.colorAt(car0.cx, y), road) > 28) { horizon = y; break; } }
    const f0 = focal(b, FOV);
    const w: World = { car: { id: car0.id, color: car0.color, cx: car0.cx, cy: car0.cy, w: car0.w, h: car0.h, depth: car0.depth, size: worldSize(b, carI, f0) }, road, fov: FOV, pitch: 0.4, horizon: Math.max(0, horizon), top: car0.top };
    // The eye's field of view: driving straight, still things all move by one shift in front of the eye only
    // when their directions are worked out with the right one (fov the game gave its eye; Kiln's default is 55).
    {
      const q2 = k.player.fork(), looks: Seen[] = [];
      q2.wait(0.3);
      for (let i = 0; i < 16; i++) { q2.wait(DT); looks.push(q2.screen()); }
      q2.dispose();
      const inFrame = (x: Seen, i: It): boolean => i.w < x.width * 0.4 && i.h < x.height * 0.4 && i.x > 0 && i.y > 0 && i.x + i.w < x.width && i.y + i.h < x.height;
      let best = { fov: FOV, r: Infinity };
      for (let fov = 30; fov <= 100; fov += 2.5) {
        const rs: number[] = [];
        for (let k2 = 0; k2 + 4 < looks.length; k2 += 2) {
          const a0 = looks[k2], b0 = looks[k2 + 4], f = focal(a0, fov);
          const was = new Map(solidsOf(a0).filter((i) => i.id !== car0.id && inFrame(a0, i)).map((i) => [i.id, i]));
          const pr = solidsOf(b0).filter((i) => was.has(i.id) && inFrame(b0, i)).map((i) => [point(a0, was.get(i.id)!, f), point(b0, i, f)]);
          if (pr.length < 4) continue;
          const t = [0, 1, 2].map((cc) => pr.reduce((u, [a, b2]) => u + b2[cc] - a[cc], 0) / pr.length);
          if (Math.hypot(...t) < 0.2) continue;
          const r = pr.map(([a, b2]) => Math.hypot(b2[0] - a[0] - t[0], b2[1] - a[1] - t[1], b2[2] - a[2] - t[2])).sort((x, y) => x - y);
          rs.push(r[r.length >> 1] / Math.hypot(...t));
        }
        if (rs.length >= 2) { const m = rs.reduce((u, v) => u + v, 0) / rs.length; if (m < best.r) best = { fov, r: m }; }
      }
      w.fov = best.fov;
      w.car.size = worldSize(b, carI, focal(b, w.fov));
    }
    // Pitch from a short drive: on flat road the view moves along its own forward-and-down line.
    const d = new Drive(k.player.fork(), w);
    d.held.add(UP);
    const looks: Seen[] = [];
    d.run(1.6, (smp, dr) => dr.steer(smp), (smp) => { looks.push(smp.s); });
    const pit: number[] = [];
    for (let i = 4; i + 4 < looks.length; i += 2) {
      const mo = motion(looks[i], looks[i + 4], focal(b, w.fov), new Set([car0.id]));
      if (mo.ok && Math.hypot(...mo.t) > 0.3) pit.push(Math.atan2(-mo.t[1], mo.t[2]));
    }
    pit.sort((x, y) => x - y);
    if (pit.length) w.pitch = pit[pit.length >> 1];
    if (d.ks.length) w.k = d.ks.slice().sort((x, y) => x - y)[d.ks.length >> 1];
    d.p.dispose();
    su.w = w;
    return su;
  };
  const goDrive = (): Drive | string => {
    const s = setup();
    if (!s.w) return s.why!;
    const d = new Drive(s.go.fork(), s.w);
    d.held = new Set(s.held);
    d.look();
    return d;
  };

  // ---- C: the race: three laps by the road-following driver, knocking the first cone on the way
  let race: RaceLog | undefined;
  const runRace = (): RaceLog => {
    if (race) return race;
    const R: RaceLog = { why: '', early: [], samples: [], gaps: [], cones: new Set(), corners: { left: 0, right: 0, turns: [] }, topSpeed: 0, laps: [] };
    race = R;
    const d0 = goDrive();
    if (typeof d0 === 'string') { R.why = d0; return R; }
    const d = d0;
    R.d = d;
    const w = d.w;
    let lap = 1, hudLap: number | undefined, lastLapT = d.p.seconds, coneTarget: number | undefined, coneState = 'look', coneHitAt = 0, coneSig: { ref: number[]; dist: number[]; near: number[] } | undefined;
    let lastPsi = 0, turnAcc = 0, turnStart = 0, quiet = 0;
    let gapOpen: { t: number; top: number; low: number; odd: string; item?: number; itemRoad?: boolean; pre?: Player; preS?: Sample; v: number; level: number } | undefined;
    const flatH: number[] = [], underN = new Map<string, number>();
    let base = 0;
    const history: { t: number; p?: Player; s: Sample }[] = [];
    const smallCands = new Map<number, { color: string; road: boolean }>();
    const sig = (s: Seen, id: number, refs?: number[]): { ref: number[]; dist: number[]; near: number[] } | undefined => {
      const f = focal(s, w.fov), all = solidsOf(s), me = all.find((i) => i.id === id);
      if (!me) return undefined;
      const pc = point(s, me, f);
      const ok2 = (i: It): boolean => i.w < s.width * 0.25 && i.h < s.height * 0.25 && i.x >= 0 && i.x + i.w <= s.width && i.y >= 0 && i.y + i.h <= s.height;
      const others = all.filter((i) => i.id !== id && i.id !== w.car.id && ok2(i));
      const pick = refs ? refs.map((r) => others.find((i) => i.id === r)).filter((i): i is It => !!i) : others.map((i) => ({ i, d: Math.hypot(...point(s, i, f).map((v, k) => v - pc[k])) })).slice(0, 30).sort((a, b) => a.d - b.d).slice(0, 8).map((x) => x.i);
      return { ref: pick.map((i) => i.id), dist: pick.map((i) => Math.hypot(...point(s, i, f).map((v, k) => v - pc[k]))), near: [me.depth!] };
    };
    const t0 = d.p.seconds;
    hudLap = hud(d.p.screen()).lap;
    let stopCone = 0, coneMoved = 0, reHit = 0, reStill = 0, blind = 0, coneSig0: { ref: number[]; dist: number[]; near: number[] } | undefined;
    d.run(260, (smp, dr) => {
      // Aim at the first cone ahead on lap 1 until it is knocked.
      if (coneState === 'aim' && coneTarget !== undefined) {
        const it = solidsOf(smp.s).find((i) => i.id === coneTarget);
        if (it) return dr.steer(smp, { target: it.x + it.w / 2 });
      }
      if (coneState === 'stop') return dr.speed() > 1 ? [DOWN] : [];
      return dr.steer(smp);
    }, (smp, dr) => {
      R.samples.push(smp);
      if (R.samples.length > 6000) R.samples.shift();
      const s = smp.s, f = focal(s, w.fov);
      // lap readout
      if (smp.hud.lap !== undefined && smp.hud.lap !== hudLap) {
        hudLap = smp.hud.lap;
        // a lap of driving: the readout changes at least 8 s after the last counted change (or Go)
        if (smp.t - lastLapT >= 8) {
          lap++; lastLapT = smp.t;
          R.laps.push(smp.t);
          if (lap === 2 && !R.lap2) { R.lap2 = dr.p.fork(); R.lap2Text = smp.hud.lines.find((l) => /\blap\b/i.test(l)); R.lap1End = R.samples.length; }
        } else R.early.push(`"${smp.hud.lines.find((l) => /\blap\b/i.test(l))}" ${r1(smp.t - t0)} s after Go`);
      }
      if (smp.ok && R.samples.length >= 5) { const v5 = R.samples.slice(-5).map((q) => q.fwd).sort((a, b) => a - b)[2]; R.topSpeed = Math.max(R.topSpeed, v5); }
      if (smp.hud.speed !== undefined) R.hudTop = Math.max(R.hudTop ?? 0, smp.hud.speed);
      // turns (lap 1): runs of turning the same way, at least 35 degrees each
      if (lap === 1 && smp.ok) {
        const dpsi = smp.psi - lastPsi;
        lastPsi = smp.psi;
        quiet = Math.abs(dpsi) > 0.002 ? 0 : quiet + 1;
        if (Math.abs(turnAcc) > 0 && ((Math.sign(dpsi) !== Math.sign(turnAcc) && Math.abs(dpsi) > 0.002) || quiet >= 8)) {
          if (Math.abs(turnAcc) * 57.3 >= 35) { if (turnAcc > 0) R.corners.left++; else R.corners.right++; R.corners.turns.push(`${turnAcc > 0 ? 'L' : 'R'}${Math.round(turnAcc * 57.3)}@${r1(turnStart - t0)}s`); }
          turnAcc = 0; turnStart = smp.t;
        }
        if (Math.abs(dpsi) > 0.002) { if (turnAcc === 0) turnStart = smp.t; turnAcc += dpsi; }
        // small things standing on the road: cone candidates
        for (const i of solidsOf(s)) {
          if (i.id === w.car.id || !small(s, i) || smallCands.has(i.id) || i.depth! > 45) continue;
          const sz = worldSize(s, i, f);
          if (sz > w.car.size * 0.75 || sz < w.car.size * 0.08) continue;
          const below = s.colorAt(i.x + i.w / 2, Math.min(s.height - 1, i.y + i.h + 3));
          if (i.kind === 'tile') continue;
          smallCands.set(i.id, { color: i.color, road: d.isRoad(below) });
        }
      }
      // the cone: pick the nearest candidate ahead on the road, aim, see it knocked, stop, watch it rest
      if (lap === 1 && coneState === 'look' && smp.t - t0 > 1) {
        const ahead = solidsOf(s).filter((i) => smallCands.get(i.id)?.road && i.depth! < 22 && i.depth! > w.car.depth + 2 && Math.abs(i.x + i.w / 2 - s.width / 2) < s.width * 0.3)
          .sort((a, b) => a.depth! - b.depth!);
        if (ahead.length) { coneTarget = ahead[0].id; coneState = 'aim'; coneHitAt = smp.t; R.coneColor = ahead[0].color; coneSig0 = sig(s, coneTarget); }
      }
      if (coneState === 'aim' && coneTarget !== undefined) {
        const prev = R.samples[R.samples.length - 2]?.s, it = solidsOf(s).find((i) => i.id === coneTarget), was = prev && solidsOf(prev).find((i) => i.id === coneTarget);
        // knocked: it no longer moves like the still things around it (its distance changes otherwise than the view's motion says)
        // knocked: next to the car's front, it moves against the still things around it
        const mv = prev ? relMove(prev, smp, coneTarget, f) : undefined;
        if (it && mv !== undefined && it.depth! - w.car.depth < w.car.size * 1.5) coneMoved += mv > 0.08 ? mv : 0; else if (it && it.depth! - w.car.depth >= w.car.size * 1.5) coneMoved = 0;
        if (it && was && coneMoved > 0.5) {
          const shape = Math.abs(it.w / it.h - was.w / was.h) > 0.25;
          coneState = 'stop'; coneHitAt = smp.t;
          R.cone = { why: `drove into a ${it.color} cone at ${r1(Math.max(...R.samples.slice(-8).map((q) => q.fwd)))} units/s, ${r1(smp.t - t0)} s after Go: it gave way (moved ${r1(coneMoved)} units against the still things around it)${shape ? ' and turned over' : ''}` };
        }
        if (smp.t - coneHitAt > 5) { coneState = 'gaveup'; R.cone = { why: `aimed at a small ${R.coneColor} thing on the road for 5 s without knocking it`, ok: false }; }
      }
      if (coneState === 'stop') {
        // stopped: watch the cone until it lies still on the screen (the view is still too)
        const prev = R.samples[R.samples.length - 2]?.s, it = solidsOf(s).find((i) => i.id === coneTarget), was = prev && solidsOf(prev).find((i) => i.id === coneTarget);
        const viewStill = Math.abs(dr.speed(3)) < 0.1;
        if (it && was && viewStill && Math.abs(it.x - was.x) < 0.3 && Math.abs(it.y - was.y) < 0.3 && Math.abs(it.w - was.w) < 0.3) stopCone++; else stopCone = 0;
        const movedAfter = it && R.cone && smp.t - coneHitAt > 0.2;
        if (stopCone >= 8 && movedAfter) {
          coneSig = sig(s, coneTarget!);
          // how far it really went: its distances to the still things seen around it before it was hit
          const was0 = coneSig0, now0 = was0 && sig(s, coneTarget!, was0.ref);
          if (was0 && now0 && now0.ref.length >= 3) {
            const dd = now0.ref.map((r, i) => Math.abs(now0.dist[i] - was0.dist[was0.ref.indexOf(r)])).sort((a, b) => a - b), med = dd[dd.length >> 1];
            if (med < 0.4) { R.cone!.why += `; but when all was still it lay where it stood before (its distance to ${now0.ref.length} still things around it changed by ${r1(med)} units)`; R.cone!.ok = false; R.cone!.at = dr.p.fork(); coneState = 'still'; return false; }
            R.cone!.why += `; it ended ${r1(med)} units from where it stood`;
          }
          R.cone!.why += `; it came to rest ${r1(smp.t - coneHitAt)} s later, ${coneSig?.ref.length ?? 0} still things around it noted`;
          R.cone!.at = dr.p.fork();
          coneState = 'rested';
        } else if (!it && viewStill && smp.t - coneHitAt > 1) { coneState = 'lost'; R.cone!.why += '; then it was out of sight while the car stood still'; }
        else if (smp.t - coneHitAt > 8) { coneState = 'lost'; R.cone!.why += '; it was still moving 8 s later'; }
      }
      // after it rested: if a car shoves it again where it can be seen, note its new resting place instead
      if (coneState === 'rested' && R.cone && R.cone.ok === undefined) {
        const prevS = R.samples[R.samples.length - 2]?.s, mv = prevS ? relMove(prevS, smp, coneTarget!, f) : undefined;
        const it = solidsOf(s).find((i) => i.id === coneTarget);
        if (it && it.depth! < 20 && mv === undefined) blind++;
        if (mv !== undefined && mv > 0.15 && it && it.depth! < 30) { reHit++; reStill = 0; }
        else if (reHit && mv !== undefined && mv < 0.03) {
          if (++reStill >= 10) { const n2 = sig(s, coneTarget!); if (n2 && n2.ref.length >= 3) { coneSig = n2; R.cone.why += `; knocked again ${r1(smp.t - t0)} s after Go (seen), and rested again`; } reHit = 0; reStill = 0; }
        }
      }
      if (coneState === 'rested' && lap === 2 && coneSig && R.cone && R.cone.ok === undefined && !reHit) {
        const now = sig(s, coneTarget!, coneSig.ref);
        if (now && now.ref.length >= 3 && now.near[0] < 30) {
          const diffs = now.ref.map((r, i) => Math.abs(now.dist[i] - coneSig!.dist[coneSig!.ref.indexOf(r)]));
          const med = diffs.sort((a, b) => a - b)[diffs.length >> 1];
          R.cone.ok = med < 0.6 ? true : blind > 5 ? null : false;
          if (R.cone.ok === null) R.cone.why += `; it was near the car in ${blind} looks where its motion could not be measured (a car may have knocked it again unseen)`;
          R.cone.why += `; a lap later (lap 2, ${r1(smp.t - t0)} s) it was seen again ${r1(now.near[0])} away: its distance to ${now.ref.length} still things around it differs by ${r1(med)} units (median)`;
          R.cone.at = dr.p.fork();
        }
      }
      // the ramp and the gap: the view rises above the road's level (the car leaves the ground), then
      // either comes back down to that level and drives on (cleared), or sinks below it and jumps (fell, put back)
      history.push({ t: smp.t, s: smp });
      if (history.length > 80) history.shift();
      if (R.samples.length % 10 === 0) history[history.length - 1].p = dr.p.fork();
      for (const hh of history.slice(0, -60)) if (hh.p) { hh.p.dispose(); hh.p = undefined; }
      if (smp.under && smp.ok && smp.fwd > 2 && Math.abs(smp.up) < 0.5) { underN.set(smp.under, (underN.get(smp.under) ?? 0) + 1); }
      if (smp.jump) { dr.h = base; }
      else if (!gapOpen && smp.ok && Math.abs(smp.up) < 0.6) { flatH.push(dr.h); if (flatH.length > 40) flatH.shift(); base = flatH.slice().sort((x, y) => x - y)[flatH.length >> 1]; }
      const rise = dr.h - base;
      if (!gapOpen && flatH.length >= 20 && rise > 0.35 && smp.fwd > 1) {
        const pre = history.slice().reverse().find((hh) => hh.p && smp.t - hh.t > 2.2);
        const back = R.samples[R.samples.length - 6];
        gapOpen = { t: smp.t, top: rise, low: rise, odd: '', item: undefined, pre: pre?.p?.fork(), preS: pre?.s, v: smp.fwd, level: 0 };
      }
      if (gapOpen) {
        const g = gapOpen;
        g.top = Math.max(g.top, rise); g.low = Math.min(g.low, rise); g.v = Math.max(g.v, smp.fwd);
        if (smp.under && !d.isRoad(smp.under) && !g.odd.includes(smp.under)) g.odd += (g.odd ? ',' : '') + smp.under;
        if (smp.car && rise > 0.2 && (g.item === undefined || g.itemRoad)) {
          const it = smp.s.at(smp.car.cx, Math.min(smp.s.height - 1, smp.car.bottom + 6));
          if (it && it.w < smp.s.width * 0.8) { g.item = it.id; g.itemRoad = d.isRoad(it.color); }
        }
        const keepPre = (): void => { if (!R.preGap && g.pre) { R.preGap = g.pre; R.preGapSample = g.preS; R.gapItem = g.item; } else g.pre?.dispose(); };
        g.level = Math.abs(rise) < 0.25 && smp.t - g.t > 0.2 ? g.level + 1 : 0;
        if (smp.jump) {
          R.gaps.push({ t: g.t, kind: 'reset', why: `at ${r1(g.v)} units/s the view rose ${r1(g.top)} units, sank ${r1(-g.low)} below the road and then jumped` });
          keepPre(); gapOpen = undefined;
        } else if (g.level >= 6 && g.low > -0.6) {
          // back at the road's level: watch 1.5 s more for a jump back (a car put back) and that it goes on
          const later = dr.p.fork(); let jumped = false;
          const ld = new Drive(later, w); ld.held = new Set(dr.held); ld.last = smp; ld.h = dr.h;
          ld.run(1.5, (x, q) => q.steer(x), (x) => { if (x.jump) { jumped = true; return true; } });
          const v = ld.speed(6), under = ld.last?.under, onGround = !!under && (d.isRoad(under) || (underN.get(under) ?? 0) >= 40);
          R.gaps.push({ t: g.t, kind: jumped ? 'reset' : 'over', why: `at ${r1(g.v)} units/s the view rose ${r1(g.top)} units above the road (the car off the ground; under it: ${g.odd || 'road'}) and came back to the road's level ${r1(smp.t - g.t)} s later${jumped ? ', then the view jumped' : `, still going 1.5 s later (${r1(v)} units/s, on ${under && d.isRoad(under) ? 'road' : `${under}${onGround ? ', the ground beside the road' : ''}`})`}`, at: jumped ? undefined : later, road: onGround });
          if (jumped) later.dispose();
          keepPre(); gapOpen = undefined;
        } else if (smp.t - g.t > 6) { R.gaps.push({ t: g.t, kind: 'stuck', why: `the view rose ${r1(g.top)} units and was not back at the road's level 6 s later` }); keepPre(); gapOpen = undefined; }
      }
      // top-speed plateau: 0.8 s of holding Up on a straight with the speed within 6% of its mean; the fastest such
      if (R.samples.length > 16) {
        const last = R.samples.slice(-16);
        if (last.every((q) => q.ok && q.keys.includes(UP) && Math.abs(q.yaw) < 0.12)) {
          const v = last.map((q) => q.fwd), m = v.reduce((a, b) => a + b, 0) / v.length;
          if (m > 2 && v.every((x) => Math.abs(x - m) < m * 0.06) && (!R.plateau || m > R.plateau.v * 1.02)) { R.plateau?.at?.dispose(); R.plateau = { v: m, t: smp.t - t0, at: dr.p.fork() }; }
        }
      }
      if (lap === 1 && smp.t - t0 > 75) { R.why = `the driver did not complete a lap in 75 s of game time`; return true; }
      if (R.laps.length && smp.t - t0 > (R.laps[0] - t0) * 3.5 + 20) { R.why = `the driver did not finish within 3.5 times its first lap (${r1(R.laps[0] - t0)} s) and 20 s more`; return true; }
      if (smp.hud.lines.some((l) => /finish/i.test(l))) { R.finish = dr.p.fork(); R.finishSample = smp; R.beforeFinish = R.samples[R.samples.length - 2]; return true; }
      return false;
    });
    for (const hh of history) hh.p?.dispose();
    R.cones = new Set([...smallCands].filter(([, v]) => v.color === R.coneColor).map(([k]) => k));
    if (!R.finish) R.why = `${R.why || 'the driver did not finish'} (${r1(d.p.seconds - t0)} s of game time; lap readout reached ${lap}; screen: ${flat(d.p.screen())})`;
    return R;
  };

  // ------------------------------------------------------------------ rows

  c.row(1, (p) => {
    p.wait(0.5);
    const s = p.screen(), started = p.started();
    if (started.length) return p.fail(`starting showed: ${started.slice(0, 3).join(' / ')}`);
    const press = s.text(/press\s*enter/i);
    if (!press) return p.fail(`no "Press Enter" on the opening screen: ${flat(s)}`);
    const title = s.texts().filter((t) => t !== press && /[a-z]{3}/i.test(t.text!) && !/press\s*enter/i.test(t.text!));
    return title.length ? p.pass(`opening screen shows "${one(title[0].text!)}" and "${one(press.text!)}"; nothing printed on start`) : p.fail(`only "${one(press.text!)}" on the opening screen, no title: ${flat(s)}`);
  });

  c.row(2, () => {
    const k = countdown(), p = k.player.fork();
    const want = ['3', '2', '1', 'Go'];
    const inOrder = want.every((x, i) => k.seen.indexOf(x) >= 0 && (i === 0 || k.seen.indexOf(x) > k.seen.indexOf(want[i - 1])));
    if (!inOrder) return p.fail(`after Enter with Up held the countdown read "${k.order || 'nothing'}" (wanted 3 2 1 Go); screen: ${k.texts}`);
    if (p.screen().mode !== '3d' || !k.car3d) return p.fail('the countdown is not shown over a 3D view');
    const su0 = setup();
    if (!su0.w) return p.fail(`countdown 3 2 1 Go seen, but ${su0.why}`);
    if (k.moved) return p.fail(`countdown 3 2 1 Go, but with Up held ${k.moved}`);
    return p.pass(`countdown ${k.order} over the 3D view with the car in it; with Up held nothing drawn moved before Go`);
  });

  c.row(3, () => {
    const R = runRace(), d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    // the readouts while driving after Go
    const s0 = d.run(1.0, (smp, dr) => dr.steer(smp));


    const h0 = s0.hud, before = d.log[0]?.hud;
    const s1 = d.run(1.0, (smp, dr) => dr.steer(smp));
    const h1 = s1.hud;
    const miss: string[] = [];
    if (!(h1.lap === 1 && h1.of === 3)) miss.push('no "Lap 1/3"');
    if (h0.time === undefined || h1.time === undefined || !(h1.time - h0.time > 0.7 && h1.time - h0.time < 1.3)) miss.push(`no running time with tenths (read ${h0.time} then ${h1.time} one second later)`);
    if (h1.place === undefined) miss.push('no place (1st/2nd)');
    if (h1.speed === undefined || !(h1.speed > 0) || (before?.speed !== undefined && !(h1.speed > before.speed))) miss.push(`no speed that rises while driving (read ${before?.speed} then ${h1.speed})`);
    // the camera follows: the car stays put on the screen while the view moves
    const cars = d.log.filter((x) => x.car), drift = cars.length ? Math.max(...cars.map((x) => Math.abs(x.car!.cx - d.w.car.cx) / d.p.screen().width)) : 1;
    if (drift > 0.2) miss.push(`the car wanders ${Math.round(drift * 100)}% of the screen's width from where it was (camera does not follow)`);
    if (miss.length) return d.p.fail(`${miss.join('; ')}. Screen: ${flat(s1.s)}`);
    if (!R.plateau) return d.p.fail(`readouts fine, but holding Up on a straight the speed never levelled off for 0.8 s in the race (fastest ${r1(R.topSpeed)} units/s)`);
    const pl = R.plateau, at = pl.at!.fork();
    return at.pass(`Lap 1/3, time ${r1(h1.time!)}, place ${h1.place === 1 ? '1st' : '2nd'}, speed ${h1.speed} shown; the car stays in place as the view moves; holding Up the speed levelled at ${r1(pl.v)} units/s ${r1(pl.t)} s after Go (fastest seen in the race ${r1(R.topSpeed)})`);
  });

  c.row(4, () => {
    const d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    d.run(2.0, (smp, dr) => dr.steer(smp));
    const v0 = d.speed();
    if (v0 < 3) return d.p.fail(`after 2 s of driving the view moved only ${r1(v0)} units/s`);
    d.keys([]);
    const t0 = d.p.seconds;
    let still = 0, stopAt: number | undefined, hard = false, prev = v0;
    d.run(9, () => [], (smp, dr) => {
      const v = dr.speed(2);
      if (prev - v > Math.max(2, prev * 0.5)) hard = true;
      prev = v;
      still = Math.abs(dr.speed(3)) < 0.1 && dr.moving(3) < 0.15 ? still + 1 : 0;
      if (still >= 8) { stopAt = smp.t - 8 * DT; return true; }
    }, 1);
    const h = d.p.screen();
    const sp = hud(h).speed;
    if (stopAt === undefined) return d.p.fail(`released every key at ${r1(v0)} units/s; 9 s later the view still moved ${r1(d.moving())} units/s (speed readout ${sp})`);
    const took = stopAt - t0;
    if (took > 6) return d.p.fail(`released every key at ${r1(v0)} units/s; it took ${r1(took)} s to stop`);
    if (sp !== undefined && sp > 0.5) return d.p.fail(`the view stopped ${r1(took)} s after letting go, but the speed readout says ${sp}`);
    return d.p.pass(`released every key at ${r1(v0)} units/s; the view slowed and stood still ${r1(took)} s later${hard ? ' (one sharp slowdown on the way)' : ''}; speed readout ${sp ?? 'not read'}`);
  });

  c.row(5, () => {
    const d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    d.keys([]);
    if (!d.stop(5)) return d.p.fail(`after letting go of Up at Go the car did not come to rest in 5 s (${r1(d.speed())} units/s)`);
    const psi0 = d.psi;
    d.run(1.0, () => [LEFT]);
    const restTurn = (d.psi - psi0) * 57.3, restMove = d.moving(6);
    d.keys([]);
    if (Math.abs(restTurn) > 3 || restMove > 0.3) return d.p.fail(`at rest, holding Left turned the view ${r1(restTurn)} degrees and moved it ${r1(restMove)} units/s`);
    const a = d.psi;
    let drift = 0;
    const watchCar = (smp: Sample): void => { if (smp.car) drift = Math.max(drift, Math.abs(smp.car.cx - d.w.car.cx) / smp.s.width); };
    d.run(1.0, () => [UP], watchCar);
    const b0 = d.psi;
    d.run(1.0, () => [UP, LEFT], watchCar);
    const left = (d.psi - b0) * 57.3;
    const b1 = d.psi;
    d.run(1.4, () => [UP, RIGHT], watchCar);
    const right = (d.psi - b1) * 57.3;
    void a;
    const why = `at rest Left turned it ${r1(restTurn)} degrees; driving, Up+Left turned the view ${r1(left)} degrees (left is +), Up+Right ${r1(right)} degrees; the car stayed within ${Math.round(drift * 100)}% of the screen width of its place`;
    if (left < 10) return d.p.fail(`${why}: Left does not turn the moving car left`);
    if (right > -10) return d.p.fail(`${why}: Right does not turn the moving car right`);
    if (drift > 0.2) return d.p.fail(`${why}: the camera does not turn with the car`);
    return d.p.pass(why);
  });

  c.row(6, () => {
    const d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    d.keys([]);
    if (!d.stop(5)) return d.p.fail(`after letting go of Up at Go the car did not come to rest in 5 s`);
    const x0 = d.x, z0 = d.z, psi0 = d.psi;
    d.run(2.5, () => [DOWN]);
    const along = (d.x - x0) * Math.cos(psi0) + (d.z - z0) * Math.sin(psi0), turn = (d.psi - psi0) * 57.3;
    const why = `holding Down from rest for 2.5 s moved the view ${r1(along)} units along the way the car faces (turned ${r1(turn)} degrees)`;
    return along < -1 && Math.abs(turn) < 45 ? d.p.pass(why) : d.p.fail(why);
  });

  c.row(7, () => {
    const R = runRace(), d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    const top = R.plateau?.v ?? R.topSpeed;
    // Get going on the road, then turn toward the side away from the other car and drive straight on.
    d.run(1.5, (smp, dr) => dr.steer(smp));
    const s = d.p.screen(), others = solidsOf(s).filter((i) => i.id !== d.w.car.id && Math.abs(i.depth! - d.w.car.depth) < 6 && worldSize(s, i, focal(s, d.w.fov)) > d.w.car.size * 0.6 && i.kind !== 'tile');
    const side = others.length && others[0].x + others[0].w / 2 < s.width / 2 ? RIGHT : LEFT;
    const psi0 = d.psi;
    d.run(1.5, () => [UP, side], (smp, dr) => Math.abs(dr.psi - psi0) > 0.6);
    let hitAt: number | undefined, vBefore = 0, dirBefore = 0, wallC: string | undefined, how = '';
    const path: Sample[] = [], grounds = new Set<string>();
    d.run(6, () => [UP], (smp, dr) => {
      path.push(smp);
      if (smp.under) grounds.add(smp.under);
      const front = smp.car ? smp.s.colorAt(smp.car.cx, smp.car.top - Math.max(4, smp.car.h * 0.15)) : undefined;
      if (front && !grounds.has(front) && !dr.isRoad(front) && front !== smp.s.background) wallC = front;
      const n = path.length;
      if (n > 10 && wallC) {
        const a = path.slice(n - 10, n - 5).filter((q) => q.ok), va = a.reduce((u, q) => u + Math.hypot(q.fwd, q.lat), 0) / (a.length || 1);
        const vb = path.slice(n - 2).filter((q) => q.ok).reduce((u, q, _, l) => u + q.fwd / l.length, 0);
        const turned = Math.abs(path[n - 1].psi - path[n - 5].psi) * 57.3;
        // touched: slowed sharply, or turned with no steering key held
        if (va > Math.max(2.5, top * 0.2) && (vb < va * 0.6 || turned > 6)) {
          hitAt = smp.t; vBefore = va; how = vb < va * 0.6 ? 'slowed sharply' : `turned ${r1(turned)} degrees with only Up held`;
          dirBefore = Math.atan2(path[n - 6].z - path[n - 10].z, path[n - 6].x - path[n - 10].x);
          return true;
        }
      }
    });
    if (hitAt === undefined) return d.p.fail(`drove straight toward the ${side === LEFT ? 'left' : 'right'} side for 6 s without meeting anything that slowed or turned the car (${r1(d.speed())} units/s; screen: ${flat(d.p.screen())})`);
    // Up held a moment more: slowed, turned aside, never hidden behind the wall
    let hidden = 0;
    const after: Sample[] = [];
    d.run(1.0, () => [UP], (smp) => {
      after.push(smp);
      if (smp.car && wallC && !d.isRoad(wallC)) { const at = smp.s.colorAt(smp.car.cx, smp.car.cy); if (at === wallC && at !== smp.car.color) hidden++; }
    });
    const ok = after.filter((q) => q.ok), sm = ok.map((q, i) => ok.slice(Math.max(0, i - 2), i + 1).reduce((u, x, _, l) => u + x.fwd / l.length, 0)), vAfter = sm.length ? Math.min(...sm) : 0;
    const p0 = after[0], p1 = after[after.length - 1];
    const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z), dirAfter = Math.atan2(p1.z - p0.z, p1.x - p0.x);
    let turn = Math.abs(dirAfter - dirBefore) * 57.3; if (turn > 180) turn = 360 - turn;
    const turnedView = Math.abs(p1.psi - p0.psi) * 57.3;
    // then drive on along the road
    const x0 = d.x, z0 = d.z;
    d.run(3.5, (smp, dr) => dr.steer(smp));
    const on = Math.hypot(d.x - x0, d.z - z0), vOn = on / 3.5;
    const why = `met the ${wallC} wall at ${r1(vBefore)} units/s (${how}): in the next second its speed fell to ${r1(vAfter)} units/s, moved ${r1(moved)} units at ${r1(turn)} degrees from its way in (view turned ${r1(turnedView)}), hidden behind it in ${hidden} looks; then drove on ${r1(on)} units in 3.5 s (${r1(vOn)} units/s)`;
    if (vAfter > vBefore * 0.85) return d.p.fail(`${why}: not slowed`);
    if (turn < 10 && turnedView < 5 && moved > 0.3) return d.p.fail(`${why}: not turned aside`);
    if (hidden > 2) return d.p.fail(`${why}: the car went behind the wall`);
    if (on < 4 || vOn < 2) return d.p.fail(`${why}: could not drive on`);
    return d.p.pass(why);
  });

  c.row(8, () => {
    const R = runRace(), d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    const road = R.plateau?.v ?? R.topSpeed;
    if (!(road > 2)) return d.p.fail(`no road speed to compare with (${R.why || 'no plateau'})`);
    d.run(1.0, (smp, dr) => dr.steer(smp));
    const s = d.p.screen(), others = solidsOf(s).filter((i) => i.id !== d.w.car.id && Math.abs(i.depth! - d.w.car.depth) < 6 && worldSize(s, i, focal(s, d.w.fov)) > d.w.car.size * 0.6 && i.kind !== 'tile');
    const sideK = others.length && others[0].x + others[0].w / 2 < s.width / 2 ? RIGHT : LEFT, side = sideK === RIGHT ? 1 : -1;
    // the ground beside the road on that side, on a row just ahead of the car
    let rough: string | undefined;
    const car = d.carIn(s);
    if (car) {
      for (const f of [0.1, 0.2, 0.3]) {
        const y = car.top - f * (car.top - d.w.horizon);
        let x = car.cx, was = true;
        for (; x > 0 && x < s.width; x += side * 6) { const col = s.colorAt(x, y); const isR = d.isRoad(col); if (was && !isR) { rough = col; break; } was = isR; }
        if (rough) break;
      }
    }
    if (!rough || rough === s.background) return d.p.fail(`no ground of another colour beside the road on the ${side > 0 ? 'right' : 'left'} (screen: ${flat(s)})`);
    const isRough = (col: string): boolean => colorDistance(col, rough!) < 20;
    // steer onto it and keep on it, holding Up
    let onFor = 0, best = 0;
    const speeds: number[] = [];
    d.run(9, (smp, dr) => dr.steer(smp, { want: isRough, side: side * 0.25 }), (smp, dr) => {
      if (smp.under && isRough(smp.under)) onFor++; else { onFor = 0; speeds.length = 0; }
      if (onFor > 10 && smp.ok) speeds.push(smp.fwd);
      if (speeds.length >= 20) {
        const last = speeds.slice(-20), m = last.reduce((a, b) => a + b, 0) / last.length;
        best = Math.max(best, m);
        if (last.every((v) => Math.abs(v - m) < Math.max(0.3, m * 0.08)) && m > 0.3) return true;
      }
      void dr;
    });
    const last = speeds.slice(-20), m = last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0;
    const why = `on the ${rough} ground beside the road the car held ${r1(m)} units/s for ${r1(last.length * DT)} s with Up held; on the road it levelled at ${r1(road)} (ratio ${r1(m / road * 100)}%)`;
    if (last.length < 20) return d.p.fail(`could not keep the car on the ${rough} ground beside the road for 1 s with Up held (longest run ${r1(onFor * DT)} s)`);
    return m <= road * 0.6 ? d.p.pass(why) : d.p.fail(why);
  });

  c.row(9, () => {
    const R = runRace();
    const p = R.cone?.at?.fork() ?? R.d?.p.fork() ?? c.open();
    if (!R.cone) return p.fail(`the driver saw no small loose thing on the road to aim at on lap 1 (${R.why})`);
    if (R.cone.ok === false && /lay where it stood|without knocking/.test(R.cone.why)) return p.fail(R.cone.why);
    if (R.cone.ok === null) return p.unknown(R.cone.why);
    if (R.cone.ok === undefined) return p.unknown(`${R.cone.why}; a lap later it could not be told where it lay: not seen again near the car with three or more small still things around it whose place it could be measured against`);
    return R.cone.ok ? p.pass(R.cone.why) : p.fail(`${R.cone.why}: it moved`);
  });

  c.row(10, () => {
    const R = runRace();
    const over = R.gaps.find((g) => g.kind === 'over' && g.road);
    if (over) return over.at!.fork().pass(`at full speed: ${over.why}`);
    const p = R.d?.p.fork() ?? c.open();
    if (R.gaps.length) return p.fail(`the gap was met ${R.gaps.length} times at the driver's speed and never cleared: ${R.gaps.map((g) => g.why).join(' / ')}`);
    return p.fail(`in the race (${R.laps.length} laps) the car never met ground that was not road under it, or a gap (${R.why || 'race finished'})`);
  });

  c.row(11, () => {
    const R = runRace();
    if (!R.preGap) return (R.d?.p.fork() ?? c.open()).fail(`no gap met in the race, so none to take slowly (${R.gaps.length} gap events)`);
    const tries: string[] = [];
    const top = R.plateau?.v ?? R.topSpeed;
    for (const frac of [0.3, 0.18, 0.45, 0.1]) {
      const d = new Drive(R.preGap.fork(), R.d!.w);
      d.held = new Set([UP]); d.look();
      d.stop(5);
      const cap = Math.max(1.2, top * frac);
      let gapAt: number | undefined, jumpAt: number | undefined, slowV = 0, top2 = 0;
      const base = d.h;
      d.run(14, (smp, dr) => dr.steer(smp, { cap }), (smp, dr) => {
        if (smp.ok && smp.fwd > slowV) slowV = smp.fwd;
        top2 = Math.max(top2, dr.h - base);
        if (gapAt === undefined && dr.h - base < -0.3) gapAt = smp.t;
        if (smp.jump) { jumpAt = smp.t; return true; }
      });
      if (jumpAt === undefined) { tries.push(`at up to ${r1(cap)} units/s: no jump of the view in 14 s (rose at most ${r1(top2)}, ${gapAt ? 'sank below the road' : 'never sank below the road'})`); d.p.dispose(); continue; }
      d.keys([]);
      // after the jump: standing still, the ramp ahead
      const at = d.p.seconds;
      d.run(1.0, () => []);
      const still = d.moving(10) < 0.25, s = d.p.screen(), car = d.carIn(s);
      const ramp = R.gapItem !== undefined ? solidsOf(s).find((i) => i.id === R.gapItem) : undefined;
      const ahead = !!ramp && !!car && ramp.y + ramp.h <= car.bottom + 2 && ramp.depth! > car.depth;
      const fall = gapAt !== undefined ? r1(jumpAt - gapAt) : '?';
      const why = `taken at up to ${r1(cap)} units/s (fastest ${r1(slowV)}): the view rose ${r1(top2)} units on the ramp, sank below the road and ${fall} s later jumped; then it stood ${still ? 'still' : `moving ${r1(d.moving(10))} units/s`}${ramp ? `, with the ${ramp.color} thing it last drove over before the gap ${ahead ? 'ahead of it' : 'not ahead of it'}` : ''}`;
      void at;
      if (!still) return d.p.fail(why);
      if (ramp && !ahead) return d.p.fail(why);
      const t = +fall;
      if (!isNaN(t) && (t < 0.4 || t > 3)) return d.p.fail(`${why}: not about a second`);
      return d.p.pass(why);
    }
    return R.preGap.fork().fail(`taking the ramp slowly never dropped the car and put it back: ${tries.join('; ')}`);
  });

  c.row(12, () => {
    const R = runRace();
    if (!R.preGap || !R.d) return (R.d?.p.fork() ?? c.open()).fail(`no gap met in the race, so no ramp to watch the other car take (${R.why})`);
    const d = new Drive(R.preGap.fork(), R.d.w);
    d.held = new Set([UP]); d.look();
    // pull over to the right-hand edge of the road and stop there, facing the ramp
    d.run(1.5, (smp, dr) => dr.steer(smp, { offset: 0.35, cap: 6 }));
    d.stop(5);
    d.keys([]);
    const w = d.w, lapT = R.laps.length >= 1 ? R.laps[0] - setup().go.seconds : 60, wait = Math.min(200, lapT * 2.6 + 10);
    const rampIt = R.gapItem !== undefined ? solidsOf(d.p.screen()).find((i) => i.id === R.gapItem) : undefined, rampD = rampIt?.depth ?? 0;
    // other cars: car-sized things that move while the view stands still; a pass is one stretch of seeing one go a long way
    const spans = new Map<number, { t0: number; t1: number; lo: number; hi: number; last: number; jumpBack: boolean }>();
    const passes: { t0: number; t1: number; lo: number; hi: number; jumpBack: boolean }[] = [];
    d.run(wait, () => [], (smp, dr) => {
      const s = smp.s, f = focal(s, w.fov), prev = dr.log[dr.log.length - 2]?.s;
      if (!prev || dr.moving(2) > 0.2) return;
      const was = new Map(solidsOf(prev).map((i) => [i.id, i]));
      for (const i of solidsOf(s)) {
        if (i.id === w.car.id || i.kind === 'tile' || !small(s, i)) continue;
        const j = was.get(i.id);
        if (!j || Math.abs(i.depth! - j.depth!) < 0.1) continue;
        const sz = worldSize(s, i, f);
        if (sz < w.car.size * 0.6 || sz > w.car.size * 2) continue;
        let sp = spans.get(i.id);
        if (sp && smp.t - sp.t1 > 3) { if (sp.hi - sp.lo > 8) passes.push(sp); sp = undefined; }
        if (!sp) { sp = { t0: smp.t, t1: smp.t, lo: i.depth!, hi: i.depth!, last: i.depth!, jumpBack: false }; spans.set(i.id, sp); }
        if (i.depth! < sp.last - 4) sp.jumpBack = true;
        sp.t1 = smp.t; sp.lo = Math.min(sp.lo, i.depth!); sp.hi = Math.max(sp.hi, i.depth!); sp.last = i.depth!;
      }
      const done = [...passes, ...[...spans.values()].filter((q) => q.hi - q.lo > 8 && smp.t - q.t1 > 3)];
      return done.length >= 2 && done.some((q) => q !== done[0] && q.t0 - done[0].t0 > 4);
    });
    for (const sp of spans.values()) if (sp.hi - sp.lo > 8 && !passes.includes(sp)) passes.push(sp);
    passes.sort((a, b) => a.t0 - b.t0);
    const t00 = passes[0]?.t0 ?? 0;
    const desc = passes.map((q) => `seen ${r1(q.t0 - t00)}-${r1(q.t1 - t00)} s from ${r1(q.lo)} to ${r1(q.hi)} units away${q.jumpBack ? ', jumping back once' : ''}`).join('; ');
    if (passes.length < 2) return d.p.fail(`parked at the edge of the road just before the ramp and waited ${r1(wait)} s: another car went by ${passes.length} times (${desc || 'never'})`);
    const [a, b2] = passes;
    const why = `parked at the edge of the road${rampIt ? ` ${r1(rampD)} units` : ''} before the ramp: another car came by and went on over the ramp and away (${desc}); it came round again ${r1(b2.t0 - a.t0)} s later`;
    if (a.jumpBack) return d.p.fail(`${why}: it was put back instead of going over`);
    if (a.hi < rampD + 6) return d.p.fail(`${why}: it was not seen beyond the ramp (${r1(rampD)} units away)`);
    if (b2.t0 - a.t0 < 4) return d.p.fail(`${why}: too soon to be a lap`);
    return d.p.pass(why);
  });

  c.row(13, () => {
    const d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    const w = d.w;
    const otherOf = (s: Seen): It | undefined => {
      const f = focal(s, w.fov);
      return solidsOf(s).filter((i) => i.id !== w.car.id && i.kind !== 'tile' && i.depth! < 40 && small(s, i) && worldSize(s, i, f) > w.car.size * 0.6 && worldSize(s, i, f) < w.car.size * 1.8)
        .sort((a, b) => a.depth! - b.depth!)[0];
    };
    let o = otherOf(d.p.screen());
    if (!o) { d.keys([]); d.run(3, () => [], (smp) => !!otherOf(smp.s)); o = otherOf(d.p.screen()); }
    if (!o) return d.p.fail(`no other car in sight after Go (screen: ${flat(d.p.screen())})`);
    const oid = o.id;
    let contact: number | undefined, minGap = Infinity, ourBefore = 0, ourAfter = 0, itsBefore = 0, itsAfter = 0;
    const dist = (s: Seen): { gap: number; it?: It } => {
      const f = focal(s, w.fov), car = d.carIn(s), it = solidsOf(s).find((i) => i.id === oid);
      if (!car || !it) return { gap: Infinity };
      const a = point(s, car.item, f), b = point(s, it, f);
      return { gap: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), it };
    };
    const rel: number[] = [];
    d.run(8, (smp, dr) => {
      const it = solidsOf(smp.s).find((i) => i.id === oid);
      if (!it) return [UP];
      return dr.steer(smp, { target: it.x + it.w / 2 });
    }, (smp) => {
      const g = dist(smp.s);
      rel.push(g.gap);
      if (contact === undefined && g.gap < w.car.size * 1.5) { contact = smp.t; ourBefore = d.speed(4); itsBefore = rel.length > 4 && rel[rel.length - 5] !== Infinity ? (rel[rel.length - 5] - g.gap) / (4 * DT) : 0; }
      if (contact !== undefined) { minGap = Math.min(minGap, g.gap); if (smp.t - contact > 1.2) return true; }
    });
    if (contact === undefined) return d.p.fail(`chased the other car for 8 s without touching it (closest ${r1(Math.min(...rel))} units, car about ${r1(w.car.size)} long)`);
    ourAfter = d.speed(4);
    const n = rel.length, last = rel.slice(-5).filter((x) => x !== Infinity);
    itsAfter = last.length > 1 ? (last[0] - last[last.length - 1]) / ((last.length - 1) * DT) : 0;
    const why = `drove into the other car at ${r1(ourBefore)} units/s; the two stayed at least ${r1(minGap)} units apart middle to middle (car about ${r1(w.car.size)} long); closing speed ${r1(itsBefore)} before, ${r1(itsAfter)} after; our speed after ${r1(ourAfter)}`;
    void n;
    if (minGap < w.car.size * 0.3) return d.p.fail(`${why}: they went into each other`);
    const pushed = ourAfter < ourBefore * 0.8 || itsAfter < itsBefore - 1.5;
    if (!pushed) return d.p.fail(`${why}: neither car was pushed (no change in speed or in how fast they closed)`);
    return d.p.pass(why);
  });

  c.row(14, () => {
    const d = goDrive();
    if (typeof d === 'string') return c.open().fail(d);
    const h0 = hud(d.p.screen());
    if (h0.lap !== 1 || h0.of !== 3) return d.p.fail(`no "Lap 1/3" at Go: ${flat(d.p.screen())}`);
    const psi0 = d.psi;
    let path = 0;
    const seenLap: string[] = [];
    const odo = (smp: Sample): void => { if (smp.ok) path += smp.fwd * DT; };
    // turn round (face the other way from now): forward-left while it can, backing right when stopped by something
    const turnRound = (): boolean => {
      let stuck = 0;
      const ref = d.psi, back = (): boolean => Math.cos(d.psi - ref) < -0.9;
      d.run(12, (smp, dr) => {
        if (stuck > 0) { stuck--; return [DOWN, RIGHT]; }
        if (dr.log.length > 6 && dr.moving(5) < 0.6 && dr.held.has(UP)) { stuck = 14; return [DOWN, RIGHT]; }
        return dr.speed() > 6 ? [LEFT] : [UP, LEFT];
      }, back, 1);
      return back();
    };
    d.run(0.4, () => [UP]);
    if (!turnRound()) return d.p.fail(`could not turn the car round in 12 s (turned ${r1((d.psi - psi0) * 57.3)} degrees)`);
    // back along the road the wrong way, over the line behind the start
    path = 0;
    d.run(8, (smp, dr) => dr.steer(smp), (smp) => { odo(smp); return path > 15; });
    const back = path;
    if (back < 10) return d.p.fail(`turned round but drove only ${r1(back)} units back the wrong way`);
    const mid = hud(d.p.screen());
    if (!turnRound()) return d.p.fail('could not turn round again in 12 s');
    // forwards again, well past where the race started
    path = 0;
    d.run(14, (smp, dr) => dr.steer(smp), (smp) => { odo(smp); if (smp.hud.lap !== undefined && smp.hud.lap !== 1) seenLap.push(`${smp.hud.lap}/${smp.hud.of}`); return path > back + 30; });
    const fwd = path;
    d.run(0.5, (smp, dr) => dr.steer(smp));
    const h = hud(d.p.screen());
    const why = `after Go turned round, drove ${r1(back)} units the wrong way (lap then read ${mid.lap}/${mid.of}), turned again and drove ${r1(fwd)} units forwards, past the start: lap reads ${h.lap}/${h.of}`;
    if (fwd < back + 15) return d.p.fail(`${why}: did not get back past the start`);
    if (seenLap.length) return d.p.fail(`${why}; on the way forward it read ${seenLap[0]}`);
    return h.lap === 1 && h.of === 3 && mid.lap === 1 ? d.p.pass(why) : d.p.fail(`${why}; screen: ${flat(d.p.screen())}`);
  });

  c.row(15, () => {
    const R = runRace();
    const early = R.early.length ? ` (before that it read ${R.early.slice(0, 2).join(', ')})` : '';
    if (R.lap2) {
      const h = hud(R.lap2.screen());
      return h.lap === 2 && h.of === 3 && !R.early.length ? R.lap2.fork().pass(`the road-following driver went round once and the screen read "${R.lap2Text}"`) : R.lap2.fork().fail(`after one lap of driving the screen read "${R.lap2Text}"${early}`);
    }
    return (R.d?.p.fork() ?? c.open()).fail(`no "Lap 2/3": ${R.why || 'race ended without it'}`);
  });

  c.row(16, () => {
    const R = runRace();
    if (!R.finish || !R.finishSample) return (R.d?.p.fork() ?? c.open()).fail(`no "Finished": ${R.why}`);
    const p = R.finish.fork();
    p.wait(0.5);
    const s = p.screen(), lines = s.texts().map((t) => one(t.text!));
    const times = lines.flatMap((l) => [...l.matchAll(new RegExp(TIME.source, 'g'))].map((m) => ({ v: secs(m[0]), l })));
    const placeL = lines.find((l) => /\b(1st|2nd|first|second)\b/i.test(l));
    const place = placeL ? (/\b(1st|first)\b/i.test(placeL) ? 1 : 2) : undefined;
    const hudBefore = R.beforeFinish?.hud;
    const recent = R.samples.filter((q) => q.t > R.finishSample!.t - 3 && q.t < R.finishSample!.t && q.hud.place !== undefined).map((q) => q.hud.place!);
    const shown = recent.length ? (recent.filter((x) => x === 1).length * 2 >= recent.length ? 1 : 2) : undefined;
    const why0 = `panel: ${lines.join(' | ')}`;
    if (place === undefined) return p.fail(`${why0}: no place`);
    if (shown !== undefined && shown !== place) return p.fail(`${why0}: says ${place === 1 ? '1st' : '2nd'} but in the last 3 s of the race the screen mostly showed ${shown === 1 ? '1st' : '2nd'}`);
    // a total and three laps that add up to it (to rounding)
    let fit: string | undefined;
    for (let i = 0; i < times.length && !fit; i++) {
      const rest = times.filter((_, j) => j !== i);
      for (let a = 0; a < rest.length && !fit; a++) for (let b = a + 1; b < rest.length && !fit; b++) for (let e = b + 1; e < rest.length && !fit; e++) {
        const sum = rest[a].v + rest[b].v + rest[e].v;
        if (Math.abs(sum - times[i].v) <= 0.25 && times[i].v > 0) fit = `total ${times[i].v} = ${rest[a].v} + ${rest[b].v} + ${rest[e].v}`;
      }
    }
    if (!fit) return p.fail(`${why0}: no total with three lap times that add up to it (times read: ${times.map((t) => t.v).join(', ') || 'none'})`);
    const raceT = hudBefore?.time;
    const total = +fit.split(' ')[1];
    if (raceT !== undefined && Math.abs(raceT - total) > 1.0) return p.fail(`${why0}: total ${total} but the race clock read ${raceT} at the line`);
    p.tap('Enter');
    const back = p.until((x) => x.has(/press\s*enter/i) && !x.has(/finish/i), 3);
    if (!back) return p.fail(`${why0}; Enter did not lead to the title: ${flat(p.screen())}`);
    return p.pass(`${why0}; place matches what the race showed in its last 3 s; ${fit}${raceT !== undefined ? ` (clock read ${raceT} at the line)` : ''}; Enter led to the title`);
  });

  c.row(17, () => {
    const R = runRace();
    const p = R.lap2?.fork() ?? R.d?.p.fork() ?? c.open();
    if (!R.lap2) return p.fail(`no full lap driven to count on (${R.why})`);
    const { left, right, turns } = R.corners;
    const cones = R.cones.size;
    const why = `lap 1: ${left + right} turns of 35 degrees or more (${left} left, ${right} right: ${turns.join(' ')}); ${cones} small loose things of the cone's colour (${R.coneColor ?? '?'}) seen`;
    if (left + right < 4 || !left || !right) return p.fail(`${why}: not four corners both ways`);
    if (cones < 6) return p.fail(`${why}: fewer than six cones`);
    return p.pass(why);
  });
};

