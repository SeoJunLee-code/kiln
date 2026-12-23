import type { Patch } from '../look.ts';
import { inside, Unreached, type Check, type Stage } from '../stage.ts';

const ball = (s: Stage): Patch | undefined => s.of('yellow').find((p) => Math.max(p.w, p.h) <= 34 && p.area >= 60);
const lives = (s: Stage): number => inside(s.all, 'green', 0, 0, 960, 44).length;
const score = (s: Stage): number => inside(s.all, 'blue', 0, 0, 960, 44).reduce((n, p) => n + p.w, 0);
const flippers = (s: Stage): Patch[] => s.of('cyan').filter((p) => p.cy > 250).slice(0, 2).sort((a, b) => a.cx - b.cx);
/** All of them, and those with their middle in the upper half: one right on the line of 270 is seen a hair above or below it, as the ball covers it. */
const anywhere = (s: Stage): Patch[] => s.of('orange').filter((p) => p.area > 150);
const bumpers = (s: Stage): Patch[] => anywhere(s).filter((p) => p.cy < 275);

interface Seen { x: number; y: number; score: number; bumpers: Patch[]; frame: number }
/** Shoot the waiting ball and watch it until it is lost, for at most `most` frames, or until `each`, which may press keys, says it is enough. */
async function shoot(s: Stage, most: number, every: number, each?: (b: Patch) => Promise<boolean>): Promise<{ seen: Seen[]; lost: boolean }> {
  const had = lives(s), seen: Seen[] = [], began = s.frames;
  await s.press('Space', 6); await s.look();
  while (s.frames - began < most) {
    const b = ball(s);
    if (b) { seen.push({ x: b.cx, y: b.cy, score: score(s), bumpers: anywhere(s), frame: s.frames }); if (await each?.(b)) return { seen, lost: false }; }
    if (s.bar('magenta') || lives(s) < had) return { seen, lost: true };
    await s.step(every);
  }
  return { seen, lost: false };
}
async function begin(s: Stage): Promise<void> { await s.start(); await s.step(20); if (!ball(s)) throw new Unreached('no yellow ball'); }

