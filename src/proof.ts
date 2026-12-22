// DRAFT, not for merge (docs/PROOF-PLACE-2026-12-22.ko.md). Where the proof of a game against its promise comes out of
// the commands an agent already uses: `test DIR` says of a check that fails which line decides it and what makes every
// check hold; `done` asks for the whole proof. Only a CHECKS.md in the form of a promise (a column `Is`) turns it on, so
// a game that has none is answered as before, to the byte. The prover is read from lab/ here; it would be src/proof/.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Is the folder's CHECKS.md a promise: a table headed `#` that has the columns `Is` and `Words`? */
export function promised(dir: string): boolean {
  const file = join(dir, 'CHECKS.md');
  return existsSync(file) && readFileSync(file, 'utf8').split(/\r?\n/).some((l) => /^\s*\|\s*#\s*\|/.test(l) && /\|\s*is\s*\|/i.test(l) && /\|\s*words\s*\|/i.test(l));
}

/**
 * The one switch: does `done` fail on a promise that is kept and not proved? It is set by numbers, not by taste: on, if in
 * the reviewer's second scoring no right game stays unproved once the lines it was given are put in; off as long as one
 * does, and then `done` passes and says on top what is not proved and why. A promise that is broken always fails it.
 */
export const UNPROVED_FAILS = false;

const ours = async (dir: string, ms?: number): Promise<{ text: string; outcome?: string }> => { await starters(); return (await import('../lab/verify-proof/hand.ts')).prove(dir, undefined, performance.now(), ms); };
const starters = async (): Promise<void> => void (await import('../lab/verify-proof/keep.ts')).untold.add((await import('./new.ts')).CHECKS);
/** For `apply` and `check`: the promise is kept as it was first seen, outside the folder. It decides nothing by itself. */
export async function remember(dir: string): Promise<void> {
  if (!promised(dir)) return;
  await starters();
  try { (await import('../lab/verify-proof/keep.ts')).keep(dir, (await import('../lab/verify-proof/promise.ts')).filesOf(dir)); } catch { /* no home to write in: the proof then says that nothing shows when it was told */ }
}
/** The answer in blocks: a line and what stands indented under it. */
const blocks = (text: string): string[][] => text.trimEnd().split('\n').reduce<string[][]>((out, l) => { if (/^\s/.test(l) && out.length) out.at(-1)!.push(l); else out.push([l]); return out; }, []);

/** For `test DIR`, where an expect did not hold: of each check that is wrong, the line that decides it and what was tried. */
export async function whyWrong(dir: string): Promise<string[]> {
  return blocks((await ours(dir)).text).filter(([l]) => /^(check \d+ WRONG|error in the game)/.test(l)).flat();
}

/** For `done`: right or not, in a line, and what is to be done about it. `ms`: how long it may take. */
export async function proof(dir: string, ms?: number, strict = UNPROVED_FAILS): Promise<{ ok: boolean; say: string; detail: string[]; /** Said on top of a `done` that passes. */ top: string[] }> {
  const { text, outcome } = await ours(dir, ms), all = blocks(text), last = all.at(-1)![0], sum = all.find(([l]) => /^\d+ checks: /.test(l))?.[0] ?? '';
  // What is as it should be is in the sum; what is left are the things to change and the notes.
  const detail = all.slice(0, -1).filter(([l]) => l !== sum && !/^check \d+ (shown|held)|^not claimed|^promise first told/.test(l)).flat(), say = `${last}${sum && ` (${sum})`}`;
  if (outcome !== 'unproved' || strict) return { ok: outcome === 'right', say, detail, top: [] };
  return { ok: true, say: 'not proved: see the top', detail: [], top: [`NOT PROVED, and done passes all the same: ${say}`, ...detail.map((l) => `  ${l}`)] };
}
