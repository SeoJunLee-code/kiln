// Screen checks for the S2-type game in game/ (sealed spec S2, a lap race), written from the
// spec's text alone (its numbered lines; the sealed check list was not read). Only keys go in and
// only the screen comes out: in 3D that is the pinned text (lap, time, place, speed, the
// countdown) and the boxes the view draws. Each row names the spec lines it checks.
//   node src/cli.ts prove proof/ttvg/s2-min/game proof/ttvg/s2-min/checks.ts
import type { Checks, Player, Seen } from '../../../src/prove.ts';

const speed = (s: Seen): number | undefined => s.number(/Speed\s+(-?\d+)/);
const snip = (s: Seen): string => JSON.stringify(s.read().replace(/\n/g, ' | ').slice(0, 120));
/** From the title into the race, and past the countdown (3, 2, 1, Go: three seconds and a bit). */
const racing = (p: Player): Player => { p.tap('Enter'); p.until((s) => s.has(/^3$/), 3); p.until((s) => s.has('Go'), 5); return p; };

export default (c: Checks): void => {
  // Spec 12 and "done": started the engine's ordinary way, a title with the name and Press Enter, nothing printed.
  c.row(1, (p) => {
    const s = p.screen(), printed = p.started();
    if (printed.length) return p.fail(`starting printed: ${printed[0]}`);
    return s.has('Lap Race') && s.has('Press Enter') ? p.pass('title: Lap Race, Press Enter') : p.fail(snip(s));
  });
  // Spec 9: 3, 2, 1, Go in that order, and Up held all through it moves nothing before Go.
  c.row(2, (p) => {
    p.tap('Enter');
    if (!p.until((s) => s.has(/^3$/), 3)) return p.fail(`no 3 after Enter: ${snip(p.screen())}`);
    p.keyDown('ArrowUp');
    const seen: string[] = [];
    let moved = '';
    p.watch(3.2, (s) => {
      const call = ['3', '2', '1', 'Go'].find((x) => s.has(new RegExp(`^${x}$`)));
      if (call && seen.at(-1) !== call) seen.push(call);
      if (!s.has('Go') && (speed(s) ?? 0) !== 0) moved ||= `speed ${speed(s)} while ${call ?? '?'} showed`;
    });
    if (moved) return p.fail(moved);
    if (seen.join(',') !== '3,2,1,Go') return p.fail(`the countdown went ${seen.join(',')}`);
    p.wait(1);
    return (speed(p.screen()) ?? 0) > 0 ? p.pass(`3,2,1,Go, still until Go, then speed ${speed(p.screen())}`) : p.fail(`Up after Go: ${snip(p.screen())}`);
  });
  // Spec 2 and 10: Up speeds up to a top speed; the screen shows the lap, a time in tenths, a place and the speed.
  c.row(3, (p) => {
    racing(p).keyDown('ArrowUp');
    const at: number[] = [];
    p.watch(1.75, (s, ms) => { if (ms % 500 < 20) at.push(speed(s) ?? NaN); });
    const s = p.screen(), top = speed(s) ?? NaN;
    if (!(at.length > 2 && at.every((v, i) => i === 0 || v >= at[i - 1]) && top > at[0])) return p.fail(`speeds while Up was held: ${at.join(' ')}`);
    // (Half a second more: the straight ahead is about 30 units long.)
    p.wait(0.5);
    if (speed(p.screen()) !== top) return p.fail(`no top speed: ${top} then ${speed(p.screen())}`);
    const hud = [/Lap 1\/3/, /\b\d+\.\d s\b/, /\b(1st|2nd)\b/, /Speed \d+/].filter((m) => !s.has(m));
    return hud.length ? p.fail(`not shown: ${hud.join(' ')} in ${snip(s)}`) : p.pass(`speeds ${at.join(' ')}, top ${top}; ${snip(s)}`);
  });
  // Spec 2: with no key held it slows to a stop within a few seconds.
  c.row(4, (p) => {
    racing(p).hold('ArrowUp', 2);
    const was = speed(p.screen()) ?? 0;
    if (!p.until((s) => speed(s) === 0, 4)) return p.fail(`from ${was}, still ${speed(p.screen())} four seconds after letting go`);
    return was > 0 ? p.pass(`from ${was} to 0 within four seconds`) : p.fail(`never moved: ${snip(p.screen())}`);
  });
  // Spec 2: Down brakes, then reverses.
  c.row(5, (p) => {
    racing(p).hold('ArrowUp', 1.5);
    const was = speed(p.screen()) ?? 0;
    p.keyDown('ArrowDown').wait(0.25);
    const braking = speed(p.screen()) ?? NaN;
    p.wait(1.5);
    const back = speed(p.screen()) ?? NaN;
    return was > braking && braking >= 0 && back < 0 ? p.pass(`speed ${was}, braking ${braking}, then ${back}`) : p.fail(`speed ${was}, Down 0.25 s: ${braking}, 1.75 s: ${back}`);
  });
  // Spec 2: the car turns only while it moves. At rest, Left changes nothing on the screen (the view follows the car's heading).
  c.row(6, (p) => {
    racing(p).wait(1);
    const before = p.screen();
    p.hold('ArrowLeft', 1);
    const after = p.screen(), moved = after.moved(before).filter((m) => !m.item.pinned && (Math.abs(m.dx) > 1 || Math.abs(m.dy) > 1));
    // (The other car drives on: a thing or two may move. A turned view moves them all.)
    if (moved.length > 2 || speed(after) !== 0) return p.fail(`at rest Left moved ${moved.length} things, speed ${speed(after)}`);
    // Moving, Left turns the view with the car.
    p.hold('ArrowUp', 1).keyDown('ArrowUp');
    const straight = p.screen();
    p.hold('ArrowLeft', 0.5);
    const turned = p.screen().moved(straight).filter((m) => !m.item.pinned && Math.abs(m.dx) > 20);
    return turned.length > 2 ? p.pass(`still at rest; moving, Left swung ${turned.length} things sideways`) : p.fail('moving, Left did not turn the view');
  });
  // Spec 4: off the road its top speed is at most half the road's (the player starts at the road's left edge).
  c.row(7, (p) => {
    racing(p).keyDown('ArrowUp').wait(0.6).hold('ArrowLeft', 0.25).wait(3);
    const off = speed(p.screen()) ?? NaN;
    return off > 0 && off <= 6 ? p.pass(`on the rough ground, top ${off} of the road's 12`) : p.fail(`off the road: speed ${off}; ${snip(p.screen())}`);
  });
};
