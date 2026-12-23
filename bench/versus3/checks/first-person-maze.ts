import type { Picture } from '../../../src/png.ts';
import { inside, Unreached, type Check, type Stage } from '../stage.ts';

type Cell = [number, number];
/** Frames for a cell of 2 metres at 3 metres a second, and for a quarter turn at 90 degrees a second. */
const CELL = 40, QUARTER = 60;
const TO_KEY: Cell[] = [[1, 1], [3, 1], [3, 3], [1, 3], [1, 5], [7, 5], [7, 3], [5, 3], [5, 1], [7, 1]], KEY_TO_DOOR: Cell[] = [[7, 1], [5, 1], [5, 3], [7, 3], [7, 5], [5, 5], [5, 7], [6, 7]], TO_DOOR: Cell[] = [[1, 1], [3, 1], [3, 3], [1, 3], [1, 5], [5, 5], [5, 7], [6, 7]];

/** The share of the picture that is another one now. */
function change(a: Picture, b: Picture): number { let n = 0; for (let i = 0; i < a.rgba.length; i += 16) if (Math.abs(a.rgba[i] - b.rgba[i]) + Math.abs(a.rgba[i + 1] - b.rgba[i + 1]) + Math.abs(a.rgba[i + 2] - b.rgba[i + 2]) > 24) n++; return n / (a.rgba.length / 16); }
async function hold(s: Stage, key: string, frames: number): Promise<void> { await s.hold(key); await s.wait(frames); await s.letGo(key); await s.step(2); }

/** By dead reckoning: 0 east, 1 south, 2 west, 3 north. */
class Walker {
  heading = 0;
  readonly s: Stage;
  constructor(s: Stage) { this.s = s; }
  async turn(to: number): Promise<void> { const d = (to - this.heading + 4) % 4; if (d === 3) await hold(this.s, 'Left', QUARTER); else if (d) await hold(this.s, 'Right', d * QUARTER); this.heading = to; }
  async go(path: Cell[]): Promise<void> {
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1], [a, b] = path[i]; await this.turn(a > x ? 0 : b > y ? 1 : a < x ? 2 : 3);
      await hold(this.s, 'Up', CELL * (Math.abs(a - x) + Math.abs(b - y)));
    }
  }
}
const badge = (s: Stage): boolean => inside(s.all, 'yellow', 890, 10, 940, 60).some((p) => p.w >= 26 && p.w <= 34 && p.h >= 26 && p.h <= 34);
const loose = (s: Stage): number => s.of('yellow').filter((p) => !(p.cx > 890 && p.cy < 60)).reduce((n, p) => n + p.area, 0);
async function begin(s: Stage): Promise<Walker> { await s.start(); await s.step(20); return new Walker(s); }

