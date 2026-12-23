import type { Patch } from '../look.ts';
import { inside, Unreached, type Check, type Stage } from '../stage.ts';

const ball = (s: Stage): Patch | undefined => s.of('blue')[0];
const pips = (s: Stage): number => inside(s.all, 'green', 0, 0, 960, 95).length;
/** The pins cover the picture less when some are gone; score squares and the ball are other colours. */
const pins = (s: Stage): number => s.area('yellow');
const near = (a: Patch | undefined, b: Patch, by = 14): boolean => !!a && Math.abs(a.cy - b.cy) < by && Math.abs(a.w - b.w) < by;

async function begin(s: Stage): Promise<{ at: Patch; full: number }> {
  await s.start(); await s.step(60); const at = ball(s);
  if (!at) throw new Unreached('no blue ball');
  if (!pins(s)) throw new Unreached('no yellow pins');
  return { at, full: pins(s) };
}
interface Throw { far?: Patch; seen: { pins: number; low: number }[]; frames: number; ready: boolean }
/** Throw, watch, and wait until the ball is back at the near end (or the game is over). */
async function roll(s: Stage, at: Patch, every = 10): Promise<Throw> {
  const t: Throw = { seen: [], frames: 0, ready: false }, began = s.frames;
  await s.press('Space', 4); await s.look();
  let away = false;
  while (s.frames - began < 640) {
    const b = ball(s);
    if (!near(b, at)) { away = true; if (b && (!t.far || b.cy < t.far.cy)) t.far = b; } else if (away) { t.frames = s.frames - began; t.ready = true; await s.step(12); return t; }
    if (s.bar('magenta')) { t.frames = s.frames - began; t.ready = true; return t; }
    t.seen.push({ pins: pins(s), low: Math.max(0, ...s.of('yellow').map((p) => p.y + p.h)) });
    await s.step(every);
  }
  t.frames = s.frames - began;
  return t;
}
async function aside(s: Stage, key: 'Left' | 'Right', frames: number): Promise<void> { await s.hold(key); await s.wait(frames); await s.letGo(key); await s.step(6); }
const fine = (t: Throw): void => { if (!t.ready) throw new Unreached('after a throw no ball is ready again within ten seconds'); };

