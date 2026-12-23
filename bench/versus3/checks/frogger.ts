import type { Patch } from '../look.ts';
import { inside, Unreached, type Check, type Stage } from '../stage.ts';

const X0 = 80, X1 = 880, rowY = (r: number): number => 60 + 40 * (r - 1) + 20, rowOf = (y: number): number => Math.floor((y - 60) / 40) + 1;
const frog = (s: Stage): Patch | undefined => s.of('green')[0];
const lives = (s: Stage): number => inside(s.all, 'blue', 0, 6, 960, 54).length;
const homes = (s: Pick<Stage, 'all'>, c: 'magenta' | 'yellow'): Patch[] => inside(s.all, c, X0, 56, X1, 104);
const inRow = (s: Pick<Stage, 'all'>, c: 'red' | 'orange', r: number): Patch[] => inside(s.all, c, X0 - 130, rowY(r) - 14, X1 + 130, rowY(r) + 14);
const at = (f?: Patch): string => (f ? `row ${rowOf(f.cy)}, x ${Math.round(f.cx)}` : 'nowhere');

/** A later try begins later in the game too: one whose cars start with Enter is the very same game however long the title was up. */
async function begin(s: Stage): Promise<Patch> { await s.start(); if (s.late) await s.wait(s.late); await s.step(10); const f = frog(s); if (!f) throw new Unreached('no green frog'); return f; }
async function hop(s: Stage, key: string): Promise<Patch | undefined> { await s.hold(key); await s.wait(3); await s.letGo(key); await s.step(7); return frog(s); }

/** What each row does, seen over 30 frames: pixels a frame to the right. */
async function speeds(s: Stage): Promise<Map<number, number>> {
  // A row of the road may be empty for a while: its cars come in one after the other. What is not seen yet is waited for.
  const out = await pass(s); for (let n = 0; out.size < 8 && n < 20; n++) { await s.step(10); for (const [r, w] of await pass(s)) if (!out.has(r)) out.set(r, w); }
  return out;
}
async function pass(s: Stage): Promise<Map<number, number>> {
  const rows = [2, 3, 4, 5, 7, 8, 9, 10], see = (): Map<number, Patch[]> => new Map(rows.map((r) => [r, inRow(s, r < 6 ? 'orange' : 'red', r)])), a = see(); await s.step(20); const b = see(), out = new Map<number, number>();
  for (const r of rows) {
    const d: number[] = [];
    // Things wholly in view keep their length; the nearest one 20 frames later is the same one (at most 40 pixels on).
    for (const p of a.get(r)!) for (const q of b.get(r)!) if (Math.abs(p.w - q.w) < 3 && Math.abs(q.cx - p.cx) <= 44 && p.x > X0 + 2 && p.x + p.w < X1 - 2) d.push((q.cx - p.cx) / 20);
    if (d.length) out.set(r, d.sort((x, y) => Math.abs(x) - Math.abs(y))[d.length >> 1]);
  }
  return out;
}