export const checks: Check[] = [
  { says: 'title screen, Enter starts the game', run: (s) => s.titled() },
  { says: 'a view that stands still by itself, without key, door or way out in it', async run(s) {
    await begin(s); const a = s.picture; await s.step(60);
    if (change(a, s.picture) > 0.02) return 'the view moves by itself';
    const c = s.all.find((p) => ['yellow', 'red', 'green'].includes(p.colour)); if (c) return `${c.colour} is in view from the start`;
    if (new Set(Array.from({ length: 200 }, (_, i) => { const j = (Math.floor(i / 20) * 54 + 27) * s.picture.width * 4 + (i % 20) * 48 * 4; return `${s.picture.rgba[j] >> 3},${s.picture.rgba[j + 1] >> 3},${s.picture.rgba[j + 2] >> 3}`; })).size < 4) return 'walls, floor and distance cannot be told apart';
  } },
  { says: 'Left and Right turn at 90 degrees a second', async run(s) {
    const w = await begin(s), a = s.picture; await w.turn(1); if (change(a, s.picture) < 0.05) return 'Right does not turn the view';
    await w.turn(2); await w.turn(3); await w.turn(0); const c = change(a, s.picture); if (c > 0.12) return `after four seconds of Right the view is not the first one (${Math.round(c * 100)}% is different)`;
    await hold(s, 'Left', QUARTER); await hold(s, 'Right', QUARTER); if (change(a, s.picture) > 0.12) return 'Left and then Right does not come back to the same view';
  } },
  { says: 'Up walks and Down walks back, at 3 metres a second; a wall stops it', async run(s) {
    await begin(s); const a = s.picture; await hold(s, 'Up', CELL); const b = s.picture;
    if (change(a, b) < 0.03) return 'Up does not walk';
    await hold(s, 'Down', CELL); if (change(a, s.picture) > 0.1) return 'Down does not walk back to the same place';
    // Two cells to the wall: after three cells' time the player has stood against it for a while.
    await hold(s, 'Up', 3 * CELL); const c = s.picture; await hold(s, 'Up', 30); if (change(c, s.picture) > 0.03) return 'the player walks on through the wall';
    await hold(s, 'Down', 2 * CELL + 90); const d = s.picture; await hold(s, 'Down', 30); if (change(d, s.picture) > 0.03) return 'walking back goes through the wall behind';
    // How fast: a wall in one colour looks the same from near and far, the red door does not. Seen from 3 metres, then after a third of a second more: its width goes with one over the distance.
    await s.open(); const w = await begin(s); await w.go(TO_DOOR.slice(0, -1)); await w.turn(0); await s.look(); const wide = (): number => s.of('red')[0]?.w ?? 0, far = wide();
    await hold(s, 'Up', 20); const near = wide(); if (!far || !near) return 'the way to the door, counted in cells of 40 steps, does not lead to it: the player does not walk 3 metres a second';
    const pace = 9 * (1 - far / near); if (pace < 2.4 || pace > 3.6) return `the door comes nearer at about ${pace.toFixed(1)} metres a second`;
  } },
  { says: 'walking against a wall at a slant slides along it', async run(s) {
    await begin(s); await hold(s, 'Right', QUARTER / 2); await hold(s, 'Up', 30); const a = s.picture; await hold(s, 'Up', 30);
    if (change(a, s.picture) < 0.03) return 'the player sticks to the wall';
  } },
  { says: 'the key is seen, taken by walking into its cell, and shown', async run(s) {
    const w = await begin(s); await w.go(TO_KEY.slice(0, -1)); await w.turn(0); await s.look();
    if (badge(s)) return 'the yellow square is there without the key';
    if (loose(s) < 60) return 'no yellow key is seen from two cells away';
    await w.go(TO_KEY.slice(-2)); await s.step(10);
    if (!badge(s)) return 'no yellow square of 30 x 30 at (900, 20) in the cell of the key';
    if (loose(s) > 60) return 'the key is still there';
    // In its cell the player's eyes are inside it: seen again from two cells away.
    await w.go([[7, 1], [5, 1]]); await w.turn(0); await s.look(); if (loose(s) > 60) return 'the key is still there, seen from two cells away';
  } },
  { says: 'the red door is a wall without the key', async run(s) {
    const w = await begin(s); await w.go(TO_DOOR.slice(0, -1)); await w.turn(0); await s.look();
    if (s.area('red') < 3000) return 'no red door is seen from the cell before it';
    await hold(s, 'Up', 3 * CELL); if (s.area('red') < 100000) return 'against the door the view is not full of it';
    await w.turn(1); await s.look(); if (s.area('green') > 100) return 'the way out is seen: the door was walked through';
  } },
  { says: 'with the key the door opens, and the way out ends the game; Enter begins anew', async run(s) {
    const w = await begin(s); await w.go(TO_KEY); await s.step(5); if (!badge(s)) throw new Unreached('the key was not taken');
    await w.go(KEY_TO_DOOR); await w.turn(0); await hold(s, 'Up', CELL); await s.step(60);
    if (s.area('red') > 3000) return 'the door does not open';
    await w.turn(1); await s.look(); if (!s.bar('magenta') && s.area('green') < 300) return 'no green pillar is seen behind the door';
    await hold(s, 'Up', CELL + 10); if (!await s.until(() => s.bar('magenta'), 120)) return 'no end screen in the cell of the way out';
    await s.press('Enter'); if (!await s.until(() => !s.bar('magenta'), 90)) return 'Enter does not begin a new game';
    await s.step(20); if (s.of('yellow').length) return 'the new game begins with the key';
    await new Walker(s).go(TO_DOOR.slice(0, 3)); if (s.bar('magenta') || s.bar('cyan')) return 'the new game does not go on';
  } },
];
/** Steps of 1/60 s for one thing the game does: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> {
  await begin(s); const a = s.picture; await s.hold('Right'); let gone = false, best = 1, at = 0;
  for (const began = s.frames; s.frames - began < 300;) { await s.step(4); const c = change(a, s.picture); if (c > 0.3) gone = true; if (gone && c < best) { best = c; at = s.frames - began; } if (gone && best < 0.05 && c > best + 0.1) break; }
  await s.letGo('Right'); if (!at) throw new Unreached('the view does not come round'); return at;
}
