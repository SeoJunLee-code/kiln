// Can what a promise names be seen when the promise says so? An expect reads the state; the person
// sees the screen. For each thing named by an `expect at T NAME...` this says how it stands in the
// picture of tick T: seen, behind something, or outside of what the screen shows.
import { join } from 'node:path';
import { imageLook } from '../../../src/prove.ts';
import { boundsOf } from '../../../src/screen.ts';
import type { Bounds } from '../../../src/screen.ts';
import type { World } from '../../../src/world.ts';
import { drawn, paint } from '../../sentence-proof/draw.ts';
import { SAME, lookAt } from '../../sentence-proof/see.ts';

/** `moves`: the view is not always the same, so what is outside of it now is not lost. */
export type How = 'seen' | 'covered' | 'outside' | 'blends' | 'clear' | 'nothing to see';
export interface Sight { line: number; name: string; how: How; text: boolean }
/** What lets the things behind it show (the dark of a night, a veil) covers nothing. */
const SOLID = 0.95;
const VIEW = { width: 960, height: 540 };

export function eyes(w: World, dir: string): (w: World, asked: { line: number; name: string }[]) => { sights: Sight[]; texts: string[] } {
  const b: Bounds = boundsOf(w), looks = new Map<string, ReturnType<typeof imageLook>>(), look = (p: string): ReturnType<typeof imageLook> => { if (!looks.has(p)) looks.set(p, imageLook(join(dir, p))); return looks.get(p); };
  // A camera that follows something shows a part of the level: what it does not show now is no fault.
  const follows = w.query('camera').length > 0 || w.query('eye').length > 0;
  return (now, asked) => {
    const s = drawn(now, b, VIEW, look), p = s.mode === '3d' ? undefined : paint({ ...s, items: s.items.filter((it) => it.kind === 'text' || (it.alpha ?? 1) >= SOLID) }), root = (id: number): number => { let r = id; for (let k = 0; k < 8; k++) { const to = now.ids.get(now.get(r, 'parent')?.to as string); if (to === undefined) break; r = to; } return r; };
    // The texts of a scene stand where they are; only what is on the screen is read.
    const texts = s.items.filter((it) => it.kind === 'text' && it.x + it.w / 2 > 0 && it.x + it.w / 2 < s.width && it.y + it.h / 2 > 0 && it.y + it.h / 2 < s.height).map((it) => it.text!);
    return { texts, sights: asked.flatMap(({ line, name }): Sight[] => {
      const id = now.ids.get(name);
      if (id === undefined) return [];
      const label = now.has(id, 'label') && !!(now.get(id, 'label')!.text as string), sprite = now.has(id, 'sprite');
      // Kept to count with, or hidden by the game itself (transparent, a menu that is shut): not a thing to be seen.
      if ((!label && !sprite) || (now.has(id, 'menu') && !now.paused) || (sprite && !label && (now.get(id, 'sprite')!.color === 'transparent' || now.get(id, 'sprite')!.alpha === 0))) return [{ line, name, how: sprite && !label && (now.has(id, 'trigger') || now.has(id, 'ctrl')) && !now.has(id, 'menu') ? 'clear' : 'nothing to see', text: false }];
      const mine = s.items.filter((it) => it.id === id);
      let best: How = 'outside';
      for (const it of mine) {
        const on = (Math.max(0, Math.min(it.x + it.w, s.width) - Math.max(it.x, 0)) * Math.max(0, Math.min(it.y + it.h, s.height) - Math.max(it.y, 0))) / (it.w * it.h || 1);
        if (on < (it.kind === 'text' ? 0.5 : 0.3)) continue;
        // In 3D things pass before each other all the time, and the picture costs the most: only that it is in the view is asked.
        // One that lets the ground show through (alpha) is not in the picture of what is on top.
        if (it.kind === 'text' || !p || (it.alpha ?? 1) < SOLID) { best = 'seen'; continue; }
        const l = lookAt(p, it, (x) => x >= 0 && root(x) === root(id));
        if (l.top <= 0.05) { if (best === 'outside') best = 'covered'; } else if (l.apart >= SAME / 2) best = 'seen'; else if (best !== 'seen') best = 'blends';
      }
      if (best === 'outside' && follows && !now.has(id, 'pin')) return [];
      return [{ line, name, how: best, text: label }];
    }) };
  };
}