const TICK = 10;
/** The first of the moves, ten frames each, that take the frog to row `to` by what is on the screen now and how the rows move. */
export function plan(s: Pick<Stage, 'all'>, v: Map<number, number>, f: Patch, to: number): string | undefined {
  const rows = new Map<number, Patch[]>(), empty = homes(s, 'magenta');
  for (const r of v.keys()) rows.set(r, inRow(s, r < 6 ? 'orange' : 'red', r).map((l) => {
    // A log that is coming in is at least 120 long, however little of it is in view.
    const more = r < 6 ? 120 - l.w : 0, w = v.get(r)!;
    return more > 0 && (w > 0 ? l.x < X0 + 3 : l.x + l.w > X1 - 3) ? { ...l, w: 120, cx: l.cx - Math.sign(w) * more / 2 } : l;
  }));
  // The logs that will come in next: taken to follow as far apart as the last two. The way is planned anew after every move, so a wrong guess is seen in time.
  for (const [r, l] of rows) if (r < 6 && l.length > 1) {
    const w = v.get(r)!, row = w > 0 ? l : [...l].reverse(), apart = row[1].cx - row[0].cx;
    rows.set(r, [...l, ...[1, 2, 3].map((n) => ({ ...row[0], w: Math.min(row[0].w, row[1].w), cx: row[0].cx - apart * n }))]);
  }
  const safe = (r: number, x: number, k: number, moved: boolean): boolean => {
    if (x < X0 + 16 || x > X1 - 16) return false;
    const w = v.get(r), here = rows.get(r);
    if (w === undefined || !here) return true;
    const t = k * TICK;
    // On the river a log under the frog's middle; on the road no car near, nor one that may have come in by then. A frog that moves is there from
    // the first of its ten frames on: a car that has just gone by must be clear of it then, not only at the end of them.
    if (r < 6) return here.some((l) => Math.abs(l.cx + w * t - x) < l.w / 2 - 16);
    return here.every((c) => (moved ? [-10, -5, 0, 5, 10] : [0, 5, 10]).every((u) => Math.abs(c.cx + w * (t + u) - x) > (c.w + f.w) / 2 + 6)) && (w > 0 ? x > X0 + w * t + 24 : x < X1 + w * t - 24);
  };
  const start = { r: rowOf(f.cy), x: f.cx, k: 0, first: '' }, queue = [start], seen = new Set<string>();
  for (let i = 0; i < queue.length && i < 60000; i++) {
    const q = queue[i], drift = (r: number): number => (r > 1 && r < 6 ? v.get(r) ?? 0 : 0);
    if (q.r <= to) return q.first;
    if (q.k > 70) continue;
    for (const [key, dx, dr] of [['Up', 0, -1], ['', 0, 0], ['Left', -40, 0], ['Right', 40, 0], ['Down', 0, 1]] as const) {
      const r = q.r + dr, x = q.x + dx + drift(q.r) * 2 + drift(r) * (TICK - 2), k = q.k + 1, id = `${r} ${Math.round(x / 5)} ${k}`;
      if (r > 11 || r < 1 || seen.has(id)) continue;
      if (r === 1 ? !(key === 'Up' && empty.some((h) => Math.abs(h.cx - q.x - drift(q.r) * 2) < h.w / 2 - 5)) : !safe(r, x, k, !!key)) continue;
      seen.add(id); queue.push({ r, x, k, first: q.first || key || 'wait' });
    }
  }
  return undefined;
}
/** Up to row `to`. False: a life was lost on the way. */
async function cross(s: Stage, v: Map<number, number>, to: number, most = 2400): Promise<boolean> {
  const had = lives(s), began = s.frames, full = homes(s, 'yellow').length;
  for (;;) {
    const f = frog(s);
    if (to === 1 ? homes(s, 'yellow').length > full || (full === 4 && s.bar('magenta')) : f && rowOf(f.cy) <= to) return true;
    if (lives(s) < had || s.bar('magenta')) return false;
    if (s.frames - began > most) throw new Unreached(`no way found up to row ${to} in ${most / 60} seconds`);
    // With no whole way in sight: to the safe strip, and wait there for the logs to come round.
    const move = f && (plan(s, v, f, to) ?? (rowOf(f.cy) > 6 ? plan(s, v, f, Math.max(6, to)) : undefined));
    if (move && move !== 'wait') await hop(s, move); else await s.step(TICK);
  }
}
/** Up to four frogs to get one to a row. */
async function reach(s: Stage, to: number): Promise<Map<number, number>> {
  const v = await speeds(s);
  for (let i = 0; i < 6; i++) {
    if (await cross(s, v, to)) return v;
    if (!await s.until(() => s.bar('magenta') || !!frog(s) && rowOf(frog(s)!.cy) === 11, 180)) throw new Unreached('no new frog');
    if (s.bar('magenta')) throw new Unreached('three frogs were lost on the way');
  }
  throw new Unreached(`no frog came up to row ${to}`);
}

