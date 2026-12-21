// The picture scripts/images.ts takes of each example, drawn for the right game and for each mutant
// in one browser, and held to each other as images.ts holds a picture to its reference.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../../src/chrome.ts';
import { GPU_SWITCHES, look } from '../../src/look.ts';
import { compare, summarize, type Picture } from '../../src/png.ts';
import type { Game, Mutant } from './mutants.ts';

interface Run { game: Game; scene: string; m?: Mutant; dir: string; said: Map<string, string[] | null> }
const CHANNEL = 8, SHARE = 0.002; // as scripts/images.ts

export async function pictures(runs: Run[], root: string): Promise<void> {
  // The first picture images.ts lists for a scene; a scene it does not list has none (the templates).
  const src = readFileSync(join(root, 'scripts/images.ts'), 'utf8').split('const CASES')[1].split('\n];')[0], at = new Map<string, { tick: number; renderer?: string }>();
  for (const m of src.matchAll(/\['(\w+)', (\d+)(?:, '(\w+)')?/g)) if (!at.has(m[1])) at.set(m[1], { tick: +m[2], renderer: m[3] });
  const browser = await launch({ args: GPU_SWITCHES }), drawn = new Map<Run, Picture>();
  const draw = async (r: Run): Promise<void> => {
    const c = at.get(r.game.name);
    if (!c) return void r.said.set('images', null);
    const file = join(r.dir, r.scene), base = runs.find((b) => !b.m && b.game === r.game && b.scene === r.scene)!;
    try {
      const seen = await look(file, { tick: c.tick, inputFile: file.replace(/\.kiln$/, '.input'), browser, closePage: true, query: c.renderer && `renderer=${c.renderer}` });
      drawn.set(r, seen.picture);
      const was = drawn.get(base)!, d = r.m && was ? compare(was, seen.picture, CHANNEL) : undefined;
      r.said.set('images', [...(!summarize(seen.picture).box ? ['blank'] : []), ...(seen.errors.length ? ['page error'] : []), ...(d && (!d.sameSize || d.changed > SHARE) ? ['differs'] : [])]);
    } catch { r.said.set('images', ['threw']); }
  };
  try {
    // The right games first: their pictures are what the others are held to.
    for (const part of [runs.filter((r) => !r.m), runs.filter((r) => r.m)]) {
      let i = 0;
      await Promise.all([0, 1, 2].map(async () => { while (i < part.length) await draw(part[i++]); }));
    }
  } finally { await browser.close(); }
}
