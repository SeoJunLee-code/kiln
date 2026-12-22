// Words and pictures of a 3D scene that nobody can see (K331): inside a wall, cut by one, behind the camera, or too small to
// read. Said of the scene as it starts, and only of what stays as it is: neither it nor what hides it moves, and no script
// runs that could move them. What a camera that moves may yet come to is not said.
import { ONE } from './fx.ts';
import type { Scene } from './scene.ts';
import { boundsOf, depthIn, screenOf } from './screen.ts';
import { LETTER } from './sign.ts';
import type { World } from './world.ts';

export interface SignFault { id: number; say: string; fix: string }

/** What moves an entity, or may take it away or put it elsewhere. */
const MOVES = ['vel', 'push', 'rigid', 'parent', 'tween', 'nav', 'pace', 'car', 'face', 'ik', 'joint', 'keep', 'stay'];
const still = (w: World, id: number): boolean => id < 0 || (!MOVES.some((c) => w.has(id, c)) && !w.get(id, 'rot')?.spin && !['sx', 'sy', 'sz'].some((k) => w.get(id, 'quat')?.[k]));

/** Letters smaller than this many pixels, on a view 600 high, are not read. */
const LEAST = 7, HIGH = 600;

export function signFaults(scene: Scene): SignFault[] {
  const w = scene.world, eye = w.query('eye', 'pos')[0], out: SignFault[] = [];
  if (eye === undefined || scene.uses.length || !(w.query('label').length || w.query('sprite').some((id) => w.get(id, 'sprite')!.image))) return out;
  // As wide as four of its height: what is outside of that is outside of any screen.
  const s = screenOf(w, boundsOf(w), { width: HIGH * 4, height: HIGH }), e = w.get(eye, 'eye')!, fixed = !e.drag && !w.has(eye, 'car'), stays = fixed && still(w, eye);
  // What an action may take away hides nothing for good.
  const gone = new Set<number>(), acts = ['trigger', 'button', 'timer', 'when', 'anim'];
  for (const c of acts) for (const id of w.query(c)) for (const a of `${w.get(id, c)!.action ?? w.get(id, c)!.clips}`.split(/[+!,>]/)) {
    if (a === 'despawn-self') gone.add(id);
    if (a === 'despawn-other') for (const o of w.match(w.get(id, c)!.target as string)) gone.add(o);
    if (a.startsWith('despawn:')) for (const o of w.match(a.slice(8))) gone.add(o);
  }
  const name = (id: number): string => (id < 0 ? 'the tiles' : `'${w.names[id]}'`);
  for (const g of s.signs!) {
    if (!still(w, g.id) || w.has(g.id, 'menu') || g.c.some((v) => !isFinite(v))) continue;
    // How far a solid is from its middle along an axis: what is further than its size cannot reach it.
    const size = Math.hypot(g.w, g.h), apart = (b: NonNullable<typeof s.solids>[number], i: number): number => Math.abs(g.c[i] - b.c[i]) - (b.q ? Math.hypot(b.half[0], b.half[1], b.half[2]) : b.half[i]);
    const what = g.image ? `the picture of '${w.names[g.id]}'` : `the label of '${w.names[g.id]}'`, by = s.solids!.filter((b) => b.id !== g.id && apart(b, 0) < size && apart(b, 1) < size && apart(b, 2) < size && !gone.has(b.id) && still(w, b.id));
    const near = (p: number[], least: number): number | undefined => by.find((b) => depthIn(b, p) > least)?.id;
    const at = (a: number, b: number): number[] => g.c.map((v, i) => v + g.x[i] * g.w * a + g.y[i] * g.h * b), grid = [-0.42, 0, 0.42].flatMap((a) => [-0.42, 0, 0.42].map((b) => at(a, b)));
    // A flat one is on the side of its box the camera is before: one that moves may come to see the other, which is then asked too.
    // One that faces a camera that can be turned may be turned any way: it has to lie as deep as it reaches.
    const b = w.get(g.id, 'box'), p = w.get(g.id, 'pos')!, mid = [[p.x, b?.w], [p.y, b?.h], [p.z, b?.d]].map(([at, size]) => (+at! + +(size ?? 0) / 2) / ONE);
    const deep = !g.flat && !fixed ? [near(g.c, size / 2)] : (!g.flat || stays ? grid : [...grid, ...grid.map((q) => q.map((v, i) => v - 2 * (g.c[i] - mid[i])))]).map((q) => near(q, 0));
    if (deep.every((id) => id !== undefined)) {
      out.push({ id: g.id, say: `${what} is inside ${name(deep[0]!)}, where nobody sees it`, fix: g.flat ? `move '${w.names[g.id]}' until its face is outside ${name(deep[0]!)}` : `move '${w.names[g.id]}' out of ${name(deep[0]!)}, or pin pos (over everything: guide sign)` });
      continue;
    }
    // It is cut where the way from its middle to there goes through something.
    const cut = grid.map((p) => Array.from({ length: 16 }, (_, k) => near(p.map((v, i) => g.c[i] + (v - g.c[i]) * (k + 1) / 16), 0.02)).find((id) => id !== undefined)).filter((id) => id !== undefined);
    if (g.image && !g.flat && fixed && cut.length > 1) {
      out.push({ id: g.id, say: `${what} faces the camera, so it leans into ${name(cut[0]!)}, which cuts it`, fix: `flat=1 on its sprite draws it on its box (a poster on a wall); or stand it further from ${name(cut[0]!)}` });
      continue;
    }
    if (!stays) continue;
    const { e: from, f, x, up } = s.camera!.cam, d = g.c.map((v, i) => v - from[i]), dot = (a: number[]): number => a[0] * d[0] + a[1] * d[1] + a[2] * d[2], z = dot(f), r = Math.hypot(g.w, g.h) / 2, t = Math.tan((s.camera!.fov * Math.PI) / 360);
    if (z + r < 0.1) out.push({ id: g.id, say: `${what} is behind the camera, which does not move`, fix: 'eye X Y Z is where the camera is, from its entity: it looks from there at the entity' });
    else if (Math.abs(dot(x)) - r > (z + r) * t * 4 || Math.abs(dot(up)) - r > (z + r) * t) out.push({ id: g.id, say: `${what} is outside of what the camera sees, and neither moves`, fix: `move '${w.names[g.id]}' or the eye` });
    else if (g.lines) {
      const px = (g.em * HIGH) / 2 / t / z;
      // On its board the size is the board's: a larger font would not fit it.
      if (px < LEAST) out.push({ id: g.id, say: `${what} is drawn ${px.toFixed(0)} pixels high on a view 600 high, too small to read, and neither it nor the camera moves`, fix: g.flat && w.has(g.id, 'box') && g.em < ((w.get(g.id, 'font')?.size as number) ?? LETTER * ONE) / ONE - 0.01 ? 'a larger box or fewer words' : `under it: font ${Math.ceil((g.em * 14 * 10) / px) / 10}` });
    }
  }
  return out;
}
