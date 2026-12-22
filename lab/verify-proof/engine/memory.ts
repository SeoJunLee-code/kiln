// A promise that failed once and was then written anew, or taken out, is remembered. The easy way out of a failing
// check is to make the promise agree with the game; it is not closed here, it is told: until the line is back and
// holds, or CHECKS.md says which words of the request it went against, the game is not proved.
//
//   > changed 4: "miss three and it ends": the tick was counted from the wrong start
//
// Kept beside the first promise (keep.ts), outside the game's folder, one line for each thing that happened, each with
// the mark of the one before. One who may write anywhere can take it away; then the answer says that it is new.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** `failed`: the line did not hold. `held`: it was there again, as it was, and held. */
interface Entry { prev: string; mark: string; is: 'failed' | 'held'; n: number; line: string; actual?: string }
export interface Line { n: number; /** `FILE: expect ...` */ line: string }
export interface Bent { n: number; was: string; actual: string; /** the check's lines that are new since: none, it was taken out */ now: string[]; /** the words of the request that let it go */ words?: string }

const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 12), folder = (): string => process.env.KILN_PROMISES ?? join(homedir(), '.kiln', 'promises');
const fileOf = (dir: string): string => join(folder(), `${sha(realpathSync(dir))}.failed.jsonl`), markOf = (e: Omit<Entry, 'mark'>): string => sha(JSON.stringify([e.prev, e.is, e.n, e.line, e.actual ?? '']));
const plain = (s: string): string => s.trim().replace(/\s+/g, ' ');

function read(dir: string): { had: Entry[]; cut: boolean } {
  const had: Entry[] = [];
  let cut = false;
  if (existsSync(fileOf(dir))) for (const l of readFileSync(fileOf(dir), 'utf8').split('\n').filter(Boolean)) {
    try { const e = JSON.parse(l) as Entry; if (e.mark !== markOf(e) || e.prev !== (had.at(-1)?.mark ?? '')) cut = true; else had.push(e); } catch { cut = true; }
  }
  return { had, cut };
}

/** The words that let a changed promise go: `> changed N: "words"`, of which the words are the request's own. */
export function letGo(checks: string): Map<number, string> {
  const out = new Map<number, string>(), request = plain(/^>\s*request\s*:\s*(.*)$/im.exec(checks)?.[1] ?? '');
  for (const m of checks.matchAll(/^>\s*changed\s+(\d+)\s*:\s*["“]([^"”]+)["”]/gim)) if (plain(m[2]).length > 1 && request.includes(plain(m[2]))) out.set(+m[1], plain(m[2]));
  return out;
}

/** Lines of the game that CHECKS.md says nobody asked for: `> not asked: "trigger #ground land": the dust is my own idea`. The line stands in it as in the game, so that one that is changed is asked about again. */
export const notAsked = (checks: string): Set<string> => new Set([...checks.matchAll(/^>\s*not asked\s*:\s*"(.+)"\s*:\s*\S.*$/gim)].map((m) => plain(m[1])));

/** What stays on purpose when the game is played again: `> kept: "score.tally.n": the best score`. */
export const keptOf = (checks: string): Set<string> => new Set([...checks.matchAll(/^>\s*kept\s*:\s*"(.+)"\s*:\s*\S.*$/gim)].map((m) => plain(m[1])));

/** Writes down what failed and what holds again, and gives the lines that failed and are not there any more. `all`: every expect of the promise as it is now. */
export function remember(dir: string, all: Line[], failed: (Line & { actual: string })[], checks: string): { bent: Bent[]; cut: boolean } {
  const { had, cut } = read(dir), open = new Map<string, Entry>(), key = (x: Line): string => `${x.n} ${plain(x.line)}`, add = (e: Omit<Entry, 'prev' | 'mark'>): void => {
    const made = { prev: had.at(-1)?.mark ?? '', ...e }, whole: Entry = { ...made, mark: markOf(made) };
    had.push(whole);
    try { mkdirSync(folder(), { recursive: true }); appendFileSync(fileOf(dir), `${JSON.stringify(whole)}\n`); } catch { /* no place to write: nothing is remembered, and the proof goes on */ }
  };
  for (const e of had) if (e.is === 'failed') open.set(key(e), e); else open.delete(key(e));
  const now = new Set(all.map(key)), bad = new Set(failed.map(key));
  for (const f of failed) if (!open.has(key(f))) { add({ is: 'failed', n: f.n, line: plain(f.line), actual: f.actual }); open.set(key(f), had.at(-1)!); }
  for (const [k, e] of [...open]) if (now.has(k) && !bad.has(k)) { add({ is: 'held', n: e.n, line: e.line }); open.delete(k); }
  const told = new Set(had.map(key)), words = letGo(checks);
  return { cut, bent: [...open.values()].filter((e) => !now.has(key(e))).map((e) => ({ n: e.n, was: e.line, actual: e.actual ?? '', now: all.filter((x) => x.n === e.n && !told.has(key(x))).map((x) => plain(x.line)), ...(words.has(e.n) ? { words: words.get(e.n) } : {}) })) };
}
