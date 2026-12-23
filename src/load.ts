import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { useScript } from './api.ts';
import { fromPackage } from './bundled.ts';
import type { Mods } from './run.ts';
import { KilnFail } from './scene.ts';
import type { Diag } from './scene.ts';

export type { Kiln } from './api.ts';

const KILN = fileURLToPath(new URL('../', import.meta.url));

// Anything that would make two runs of the same scene differ.
export const NONDET = /\bMath\.random\b|\bDate\b|\bperformance\b|\bsetTimeout\b|\bsetInterval\b|\bprocess\b|\bfetch\b/;

/** The line of a script's `export const api`, for a diagnostic about it (1 when there is none). */
const apiLine = (src: string): number => src.split(/\r?\n/).findIndex((l) => /\bexport\s+const\s+api\b/.test(l)) + 1 || 1;

/**
 * Import a file of the game's. Node says of one below a package.json that names no type that it had to read it twice, three lines after
 * the command's own: nothing is wrong with the game, and who reads the last line of an answer reads that instead (proof/versus3-2026-12-23/CAUSES.ko.md).
 */
export async function importFile(path: string): Promise<Record<string, unknown>> {
  const was = process.emitWarning;
  process.emitWarning = ((w: string | Error, ...rest: []) => { if (!String(w).startsWith('Module type of ')) was.call(process, w, ...rest); }) as typeof process.emitWarning;
  try { return await import(pathToFileURL(path).href); } finally { process.emitWarning = was; }
}

/** Import every script named by a scene's `use` lines and collect what they register. */
export async function loadMods(sceneText: string, sceneFile: string): Promise<Mods> {
  const mods: Mods = { pre: [], post: [] };
  const diags: Diag[] = [];
  const lines = sceneText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^use\s+(\S+)\s*$/.exec(lines[i]);
    if (!m) continue;
    const err = (code: string, msg: string, hint?: string, file = sceneFile, line = i + 1) => diags.push({ code, file, line, msg, hint });
    const path = resolve(dirname(sceneFile), m[1]);
    let src: string;
    try { src = readFileSync(path, 'utf8'); } catch { err('K120', `script '${m[1]}' not found`, `looked at ${path}`); continue; }
    let clean = true;
    // Comments do not run: a block comment's lines are blanked (kept as lines, so line numbers stay), a line's `//` rest cut.
    src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).split(/\r?\n/).forEach((l, n) => {
      const hit = NONDET.exec(l.replace(/\/\/.*$/, ''));
      if (!hit) return;
      clean = false;
      err('K121', `nondeterministic API '${hit[0]}' in a script`, 'use w.rand() for randomness and w.tick for time', m[1], n + 1);
    });
    if (!clean) continue;
    try {
      // A game inside Kiln's own npm package (its examples): Node strips no types there, and the package has its engine
      // stripped already but not its games (scripts/npmpack.ts). A game of the user's is outside, and Node does it.
      // By their real names, as Node loads them: the scene may be named through a link.
      const real = realpathSync(path);
      if (real.startsWith(KILN) && fromPackage(real)) await import(new URL('../bin/hooks.js', import.meta.url).href);
      const mod = await importFile(path) as { default?: unknown };
      if (typeof mod.default !== 'function') err('K123', `script '${m[1]}' has no default export function`, 'export default (k) => { k.system((w) => { ... }) }');
      else {
        const why = useScript(mod, mods);
        if (why) err('K134', `script '${m[1]}': ${why}`, undefined, m[1], apiLine(src));
      }
    } catch (e) {
      err('K122', `script '${m[1]}' failed to load: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  if (diags.length) throw new KilnFail(diags);
  return mods;
}
