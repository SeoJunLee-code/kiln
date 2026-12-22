// An expect that failed once and was then written anew, or taken out. The easy way out of a failing check is to make it
// agree with the game; that is often right (a tick was guessed) and sometimes not, so `done` tells it. Kept outside of
// the game's folder, in the cache folder, one line for each thing that happened. Who empties that folder is told nothing.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { cacheDir } from '../package.ts';
import { open } from './plays.ts';
import type { Game } from './plays.ts';

interface Entry { is: 'failed' | 'held'; from: string; text: string; note?: string }
export interface Bent { from: string; was: string; note: string }
const folder = (): string => process.env.KILN_PROMISES ?? join(cacheDir(), 'promises');
const fileOf = (dir: string): string => join(folder(), `${createHash('sha256').update(realpathSync(dir)).digest('hex').slice(0, 16)}.jsonl`);
const plain = (s: string): string => s.trim().replace(/\s+/g, ' '), key = (from: string, text: string): string => `${from} ${text}`;

/** What failed and has not held since, by its file and text. */
function left(dir: string): Map<string, Entry> {
  const out = new Map<string, Entry>();
  try {
    if (existsSync(fileOf(dir))) for (const l of readFileSync(fileOf(dir), 'utf8').split('\n').filter(Boolean)) { const e = JSON.parse(l) as Entry; if (e.is === 'failed') out.set(key(e.from, e.text), e); else out.delete(key(e.from, e.text)); }
  } catch { /* a file cut short: what was read of it stands */ }
  return out;
}
const add = (dir: string, es: Entry[]): void => {
  if (es.length) try { mkdirSync(folder(), { recursive: true }); appendFileSync(fileOf(dir), es.map((e) => `${JSON.stringify(e)}\n`).join('')); } catch { /* no place to write: nothing is remembered */ }
};
/** For `test`: these expects did not hold. */
export function failed(dir: string, es: { from: string; line: number; note: string }[]): void {
  const g = open(dir), was = left(dir);
  add(dir, es.flatMap((e): Entry[] => { const text = plain(g.files.get(e.from)?.split('\n')[e.line - 1] ?? ''); return text && !was.has(key(e.from, text)) ? [{ is: 'failed', from: e.from, text, note: e.note }] : []; }));
}
/** For `done`, when every expect holds: those that failed once and are not there any more. One that is there holds now, and is let go. */
export function bent(g: Game): Bent[] {
  const was = left(g.dir), now = new Set([...g.files].flatMap(([f, t]) => (/\.(kiln|input)$/.test(f) ? t.split('\n').filter((l) => /^\s*expect\s/.test(l)).map((l) => key(f, plain(l))) : [])));
  add(g.dir, [...was].filter(([k]) => now.has(k)).map(([, e]) => ({ is: 'held', from: e.from, text: e.text })));
  return [...was].filter(([k]) => !now.has(k)).map(([, e]) => ({ from: e.from, was: e.text, note: e.note ?? '' }));
}
