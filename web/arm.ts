// The camera's arm (`eye wall=1`, the part `arm`): how far the camera may stand out along its
// offset before a solid comes between it and the entity. Only a game whose eye keeps clear of
// walls carries it. It is a function of the boxes as drawn, so a picture of a tick is the same
// headless and in play, and it changes nothing the simulation hashes.
import type { Box3 } from './mesh.ts';

/**
 * How far along the segment from `o` by `d` (0..1) a solid box first meets it, a tenth short; 1
 * when none does. A turned box (`q`) is met as it stands: the segment is turned back into its axes.
 * One the segment starts inside does not count, nor one whose greatest face is in line with the start
 * on an axis the segment does not move along.
 *
 * With `ease` (units), the camera starts to come in once a solid is within `ease` of where it would
 * stand, and within less of the line in proportion as it nears the entity (a cone, narrow at the
 * entity): the closer the solid comes to the line, the further in, all the way to the cone's edge
 * when the line meets it. So a solid that comes between draws the camera in over a span, never at once.
 */
export function reach(boxes: Box3[], o: number[], d: number[], ease: number): number {
  let near = 1;
  for (const b of boxes) {
    if (!b.wall) continue;
    let O = o, D = d;
    const q = b.q;
    if (q) {
      // v + w t + c x t, t = 2 c x v, with c the turn's axis reversed (as web/view3.ts undoes an `ik` box's turn).
      const l = Math.hypot(...q), c = q.map((n) => -n / l), x = (a: number[], e: number[]): number[] => [0, 1, 2].map((i) => a[(i + 1) % 3] * e[(i + 2) % 3] - a[(i + 2) % 3] * e[(i + 1) % 3]);
      const back = (v: number[]): number[] => { const t = x(c, v).map((n) => 2 * n), u = x(c, t); return v.map((n, i) => n - c[3] * t[i] + u[i]); };
      const m = b.p.map((p, i) => p + b.s[i] / 2);
      O = back(o.map((n, i) => n - m[i])).map((n, i) => n + m[i]);
      D = back(d);
    }
    // Where along the segment it first is within k * t of the box (t the share along it), or 2 if never.
    const at = (k: number): number => {
      let lo = 0, hi = 1;
      for (let i = 0; i < 6; i++) {
        const j = i & 1, L = b.p[i >> 1] - O[i >> 1], A = (j ? -1 : 1) * D[i >> 1] - k, B = j ? -L : L + b.s[i >> 1];
        if (A > 0) hi = Math.min(hi, B / A);
        else if (A < 0) lo = Math.max(lo, B / A);
        else if (B < 0 || (!j && !B)) return 2;
      }
      return lo < hi ? lo : 2;
    };
    const t0 = at(0), te = ease > 0 ? at(ease) : 2;
    if (!t0) continue;
    // The least k at which it is met: 0 if the line meets it.
    let k0 = 0, k1 = t0 > 1 && te <= 1 ? ease : 0;
    for (let n = 0; k1 && n < 16; n++) { const k = (k0 + k1) / 2; at(k) > 1 ? (k0 = k) : (k1 = k); }
    near = Math.min(near, te > 1 ? (t0 > 1 ? 1 : 0.9 * t0) : 1 - (1 - k1 / ease) * (1 - te * 0.9));
  }
  return near;
}

/**
 * The share of the offset `off` from `target` the camera stands at, and the share of its height
 * it keeps when that is less: against a wall there is no room behind the entity, only above it,
 * up to half the height and never into a ceiling. Beside the kept height, the camera is held
 * short of what is there too.
 */
export function clear(boxes: Box3[], target: number[], off: number[], ease: number): number[] {
  const near = reach(boxes, target, off, ease), hold = Math.min(0.5, reach(boxes, target, [0, off[1], 0], ease));
  return [near < hold ? Math.min(near, reach(boxes, [target[0], target[1] + off[1] * hold, target[2]], [off[0], 0, off[2]], ease)) : near, hold];
}
