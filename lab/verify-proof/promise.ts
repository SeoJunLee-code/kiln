// The promise an agent hands over with a game, read: the table in CHECKS.md, and the `# check N` comments with
// their expects in the scenes and the NAME.CASE.input files (as `kiln test` reads them, src/speccheck.ts).
//   > request: the sentence that asked for the game
//   > no lose: why this game cannot be lost      (or `no win`, in place of a row)
//   | # | Is | Do | See | Words |
//   | 1 | control | press left, right | the cat goes that way | the cat |
//   | 4 | win | catch ten | it is won | (decided) |
// What a line means is not read here. Every fault is told with the file, the line and what to write instead.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tagsIn } from '../../src/speccheck.ts';
import type { Tag } from '../../src/speccheck.ts';

export const KINDS = ['control', 'rule', 'thing', 'win', 'lose'] as const;
export type Is = (typeof KINDS)[number];
export type Files = Record<string, string>;
export interface Row { n: number; is: Is; act: string; see: string; words: string[]; /** Decided by the writer, not asked for. */ own: boolean; line: number; text: string }
/** `without`: what the game says it has none of, and why. `faults`: what stands in the way of judging it. */
export interface Told { request: string; rows: Row[]; without: { is: 'win' | 'lose'; why: string }[]; tags: Tag[]; faults: string[] }

export const LIST = 'CHECKS.md';
/** The text files of a game's folder. */
export const filesOf = (dir: string): Files => Object.fromEntries(readdirSync(dir).filter((f) => /\.(kiln|input|ts|md)$/.test(f)).sort().map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

const cells = (l: string): string[] => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
/** The words of a text, without the marks around them. */
export const wordsOf = (s: string): string[] => s.split(/[\s,.!?;:()"'“”‘’·…]+/u).filter(Boolean);

export function told(files: Files): Told {
  const out: Told = { request: '', rows: [], without: [], tags: [], faults: [] }, text = files[LIST];
  if (text === undefined) { out.faults.push(`${LIST}: not there (write '> request: ...' and a table | # | Is | Do | See | Words |)`); return out; }
  let head: string[] | null = null, tables = 0;
  text.split(/\r?\n/).forEach((l, i) => {
    const at = `${LIST}:${i + 1}`, note = /^>\s*(request|no win|no lose)\s*:\s*(.*)$/i.exec(l);
    if (note) {
      const [, k, v] = note;
      if (/request/i.test(k)) out.request = v.trim();
      else if (!v.trim()) out.faults.push(`${at} '${k}' gives no reason`);
      else out.without.push({ is: k.toLowerCase().slice(3) as 'win' | 'lose', why: v.trim() });
      return;
    }
    if (!/^\s*\|/.test(l)) { head = null; return; }
    const c = cells(l);
    if (c[0] === '#') {
      head = c.map((x) => x.toLowerCase());
      tables++;
      const none = ['is', 'do', 'see', 'words'].filter((k) => !head!.includes(k));
      if (none.length) { out.faults.push(`${at} the table has no column ${none.join(', ')} (its head is | # | Is | Do | See | Words |)`); head = null; }
      return;
    }
    if (!head || !/^\d+$/.test(c[0])) return;
    const of = (k: string): string => c[head!.indexOf(k)] ?? '', is = of('is').toLowerCase(), n = +c[0];
    if (!KINDS.includes(is as Is)) return void out.faults.push(`${at} check ${n} is '${of('is')}' (one of ${KINDS.join(' ')})`);
    if (out.rows.some((r) => r.n === n)) return void out.faults.push(`${at} a second check ${n}`);
    if (!of('do')) out.faults.push(`${at} check ${n} says nothing under Do ('none' when nothing is done)`);
    if (!of('see')) out.faults.push(`${at} check ${n} says nothing under See`);
    const w = of('words'), own = /^\(.*\)$/.test(w);
    if (!w) out.faults.push(`${at} check ${n} says nothing under Words (the words of the request it stands for, or '(decided)')`);
    out.rows.push({ n, is: is as Is, act: of('do'), see: of('see'), words: own ? [] : wordsOf(w), own, line: i + 1, text: l.trim() });
  });
  if (!out.request) out.faults.push(`${LIST}: no '> request: ...' line`);
  if (!tables) out.faults.push(`${LIST}: no table | # | Is | Do | See | Words |`);
  for (const is of ['control', 'win', 'lose'] as const) {
    const has = out.rows.some((r) => r.is === is), not = out.without.some((w) => w.is === is);
    if (!has && !not) out.faults.push(`${LIST}: no '${is}' row${is === 'control' ? '' : ` (or '> no ${is}: why')`}`);
    if (has && not) out.faults.push(`${LIST}: a '${is}' row and '> no ${is}'`);
  }
  out.tags = Object.keys(files).filter((f) => /\.(kiln|input)$/.test(f)).flatMap((f) => tagsIn(files[f], f));
  for (const r of out.rows) if (!out.tags.some((t) => t.kind === 'check' && t.n === r.n && t.expects.length)) out.faults.push(`${LIST}:${r.line} check ${r.n} has no expect (put '# check ${r.n}' above the lines that show it)`);
  for (const t of out.tags) if (t.kind === 'check' && !out.rows.some((r) => r.n === t.n)) out.faults.push(`${t.file}:${t.line} '# check ${t.n}': ${LIST} has no check ${t.n}`);
  return out;
}

/** The request's words no line stands for, and words a line stands for that the request does not have. */
export function apart(t: Told): { nobody: string[]; strange: { n: number; word: string }[] } {
  const asked = wordsOf(t.request), took = new Set(t.rows.flatMap((r) => r.words));
  return { nobody: asked.filter((w, i) => !took.has(w) && asked.indexOf(w) === i), strange: t.rows.flatMap((r) => r.words.filter((w) => !asked.includes(w)).map((word) => ({ n: r.n, word }))) };
}