export const checks: Check[] = [
  { says: 'title screen, Enter starts the game', run: (s) => s.titled() },
  { says: 'one ball that waits, three green squares, no score, bumpers, two flippers', async run(s) {
    await begin(s); const b = ball(s)!;
    if (s.of('yellow').length !== 1) return `${s.of('yellow').length} yellow things`;
    if (b.w < 12 || b.w > 26 || Math.abs(b.w - b.h) > 4) return `the ball is ${Math.round(b.w)} x ${Math.round(b.h)} pixels`;
    if (lives(s) !== 3) return `${lives(s)} green squares`;
    if (score(s)) return 'a blue bar at the start';
    if (bumpers(s).length < 3) return `${bumpers(s).length} orange bumpers in the upper half`;
    if (flippers(s).length !== 2) return `${flippers(s).length} cyan flippers in the lower half`;
    await s.step(90); const n = ball(s);
    if (!n || Math.hypot(n.cx - b.cx, n.cy - b.cy) > 6) return 'the ball does not wait for Space';
  } },
  { says: 'Space shoots the ball up to the bumpers', async run(s) {
    await begin(s); const from = ball(s)!, low = Math.max(...bumpers(s).map((p) => p.y + p.h)), { seen } = await shoot(s, 300, 4, async (b) => b.cy <= low), top = Math.min(...seen.map((p) => p.y));
    if (from.cy - top < 120) return `the ball goes up ${Math.round(from.cy - top)} pixels`;
    if (top > low) return 'the ball does not get as high as the bumpers';
  } },
  { says: 'the ball falls faster and faster', async run(s) {
    await begin(s);
    for (let n = 0; n < 2; n++) {
      const { seen } = await shoot(s, 400, 3);
      for (let i = 0; i + 6 < seen.length; i++) {
        const w = seen.slice(i, i + 7), d = w.slice(1).map((p, j) => p.y - w[j].y);
        if (d.every((v, j) => v > 0 && (!j || v >= d[j - 1] - 0.6)) && d[5] - d[0] > 1.2 && d[5] > 5) return;
      }
      await s.step(60); if (s.bar('magenta') || !ball(s)) break;
    }
    return 'the ball is never seen to speed up on its way down';
  } },
  { says: 'Left holds up the left flipper, Right the right one', async run(s) {
    await begin(s);
    for (const [key, i] of [['Left', 0], ['Right', 1]] as const) {
      const was = flippers(s);
      if (was.length !== 2) throw new Unreached('no two cyan flippers');
      await s.hold(key); await s.step(20); const up = flippers(s);
      if (up.length !== 2 || was[i].cy - up[i].cy < 5) return `${key} does not raise its flipper`;
      if (Math.abs(was[1 - i].cy - up[1 - i].cy) > 3) return `${key} moves the other flipper too`;
      await s.step(30); if (Math.abs(flippers(s)[i].cy - up[i].cy) > 3) return `the flipper does not stay up while ${key} is held`;
      await s.letGo(key); await s.step(30); if (Math.abs(flippers(s)[i].cy - was[i].cy) > 3) return `the flipper does not go back when ${key} is let go`;
    }
  } },
  { says: 'the blue bar grows when the ball meets a bumper, and only then; the ball is pushed away', async run(s) {
    await begin(s); let hits = 0;
    for (let n = 0; n < 3; n++) {
      const { seen } = await shoot(s, 1800, 3);
      for (let i = 1; i < seen.length; i++) {
        const more = seen[i].score - seen[i - 1].score;
        if (more < -1) return 'the blue bar gets shorter';
        if (more < 1) continue;
        if (more < 4) return `the bar grows by ${more.toFixed(0)} pixels`;
        const near = seen.slice(Math.max(0, i - 4), i + 2).some((p) => p.bumpers.some((b) => Math.hypot(p.x - b.cx, p.y - b.cy) < Math.max(b.w, b.h) / 2 + 45));
        if (!near) return 'the bar grows with no bumper near the ball';
        hits++;
      }
      if (hits >= 2) return;
      await s.step(60); if (s.bar('magenta') || !ball(s)) break;
    }
    return hits ? undefined : 'three balls and the blue bar never grew';
  } },
  { says: 'a lost ball takes a green square and a new one waits; the third ends the game; Enter begins anew', async run(s) {
    await begin(s); const at = ball(s)!;
    for (let left = 2; left >= 0; left--) {
      const { seen, lost } = await shoot(s, 2700, 6);
      if (seen.some((p) => p.x < 0 || p.x > 960 || p.y < 0)) return 'the ball leaves the table';
      if (!lost) { const end = seen.slice(-20), dx = Math.max(...end.map((p) => p.x)) - Math.min(...end.map((p) => p.x)), dy = Math.max(...end.map((p) => p.y)) - Math.min(...end.map((p) => p.y)); return dx + dy < 8 ? 'the ball gets stuck' : 'the ball is not lost in 45 seconds without the flippers'; }
      if (left) {
        await s.step(90); const b = ball(s);
        if (lives(s) !== left) return `${lives(s)} green squares after ${3 - left} lost`;
        if (!b || Math.hypot(b.cx - at.cx, b.cy - at.cy) > 12) return 'no new ball waits at the start';
      } else if (!await s.until(() => s.bar('magenta'), 180)) return 'no end screen after the third ball';
    }
    await s.press('Enter');
    if (!await s.until(() => !s.bar('magenta') && !!ball(s), 90)) return 'Enter does not begin a new game';
    await s.step(10); if (lives(s) !== 3 || score(s)) return `the new game has ${lives(s)} green squares and a score of ${score(s)}`;
  } },
  { says: 'a flipper shoots the ball back up', async run(s) {
    await begin(s); const [l, r] = flippers(s), top = Math.min(l.y, r.y);
    if (!l || !r) throw new Unreached('no two cyan flippers');
    const over = (b: Patch): boolean => b.cx > l.x + 0.35 * l.w && b.cx < r.x + 0.65 * r.w, b0 = ball(s)!;
    let best = 0;
    for (let n = 0; n < 3 && best < 100; n++) {
      let up = 0, low = b0, was = b0, aside = false;
      await shoot(s, 1500, 2, async (b) => {
        const near = b.cy > top - 40 && b.cy < Math.max(l.y + l.h, r.y + r.h) + 10 && over(b);
        // Only a ball on its way down: one that rises already, off a wall, would go on without a flipper.
        const down = b.cy > was.cy; was = b;
        if (near && down && !up) { for (const k of ['Left', 'Right']) await s.hold(k); up = s.frames; low = b; aside = false; }
        if (up && b.cy > low.cy) low = b;
        // Thrown up from over the inner two thirds of the flippers. One that rolls over them, still or held up like a ramp, and leaves them to the side
        // before it has risen 60 pixels goes as high off the wall there, whatever they do.
        if (up && low.cy - b.cy < 60 && !over(b)) aside = true;
        if (up && !aside && over(low)) best = Math.max(best, low.cy - b.cy);
        if (up && s.frames - up > 24) { for (const k of ['Left', 'Right']) await s.letGo(k); up = 0; }
        return best >= 100;
      });
      for (const k of ['Left', 'Right']) await s.letGo(k);
      await s.step(60); if (s.bar('magenta')) break;
    }
    if (best < 100) return `after a flip the ball goes up at most ${Math.round(best)} pixels`;
  } },
];
/** Steps of 1/60 s for one thing the game does by itself: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> { await begin(s); const at = ball(s)!, { seen } = await shoot(s, 300, 1), i = seen.findIndex((p, n) => n > 0 && p.y < at.cy - 60 && p.y > seen[n - 1].y); if (i < 0) throw new Unreached('the ball is not seen to turn back down'); return seen[i].frame - seen[0].frame; /* up to where it first turns: what follows is another way every time */ }
