// How far a physics backend let joints open and resting bodies sink into each other, for `kiln test`: what an eye sees as a
// loose arm or a sagging pile, no expect line asks for. What is over a small part of the body's size is said with the two
// numbers: as it is, and with twice the sub-steps (`world substeps=`), which the scene is played again for. The tools only.
import { ONE } from './fx.ts';
import type { JointDesc, Link } from './physics.ts';
import { jointDesc } from './rigid.ts';
import { MOST_SUBSTEPS } from './world.ts';
import type { World } from './world.ts';

/** From how much of the smaller body's longest side on it is said: a joint open so far at any tick, a body at rest so deep in another at the end. */
export const SEEN = 0.02;
/** A body slower than this, in units a second, is at rest enough: one that lands is deep for a tick or two whatever holds it. */
const SLOW = 0.5;
/** The joints that hold two points together (a spring may stretch; a slider goes along). */
const HELD = ['hinge', 'ball', 'fixed', 'rope'];

export interface Worst { name: string; at: number; tick: number; size: number }
/** Looks at a world after each tick of a run (`look`, also before the first), and at its end (`sunk`). */
export class Strain {
  joint: Worst | undefined;
  private made = new Map<number, { of: unknown; d: JointDesc }>();
  private a = new Float64Array(13);
  private b = new Float64Array(13);

  look(w: World): void {
    if (!w.physics) return;
    const link = w.link as Link | undefined;
    for (const id of w.query('joint', 'rigid')) {
      const j = w.get(id, 'joint')!;
      if (!HELD.includes(j.kind as string)) continue;
      const to = j.to === 'world' ? null : w.ids.get(j.to as string), of = link?.joints.get(id)?.made, had = this.made.get(id);
      // Where its two ends are on the bodies is known when it is made: a joint of the scene before the first tick, one a script made as it is first seen.
      if (to === undefined) continue;
      if (!had || (of && had.of && had.of !== of)) { this.made.set(id, { of, d: jointDesc(w, id, to) }); continue; }
      had.of ??= of;
      if (!link || !of || !link.kinds.has(id)) continue;
      link.world.read(id, this.a);
      if (to === null) this.b.set([0, 0, 0, 0, 0, 0, 1]); else link.world.read(to, this.b);
      const p = point(this.a, had.d.anchorA), q = point(this.b, had.d.anchorB);
      const gap = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) - (j.kind === 'rope' ? had.d.length : 0), size = Math.min(side(w, id), to === null ? Infinity : side(w, to));
      if (gap / size > (this.joint ? this.joint.at / this.joint.size : SEEN)) this.joint = { name: w.names[id]!, at: gap, tick: w.tick, size };
    }
  }

  /** The body that lies deepest in another now, for its size, if any is over `SEEN`. */
  sunk(w: World): Worst | undefined {
    const link = w.link as Link | undefined, out = [0, 0, 0, 0];
    let worst: Worst | undefined;
    if (link) for (const [id, kind] of link.kinds) {
      if (kind !== 'dynamic' || w.names[id] == null) continue;
      link.world.read(id, this.a);
      if (Math.hypot(this.a[7], this.a[8], this.a[9]) > SLOW) continue;
      link.world.contacts(id, out);
      const size = side(w, id);
      if (out[3] / size > (worst ? worst.at / worst.size : SEEN)) worst = { name: w.names[id]!, at: out[3], tick: w.tick, size };
    }
    return worst;
  }
}

/** The longest side of a body's box. */
function side(w: World, id: number): number {
  const b = w.get(id, 'box');
  return b ? Math.max(b.w as number, b.h as number, w.physics === 'box2d' ? 0 : b.d as number) / ONE : 1;
}
/** Where a point of a body is, in the world: its centre and turn as `read` gives them. */
function point(s: Float64Array, p: number[]): number[] {
  const [x, y, z] = p, [a, b, c, w] = [s[3], s[4], s[5], s[6]], e = 2 * (b * z - c * y), f = 2 * (c * x - a * z), g = 2 * (a * y - b * x);
  return [s[0] + x + w * e + b * g - c * f, s[1] + y + w * f + c * e - a * g, s[2] + z + w * g + a * f - b * e];
}
const put = (n: number): string => (n < 0.0995 ? n.toPrecision(2) : n.toFixed(2));

/**
 * What `kiln test` says of a run in which something opened or sank and more sub-steps hold it better, or nothing. `again` plays
 * the scene once more with this many and gives how it went then: what they do not help is not said, as no word of the scene does.
 */
export function strained(w: World, s: Strain, again: (substeps: number) => { world: World; strain: Strain }): string[] {
  const deep = s.sunk(w), twice = 2 * w.substeps;
  if (!s.joint && !deep || twice > MOST_SUBSTEPS) return [];
  const { world, strain } = again(twice), lines: string[] = [];
  const then = (was: Worst, now: Worst | undefined): string | undefined => {
    const at = now?.at ?? SEEN * was.size;
    return at > 0.8 * was.at ? undefined : `${put(was.at)}, ${Math.round((100 * was.at) / was.size)}% of its size (with world substeps=${twice} ${now ? '' : 'under '}${put(at)}; kiln guide physics)`;
  };
  const loose = s.joint && then(s.joint, strain.joint), sunk = deep && then(deep, strain.sunk(world));
  if (loose) lines.push(`loose: the joint of '${s.joint!.name}' opened at tick ${s.joint!.tick} by ${loose}`);
  if (sunk) lines.push(`sunk: '${deep.name}' lies in what it touches by ${sunk}`);
  return lines;
}

/** The scene with this many sub-steps on its world line. */
export function withSubsteps(text: string, n: number): string {
  if (!/^world(?=[ \t]|\r?$)/m.test(text)) return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}world substeps=${n}\n`;
  return text.replace(/^world(?=[ \t]|\r?$)[^\r\n]*/m, (l) => `world substeps=${n}${l.slice(5).replace(/[ \t]substeps=\S*/, '')}`);
}