export const checks: Check[] = [
  { says: 'title screen, Enter starts the game', run: (s) => s.titled() },
  { says: 'the frog in row 11, column 10; five empty homes; three lives', async run(s) {
    const f = await begin(s);
    if (rowOf(f.cy) !== 11 || Math.abs(f.cx - 460) > 12) return `the frog is at ${at(f)}`;
    if (f.w < 22 || f.w > 38 || f.h < 22 || f.h > 38) return `the frog is ${Math.round(f.w)} x ${Math.round(f.h)} pixels`;
    if (homes(s, 'magenta').length !== 5 || homes(s, 'yellow').length) return `${homes(s, 'magenta').length} magenta homes`;
    if (lives(s) !== 3) return `${lives(s)} blue squares`;
  } },
  { says: 'a press is one cell, holding does not repeat, the board has edges', async run(s) {
    const f = await begin(s); let g = await hop(s, 'Left');
    if (!g || Math.abs(f.cx - g.cx - 40) > 5) return `after Left the frog is at ${at(g)}`;
    g = await hop(s, 'Right'); if (!g || Math.abs(f.cx - g.cx) > 5) return `after Right it is at ${at(g)}`;
    await s.hold('Left'); await s.wait(60); await s.letGo('Left'); await s.step(4); g = frog(s);
    if (!g || Math.abs(f.cx - g.cx - 40) > 5) return `held for a second, Left takes it to ${at(g)}`;
    g = await hop(s, 'Down'); if (!g || rowOf(g.cy) !== 11) return 'it leaves the board at the bottom';
    for (let i = 0; i < 12; i++) await hop(s, 'Left');
    g = frog(s); if (!g || Math.abs(g.cx - 100) > 12) return `twelve times Left takes it to ${at(g)}`;
  } },
  { says: 'cars in four rows: size, gaps, steady, one speed, turn about', async run(s) {
    await begin(s); const v = await speeds(s);
    for (const r of [7, 8, 9, 10]) {
      const cars = inRow(s, 'red', r); if (!cars.length && !v.has(r)) return `no red car in row ${r}`;
      for (const c of cars) if (c.x > X0 + 2 && c.x + c.w < X1 - 2 && (c.w < 57 || c.w > 103 || c.h < 22 || c.h > 38)) return `a car of ${Math.round(c.w)} x ${Math.round(c.h)} pixels`;
      for (let i = 1; i < cars.length; i++) if (cars[i].x - cars[i - 1].x - cars[i - 1].w < 155) return `a gap of ${Math.round(cars[i].x - cars[i - 1].x - cars[i - 1].w)} pixels in row ${r}`;
      const w = v.get(r); if (w === undefined) return `the cars of row ${r} are not seen to move steadily`;
      if (Math.abs(w) * 60 < 37 || Math.abs(w) * 60 > 124) return `row ${r} moves ${Math.round(w * 60)} pixels a second`;
      if (r > 7 && Math.sign(w) === Math.sign(v.get(r - 1)!)) return `rows ${r - 1} and ${r} go the same way`;
      if (Math.abs(Math.abs(w) - Math.abs(v.get(7)!)) > 0.12) return 'the rows of the road go at different speeds';
    }
    for (let n = 0; n < 20; n++) {
      await s.step(60);
      for (const r of [7, 8, 9, 10]) { const cars = inRow(s, 'red', r); for (let i = 1; i < cars.length; i++) { const gap = cars[i].x - cars[i - 1].x - cars[i - 1].w; if (gap < 155) return `a gap of ${Math.round(gap)} pixels in row ${r}`; } if (n === 9 && !cars.length) return `after ten seconds row ${r} is empty`; }
    }
  } },
  { says: 'logs in four rows: size and gaps', async run(s) {
    await begin(s); const v = await speeds(s);
    for (const r of [2, 3, 4, 5]) {
      const logs = inRow(s, 'orange', r); if (!logs.length) return `no orange log in row ${r}`;
      for (const c of logs) if (c.x > X0 + 2 && c.x + c.w < X1 - 2 && (c.w < 116 || c.w > 204 || c.h < 22 || c.h > 40)) return `a log of ${Math.round(c.w)} x ${Math.round(c.h)} pixels`;
      const w = v.get(r); if (w === undefined || Math.abs(w) * 60 < 5) return `the logs of row ${r} do not drift`;
      if (r > 2 && Math.sign(w) === Math.sign(v.get(r - 1)!)) return `rows ${r - 1} and ${r} go the same way`;
    }
    // The board is narrower than a row is long: a gap may be out of view for a while. Twenty seconds, the edges of the board included.
    for (let n = 0; n < 20; n++) {
      for (const r of [2, 3, 4, 5]) {
        const logs = inRow(s, 'orange', r);
        for (let i = 0; i <= logs.length; i++) { const from = i ? logs[i - 1].x + logs[i - 1].w : X0, to = logs[i]?.x ?? X1, gap = to - from; if (gap > 165 || (gap < 75 && i && i < logs.length)) return `a gap of ${Math.round(gap)} pixels in row ${r}`; }
      }
      await s.step(60);
    }
  } },
  { says: 'a car costs a life, and a new frog starts; the third ends the game; Enter begins anew', async run(s) {
    await begin(s);
    for (let left = 2; left >= 0; left--) {
      await hop(s, 'Up');
      if (rowOf(frog(s)?.cy ?? 0) !== 10 && lives(s) === left + 1) { const f = frog(s); if (!f || rowOf(f.cy) === 11) { await hop(s, 'Up'); } }
      if (!await s.until(() => s.bar('magenta') || lives(s) <= left, 1500, 10)) return 'a frog that waits on the road is not hit in 25 seconds';
      if (!left) break;
      if (lives(s) !== left) return `${lives(s)} blue squares after ${3 - left} lost`;
      if (!await s.until(() => { const f = frog(s); return !!f && rowOf(f.cy) === 11 && Math.abs(f.cx - 460) < 12; }, 240)) return `after a loss the frog is at ${at(frog(s))}`;
    }
    if (!await s.until(() => s.bar('magenta'), 240)) return 'no end screen after the third loss';
    // As long as in the other five games: a game whose end is a scene of its own opens the next one meanwhile.
    await s.press('Enter'); if (!await s.until(() => !s.bar('magenta') && !!frog(s), 90)) return 'Enter does not begin a new game';
    await s.step(4);
    if (lives(s) !== 3) return `the new game has ${lives(s)} blue squares`;
  } },
  { says: 'the river without a log costs a life', async run(s) {
    await begin(s); const v = await reach(s, 6);
    for (let i = 0; i < 300; i++) {
      const f = frog(s); if (!f) throw new Unreached('the frog is gone');
      if (inRow(s, 'orange', 5).every((l) => [0, 8].every((t) => Math.abs(l.cx + (v.get(5) ?? 0) * t - f.cx) > (l.w + f.w) / 2 + 2)) && f.cx > X0 + 60 && f.cx < X1 - 60) break;
      await s.step(4); if (i === 299) throw new Unreached('no gap between the logs in 20 seconds');
    }
    const had = lives(s); await hop(s, 'Up');
    if (!await s.until(() => lives(s) < had || s.bar('magenta'), 60)) return 'a frog in the water stays alive';
  } },
  { says: 'a log carries the frog, over the edge too', async run(s) {
    await begin(s); const v = await reach(s, 5), f = frog(s)!, had = lives(s), w = v.get(5) ?? 0;
    // Not so long that the log takes it over the edge meanwhile.
    const long = Math.min(20, Math.floor((w > 0 ? X1 - f.cx : f.cx - X0) / Math.abs(w)) - 3); if (long < 6) throw new Unreached('the frog came to the logs right at the edge');
    await s.step(long); const g = frog(s);
    if (lives(s) < had || !g) return 'a frog on a log is lost';
    if (Math.abs(g.cx - f.cx - w * long) > 8) return `the log moves ${Math.round(w * long)} pixels and the frog ${Math.round(g.cx - f.cx)}`;
    if (!await s.until(() => lives(s) < had || s.bar('magenta'), 2400, 12)) return 'a frog that is carried off the board is not lost';
  } },
  { says: 'a home turns yellow and a new frog starts', async run(s) {
    await begin(s); await reach(s, 1);
    await s.step(10); if (!homes(s, 'yellow').length) return 'no home was filled';
    if (homes(s, 'magenta').length !== 4) return `${homes(s, 'magenta').length} empty homes beside the yellow one`;
    if (!await s.until(() => rowOf(frog(s)?.cy ?? 0) === 11, 180)) return `after that the frog is at ${at(frog(s))}`;
  } },
  { says: 'five homes filled end the game', async run(s) {
    await begin(s);
    for (let n = 1; n <= 5; n++) {
      await reach(s, 1);
      if (!await s.until(() => s.bar('magenta') || rowOf(frog(s)?.cy ?? 0) === 11, 180)) throw new Unreached('no new frog');
      const full = homes(s, 'yellow').length;
      if (s.bar('magenta')) return n === 5 ? undefined : `the end after ${n} homes`;
      if (full !== n) throw new Unreached(`${full} homes are yellow after ${n}`);
    }
    if (!await s.until(() => s.bar('magenta'), 180)) return 'no end screen with all five homes filled';
  } },
];
/** Steps of 1/60 s for one thing the game does by itself: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> { await begin(s); const v = (await speeds(s)).get(7); if (!v) throw new Unreached('no car is seen to move'); return 40 / Math.abs(v); }
