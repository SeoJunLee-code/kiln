// The scene that uses object.glb: a floor with a kerb, the thing standing in the middle of it, a person on its
// left who is stopped by it walking right, and a goal behind it that is reached by going round.
//
// Everything is worked out from the size of the thing, with + - * / and sqrt only, and written as short decimals:
// the state is the same on every OS. The spec's names are not written, so no name can break the scene.
import { COLORS, type Spec } from './spec.ts';

/** A person beside a thing of ordinary size: height, width and depth, and walking speed a second. */
const TALL = 1.6, WIDE = 0.5, SPEED = 4;
/** Things up to this long meet a person of full size; a longer one a bigger person, and one under SHORT a smaller one. */
const LONG = 20, SHORT = 0.5;
/** solve tells places apart to 1/64 of a unit and finds the way on a grid of 0.5: a scene for something tiny is kept this big. */
const LEAST = 0.12, LANE = 1.5;
/** A number of a scene is under 32768, and the floor and the camera reach past the thing. */
const MOST_LONG = 5000, MOST_NUMBER = 30000;
/** The longest the walk round may take when nothing is wasted, and the ticks an expect may wait (the contract's most). */
const WALK_S = 8, MOST = 1800;
/** The views to choose from: degrees, and the sine and the tangent of half of them. The engine draws from 0.1 to 200 away. */
const VIEWS = [[45, 0.38268, 0.41421], [75, 0.60876, 0.76733], [100, 0.76604, 1.19175]] as const, FAR = 190;
/** The way the camera looks from, as a direction: a little to the left, above, in front (length 1). */
const FROM = [-0.14, -0.42, 0.89666] as const;

/** A length as the scene keeps it: a plain decimal, never an exponent. */
const n = (v: number): string => { const s = v.toFixed(5).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const line = (...v: number[]): string => v.map(n).join(' ');

export function sceneOf(size: [number, number, number], spec: Spec): string {
  const [w, h, d] = size, long = Math.max(w, h, d);
  if (![w, h, d].every((v) => Number.isFinite(v) && v > 0)) throw new RangeError(`a thing of size ${size.join(' x ')} has no scene`);
  if (long > MOST_LONG) throw new RangeError(`a thing ${long} m long is too big for a scene (${MOST_LONG} m at most)`);
  const k = long > LONG ? long / LONG : Math.min(1, Math.max(LEAST, long / SHORT)), tall = TALL * k, wide = WIDE * k;
  // Clear floor on every side of the thing, wide enough to walk round it, then the kerb.
  const lane = Math.max(LANE, 2.6 * k), kerb = 0.3 * k, X = w / 2 + lane, Z = d / 2 + lane;
  const start = -w / 2 - 1.2 * k - wide, goal = w / 2 + k, pad = 0.8 * k;
  // Out to the side, along, and back to the middle.
  const round = 2 * (d / 2 + wide) + (goal - start), speed = Math.max(SPEED * k, round / WALK_S);
  const by = Math.min(MOST, Math.max(600, Math.ceil(round / speed) * 180));

  // The camera sees the whole thing (the ball round it), and the person and the goal beside it on a wide screen.
  const R = Math.max(Math.sqrt(w * w + h * h + d * d) / 2, tall / 2);
  const away = ([, sin, tan]: typeof VIEWS[number]): number => Math.max((R * 1.08) / sin, (goal + pad + k / 2) / (tan * 1.5) + d / 2);
  const view = VIEWS.find((v) => away(v) + R <= FAR) ?? VIEWS[VIEWS.length - 1], dist = away(view);

  // Colours the thing does not have, so that it stands out.
  const used = new Set(spec.parts.map((p) => p.color));
  const free = (names: string[]): string => { const c = names.find((x) => !used.has(x)) ?? names[0]; used.add(c); return COLORS[c]; };
  const person = free(['orange', 'blue', 'red', 'purple', 'pink']), end = free(['green', 'yellow', 'pink', 'purple', 'blue']);

  const thing = (name: string, pos: number[], box: number[], ...rest: string[]): string => [`entity ${name}`, `  pos ${line(...pos)}`, `  box ${line(...box)}`, ...rest.map((r) => `  ${r}`), ''].join('\n');
  const edge = (name: string, pos: number[], box: number[]): string => thing(name, pos, box, 'solid', 'sprite color=#8d8371');
  return [
    '# Walk round the thing to the goal behind it: walking straight on, it stands in the way. 1 = 1 m.',
    `world hz=60 gravity=0,${n(30 * k)}`,
    '',
    thing('player', [start, -tall, -wide / 2], [wide, tall, wide], 'vel', 'body', `ctrl ${n(speed)} plane=xz`, `sprite color=${person}`),
    thing('object', [-w / 2, -h, -d / 2], [w, h, d], 'solid', 'sprite mesh=object.glb'),
    thing('goal', [goal, -pad / 10, -pad / 2], [pad, pad / 10, pad], `sprite color=${end}`),
    thing('floor', [-X - kerb, 0, -Z - kerb], [2 * (X + kerb), k, 2 * (Z + kerb)], 'solid', 'sprite color=#cbbb9f'),
    edge('kerb_left', [-X - kerb, -kerb, -Z - kerb], [kerb, kerb, 2 * (Z + kerb)]),
    edge('kerb_right', [X, -kerb, -Z - kerb], [kerb, kerb, 2 * (Z + kerb)]),
    edge('kerb_back', [-X, -kerb, -Z - kerb], [2 * X, kerb, kerb]),
    edge('kerb_front', [-X, -kerb, Z], [2 * X, kerb, kerb]),
    ['entity view', `  pos ${line(0, -Math.max(h, tall) / 2, 0)}`, `  eye ${line(...FROM.map((v) => v * dist))} fov=${view[0]}`, `  sky #cfe0ee fog=${n(Math.min(MOST_NUMBER, Math.max(60, dist * 10)))}`, ''].join('\n'),
    `expect reach player goal by ${by}`,
    '',
  ].join('\n');
}
