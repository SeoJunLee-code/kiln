// Gamepads in full (the part `pad`, src/build.ts): a game with a `pad` component ships this. What it adds to the
// standard layout of every build (web/player.ts: d-pad or left stick past half way, buttons 0, 1 and 9):
//   - analog values: the stick (sx, sy) with a round dead zone and the two triggers (lt, rt), quantised to
//     hundredths here, on the page, and recorded as an input line `TICK [N:]pad SX SY LT RT` (src/sim.ts) only
//     when they change; the simulation reads what the line says, so a replay is the same on every OS;
//   - remapping: `pad map=ACTION:SOURCE,...` binds actions, keys, the page's pause, restart and mute, and the
//     analog values to buttons and axes; the component is state, so a script changes the map while the game runs;
//   - rumble on events, and a pad per player.
// Nothing in the simulation depends on this file: what reaches it is the recorded input.
import type { World } from './world.ts';

/** What a pad has, as the Gamepad API gives it (a test hands in a plain object). */
export interface PadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value?: number }[];
  vibrationActuator?: { playEffect(kind: string, o: Record<string, number>): unknown } | null;
}

/** The page's own buttons a pad can press (web/index.html): not input, never recorded. */
export const PAGE = ['pause', 'restart', 'mute'];
/** The analog values: the stick's two axes (sources: axis N, -N turned round) and the triggers (button N's value). */
export const ANALOG = ['sx', 'sy', 'lt', 'rt'];
/** The standard layout: the d-pad, the left stick past half way, A, B and Start; the left stick and the triggers. */
export const STANDARD = 'left:14,left:-0,right:15,right:+0,up:12,up:-1,down:13,down:+1,a:0,b:1,enter:9,sx:0,sy:1,lt:6,rt:7';

/** What a source reads, so that a map's use of it takes it from the standard action that had it: one way of an axis
 *  (`+2`), a button (`b2`), an axis as a whole for sx and sy (`a2`), a button's value for lt and rt (`v2`). */
const where = (action: string, s: string): string => (/^[+-]/.test(s) && action[0] !== 's' ? s : (action === 'sx' || action === 'sy' ? 'a' : action === 'lt' || action === 'rt' ? 'v' : 'b') + s.replace(/^-/, ''));

/**
 * The bindings of a map, with the standard layout under it: an action the map names keeps only what the map gives
 * it (`left:-` none), and a button or axis the map uses is taken from the standard action that had it.
 */
export function bindings(map: string): [action: string, source: string][] {
  const own = map ? map.split(',').map((e) => e.split(':') as [string, string]) : [];
  const named = new Set(own.map(([a]) => a)), used = new Set(own.filter(([, s]) => s !== '-').map(([a, s]) => where(a, s)));
  const base = STANDARD.split(',').map((e) => e.split(':') as [string, string]).filter(([a, s]) => !named.has(a) && !used.has(where(a, s)));
  return [...own.filter(([, s]) => s !== '-'), ...base];
}

// Only `check` asks this (src/lint.ts): a build leaves it out.
/*play*/
/** Why a pad's fields are wrong, or undefined. `names`: the actions and keys a game has (src/sim.ts INPUTS). */
export function padError(c: { map: string; dead: number; rumble: string; player: number }, names: readonly string[]): string | undefined {
  for (const e of c.map ? c.map.split(',') : []) {
    const [a, s, more] = e.split(':');
    if (more !== undefined || s === undefined) return `map entry '${e}' must be ACTION:SOURCE (e.g. a:2, right:+0, pause:9, sx:2, left:-)`;
    if (!names.includes(a) && !PAGE.includes(a) && !ANALOG.includes(a)) return `map: unknown action '${a}' (valid: ${names.slice(0, 7).join(' ')}, a key, mouse, ${PAGE.join(' ')}, ${ANALOG.join(' ')})`;
    if (s !== '-' && !(ANALOG.includes(a) ? (a[0] === 's' ? /^-?\d{1,2}$/ : /^\d{1,2}$/) : /^[+-]?\d{1,2}$/).test(s)) {
      return `map: '${s}' is not a source for ${a} (${a[0] === 's' ? 'an axis N or -N' : a[1] === 't' ? 'a button N' : 'a button N, an axis +N or -N'}, or - for none)`;
    }
  }
  if (!(c.dead >= 0 && c.dead < 65536)) return `dead must be 0 to below 1`;
  if (c.player < 1 || c.player > 64) return `player must be 1 to 64`;
  for (const e of c.rumble ? c.rumble.split(',') : []) {
    const [ev, s, t, w, more] = e.split(':').map((v, i) => (i ? Number(v) : v)) as [string, number, number, number?, unknown?];
    const share = (v: number | undefined): boolean => v === undefined || (v >= 0 && v <= 1);
    if (!ev || more !== undefined || !share(s) || s === undefined || !(t > 0 && t <= 10) || !share(w)) return `rumble entry '${e}' must be EVENT:STRONG:SECONDS[:WEAK], strengths 0 to 1, up to 10 seconds`;
  }
  return undefined;
}
/*/play*/

