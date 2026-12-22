// The promise as it was first told, kept where the game's folder does not reach: a file for each game folder in
// ~/.kiln/promises (or $KILN_PROMISES), one line for each promise told, each line with the mark of the one before.
// This does not stop an agent that may write anywhere on its machine. It makes a change show: a promise that
// was changed is told with what it was, a record that is gone or was cut makes the promise one 'first told with
// the game already there', and every answer has the first promise's mark, to hold against the one told then.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { LIST, told } from './promise.ts';
import type { Files } from './promise.ts';

/** By check: its row, and its cases (file, keys above it and its expects). `whole`: whether a game was there too. */
interface Entry { at: string; mark: string; prev: string; game: boolean; checks: Record<string, string[]> }
export interface Kept {
  first: { at: string; mark: string; /** A game was there when the promise was first told. */ game: boolean };
  /** How many times something already told was changed or taken out. */
  changes: number;
  /** The record had lines that do not follow from one another. */
  cut: boolean;
  /** Checks that are not as they were first told; `is` empty: taken out. */
  now: { n: number; was: string[]; is: string[] }[];
}

const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 12);
/** What a check promises: its row, and every expect line under its comment, with the file it is in. */
export function checksOf(files: Files): Record<string, string[]> {
  const t = told(files), out: Record<string, string[]> = {};
  for (const r of t.rows) {
    const lines = t.tags.filter((g) => g.kind === 'check' && g.n === r.n).flatMap((g) => g.expects.map((l) => `${g.file}: ${files[g.file].split(/\r?\n/)[l - 1].trim()}`));
    out[r.n] = [`${LIST}: ${r.is} | ${r.act} | ${r.see} | ${r.own ? '(decided)' : r.words.join(' ')}`, ...lines];
  }
  return out;
}
const folder = (): string => process.env.KILN_PROMISES ?? join(homedir(), '.kiln', 'promises');
export const recordOf = (dir: string): string => join(folder(), `${sha(realpathSync(dir))}.jsonl`);
const markOf = (e: Omit<Entry, 'mark'>): string => sha(JSON.stringify([e.at, e.prev, e.game, e.checks]));

/** Texts of CHECKS.md that nobody told: the one a new game starts from. */
export const untold = new Set<string>();

/** Tell the promise of a game's folder: kept when it is not as it was told last. */
export function keep(dir: string, files: Files, when = new Date()): Kept {
  const path = recordOf(dir), checks = checksOf(files), had: Entry[] = [];
  let cut = false;
  if (existsSync(path)) for (const l of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    let e: Entry | undefined;
    try { e = JSON.parse(l) as Entry; } catch { /* not a line of ours */ }
    if (!e || e.mark !== markOf(e) || e.prev !== (had.at(-1)?.mark ?? '')) cut = true;
    else had.push(e);
  }
  const last = had.at(-1), game = Object.keys(files).some((f) => /\.ts$/.test(f) || (/\.kiln$/.test(f) && /^entity\s/m.test(files[f])));
  if ((!last || JSON.stringify(last.checks) !== JSON.stringify(checks)) && (last || !untold.has(files[LIST]))) {
    const e = { at: when.toISOString(), prev: last?.mark ?? '', game, checks }, made: Entry = { ...e, mark: markOf(e) };
    // With no place to write, the proof goes on, and the promise is one first told now.
    try { mkdirSync(folder(), { recursive: true }); appendFileSync(path, `${JSON.stringify(made)}\n`); } catch { /* said by `first` */ }
    had.push(made);
  }
  // A check is held against its row as first told, and against its expects as first written (they come with the game).
  if (!had.length) return { first: { at: when.toISOString(), mark: 'none', game }, changes: 0, cut, now: [] };
  const first = had[0], ns = [...new Set(had.flatMap((e) => Object.keys(e.checks)))].map(Number).sort((a, b) => a - b);
  const was = (n: number): string[] => [...(had.find((e) => e.checks[n])?.checks[n].slice(0, 1) ?? []), ...(had.find((e) => (e.checks[n]?.length ?? 0) > 1)?.checks[n].slice(1) ?? [])];
  return {
    first: { at: first.at, mark: first.mark, game: first.game }, cut,
    // Lines only added are no change of what was told.
    changes: had.filter((e, i) => i > 0 && Object.entries(had[i - 1].checks).some(([n, ls]) => ls.some((l) => !e.checks[n]?.includes(l)))).length,
    now: ns.map((n) => ({ n, was: was(n), is: checks[n] ?? [] })).filter((c) => JSON.stringify(c.was) !== JSON.stringify(c.is)),
  };
}