export const checks: Check[] = [
  { says: 'title screen, Enter starts the game', run: (s) => s.titled() },
  { says: 'a blue ball near, yellow pins far, no score; the ball waits', async run(s) {
    const { at, full } = await begin(s), top = s.of('yellow');
    if (s.of('blue').length !== 1) return `${s.of('blue').length} blue things`;
    if (at.cy < Math.max(...top.map((p) => p.cy)) + 80) return 'the pins are not far beyond the ball';
    if (top.some((p) => p.x < 1 || p.y < 1 || p.x + p.w > 959)) return 'the pins are not all in view';
    if (pips(s)) return `${pips(s)} green squares at the start`;
    await s.step(120); if (!near(ball(s), at, 5) || Math.abs(ball(s)!.cx - at.cx) > 5) return 'the ball does not wait for Space';
    if (Math.abs(pins(s) - full) > 0.06 * full) return 'pins fall by themselves';
  } },
  { says: 'Left and Right move the ball, not beyond the lane', async run(s) {
    const { at } = await begin(s);
    await aside(s, 'Left', 20); const l = ball(s); if (!l || at.cx - l.cx < 6) return 'Left does not move the ball to the left';
    await aside(s, 'Left', 300); const far = ball(s); if (!far) return 'the ball goes out of view';
    await aside(s, 'Left', 60); if (Math.abs(ball(s)!.cx - far.cx) > 3) return 'the ball does not stop at the left edge';
    await aside(s, 'Right', 20); const r = ball(s); if (!r || r.cx - far.cx < 6) return 'Right does not move the ball to the right';
    await aside(s, 'Right', 500); const end = ball(s); if (!end) return 'the ball goes out of view';
    await aside(s, 'Right', 60); if (Math.abs(ball(s)!.cx - end.cx) > 3) return 'the ball does not stop at the right edge';
    if (Math.abs((far.cx + end.cx) / 2 - at.cx) > 25) return 'the ball does not start in the middle of its way';
  } },
  { says: 'a throw from the middle rolls into the distance and knocks pins down, seen as they fall', async run(s) {
    const { at, full } = await begin(s), t = await roll(s, at, 4);
    if (!t.far || at.cy - t.far.cy < 60 || t.far.w > at.w * 0.85) return 'the ball does not roll away from the player';
    fine(t); const n = pips(s);
    if (n < 1 || n > 10) return `${n} green squares after a throw from the middle`;
    if (n < 10 && pins(s) > 0.97 * full) return `${n} pins counted and none are gone`;
    if (new Set(t.seen.map((p) => Math.round(p.pins / (0.015 * full)))).size < 4) return 'the pins are not seen to fall';
  } },
  { says: 'the next throw can be made within 8 seconds', async run(s) {
    const { at } = await begin(s), t = await roll(s, at); if (!t.ready || t.frames > 495) return `after ${t.ready ? `${(t.frames / 60).toFixed(1)}` : 'more than 10'} seconds`;
  } },
  { says: 'from either end of its way the ball hits no pin', async run(s) {
    const { at, full } = await begin(s);
    for (const key of ['Left', 'Right'] as const) {
      await aside(s, key, 500); fine(await roll(s, at));
      if (pips(s)) return `from the far ${key.toLowerCase()} it knocks down ${pips(s)}`;
      if (Math.abs(pins(s) - full) > 0.06 * full) return `after a throw from the far ${key.toLowerCase()} the pins look different`;
    }
  } },
  { says: 'pins that stand stay for the second throw, then ten new ones', async run(s) {
    // Off the middle, so that some are left. A strike or a miss says nothing here: another game, another place.
    for (const share of [0.3, 0.45, 0.15, 0.6]) {
      await s.open(); const { at, full } = await begin(s);
      await aside(s, 'Left', 500); const edge = ball(s)!.cx; await aside(s, 'Right', 12); const pace = (ball(s)!.cx - edge) / 12;
      if (pace < 0.2) throw new Unreached('Right does not move the ball');
      await aside(s, 'Right', Math.max(1, Math.round((at.cx - (at.cx - edge) * share - ball(s)!.cx) / pace)));
      fine(await roll(s, at)); const n = pips(s), left = pins(s);
      if (!n || n === 10) continue;
      if (left > 0.97 * full) return `${n} pins fell and all still stand there`;
      await aside(s, 'Left', 500); fine(await roll(s, at));
      if (pips(s) !== n) return 'a second throw from the far left changes the score';
      if (Math.abs(pins(s) - full) > 0.06 * full) return 'after the second throw there are not ten new pins';
      return;
    }
    throw new Unreached('no throw that left some pins standing');
  } },
  { says: 'three frames, then the end with the score; Enter begins anew', async run(s) {
    const { at } = await begin(s); let throws = 0, had = 0;
    for (; throws < 7 && !s.bar('magenta'); throws++) { fine(await roll(s, at)); if (pips(s) < had) return 'the score goes down'; had = pips(s); }
    if (!await s.until(() => s.bar('magenta'), 200)) return `no end screen after ${throws} throws`;
    if (throws < 3) return `the end after ${throws} throws`;
    if (!pips(s) || pips(s) < had || pips(s) > 30) return `${pips(s)} green squares on the end screen`;
    await s.press('Enter'); if (!await s.until(() => !s.bar('magenta') && near(ball(s), at), 90)) return 'Enter does not begin a new game';
    await s.step(10); if (pips(s)) return `the new game starts with ${pips(s)} green squares`;
  } },
];
/** Steps of 1/60 s for one thing the game does by itself: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> { const { at } = await begin(s), t = await roll(s, at, 4); fine(t); return t.frames; }