/** To hundredths, with no -0: what the input line says is exactly what the page held. */
const hundredths = (v: number): number => Math.round(v * 100) / 100 || 0;

/**
 * What a pad holds under a map: the actions pressed (an axis past half way) and the analog values sx sy lt rt.
 * The stick's dead zone is round (`dead` of its full throw is rest, and the rest is stretched to 0..1, no further
 * than 1 along any way); each trigger's is its own. `turn`: what an arrow is in the view (a 3D view turns them),
 * so the stick goes the way the arrows go.
 */
export function readPad(p: PadLike, map: string, dead: number, turn: (k: string) => string = (k) => k): { on: string[]; v: number[] } {
  const on: string[] = [], v = [0, 0, 0, 0];
  for (const [a, s] of bindings(map)) {
    const n = +s.replace(/^[+-]/, ''), i = ANALOG.indexOf(a);
    if (i >= 0) v[i] = i < 2 ? (s[0] === '-' ? -1 : 1) * (p.axes[n] ?? 0) : p.buttons[n]?.value ?? +!!p.buttons[n]?.pressed;
    else if (s[0] === '+' ? (p.axes[n] ?? 0) > 0.5 : s[0] === '-' ? (p.axes[n] ?? 0) < -0.5 : p.buttons[n]?.pressed) if (!on.includes(a)) on.push(a);
  }
  const len = Math.hypot(v[0], v[1]), k = len > dead ? Math.min(1, (len - dead) / (1 - dead)) / len : 0;
  // Right and down as the view has them.
  const dir = (a: string): number[] => ({ left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] })[turn(a)] ?? [0, 0];
  const r = dir('right'), d = dir('down'), x = v[0] * k, y = v[1] * k;
  v[0] = hundredths(x * r[0] + y * d[0]);
  v[1] = hundredths(x * r[1] + y * d[1]);
  for (const i of [2, 3]) v[i] = hundredths(v[i] > dead ? (v[i] - dead) / (1 - dead) : 0);
  return { on, v };
}

/** What makes a rumble: the first entry for this event, as [strong, weak, milliseconds], or null. */
export function rumbleOf(spec: string, event: string): [number, number, number] | null {
  for (const e of spec ? spec.split(',') : []) {
    const [ev, s, t, w] = e.split(':');
    if (ev === event) return [+s, w === undefined ? +s : +w, Math.round(+t * 1000)];
  }
  return null;
}

/** What the page lends the pad: the world, its press and its record of a line, the 3D view's turn and stick, and waking sound. */
export interface PadHooks {
  world(): World;
  press(key: string, down: boolean): void;
  put(line: string): void;
  turn(k: string): string;
  stick(x: number, y: number, ms: number): void;
  wake(): void;
}

/** The page's pads: asked once a frame (`frame`), rumbled on events (`rumble`), let go of on a restart (`clear`). */
export function makePad(h: PadHooks): { frame(ms: number): void; rumble(event: string): void; clear(): void } {
  let was = new Set<string>(), page = new Set<string>();
  // The analog line last put for a player, with the tick it was put at.
  let said: Record<number, [number, string]> = {};
  const pads = (): PadLike[] => [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p) as PadLike[];
  return {
    frame(ms) {
      const w = h.world(), list = pads(), now = new Set<string>(), down = new Set<string>();
      for (const id of w.query('pad')) {
        const c = w.get(id, 'pad')!, n = c.player as number, p = list[n - 1];
        if (n === 1 && p) h.stick(p.axes[2] ?? 0, p.axes[3] ?? 0, ms);
        const r = p ? readPad(p, c.map as string, (c.dead as number) / 65536, h.turn) : { on: [], v: [0, 0, 0, 0] };
        for (const a of r.on) PAGE.includes(a) ? down.add(a) : now.add(n === 1 ? a : `${n}:${a}`);
        // Only a change is recorded: against the line put this tick, or else what the world holds.
        const fx = r.v.map((x) => Math.round(x * 65536)), last = said[n];
        if (last?.[0] === w.tick ? last[1] === `${fx}` : `${fx}` === `${[c.sx, c.sy, c.lt, c.rt]}`) continue;
        said[n] = [w.tick, `${fx}`];
        h.put(`${n === 1 ? '' : `${n}:`}pad ${r.v.join(' ')}`);
      }
      for (const k of new Set([...was, ...now])) if (was.has(k) !== now.has(k)) { if (now.has(k)) h.wake(); h.press(k, now.has(k)); }
      was = now;
      // The page's buttons, once each time the pad's button goes down.
      for (const a of down) if (!page.has(a)) document.getElementById(a)?.click();
      page = down;
    },
    rumble(event) {
      const w = h.world(), list = pads();
      for (const id of w.query('pad')) {
        const c = w.get(id, 'pad')!, r = rumbleOf(c.rumble as string, event);
        if (r) void list[(c.player as number) - 1]?.vibrationActuator?.playEffect('dual-rumble', { startDelay: 0, duration: r[2], strongMagnitude: r[0], weakMagnitude: r[1] });
      }
    },
    clear() { was = new Set(); said = {}; },
  };
}
