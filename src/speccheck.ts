// Which of a written spec's pass checks the game's own expects show, so that `test DIR` answers for
// them and a person or a judge is asked only about the rest. The checks are the numbered rows of
// CHECKS.md (or SPEC.md): "do this, see that". A game says which expects show a check with a
// comment above them, in the scene or in a NAME.CASE.input:
//   # check 5            the expect lines that follow, down to a blank line or the next such comment
//   # check 5, 6: words  both checks
//   # judge 10: why      what of check 10 no state shows (a colour, a feel): a person looks
// Nothing here reads what a check means. Whether the expects under `# check 5` say what check 5 says
// is for whoever writes and reviews them; a check nobody tagged is listed as open, never as passed.
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

export interface SpecCheck { n: number; text: string }
export interface Tag { n: number; kind: 'check' | 'judge'; file: string; line: number; why: string; expects: number[] }
/** A run of a scene as `test DIR` made it: the file its expects came from, and the lines that did not hold (null: none was judged). */
export interface Ran { from: string; failed: Set<number> | null }

/** The numbered checks of a spec: the rows of its tables headed `#` (a pass-check table); without one, its numbered list. */
export function checksIn(text: string): SpecCheck[] {
  const out: SpecCheck[] = [], lines = text.split(/\r?\n/);
  let table = false;
  for (const l of lines) {
    if (!/^\s*\|/.test(l)) { table = false; continue; }
    const cells = l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
    if (cells[0] === '#') table = true;
    else if (table && /^\d+$/.test(cells[0])) out.push({ n: +cells[0], text: cells.slice(1).filter(Boolean).join(' -> ') });
  }
  if (!out.length) for (const l of lines) {
    const m = /^ {0,3}(\d+)[.)]\s+(.*)$/.exec(l);
    if (m) out.push({ n: +m[1], text: m[2].trim() });
    else if (/^\s+\S/.test(l) && out.length) out.at(-1)!.text += ` ${l.trim()}`;
  }
  // Two lists that both start at 1 name different things by one number: the first keeps it.
  return out.filter((c, i) => out.findIndex((d) => d.n === c.n) === i);
}

/** The `# check` and `# judge` comments of a scene or an input file, each with the lines of the expects under it. */
export function tagsIn(text: string, file: string): Tag[] {
  const out: Tag[] = [];
  let open: Tag[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*#\s*(check|judge)\s+(\d+(?:\s*,\s*\d+)*)(?:\s*:\s*(.*)|\s*)$/.exec(l);
    if (m) {
      const made = m[2].split(',').map((n): Tag => ({ n: +n, kind: m[1] as Tag['kind'], file, line: i + 1, why: (m[3] ?? '').trim(), expects: [] }));
      out.push(...made);
      // A judge note between a check's comment and its expects does not end the check.
      if (m[1] === 'check') open = made;
    } else if (!l.trim()) open = [];
    else if (/^\s*expect\s/.test(l)) for (const t of open) t.expects.push(i + 1);
  });
  return out;
}

/**
 * The comments that speak of `checks`, and those that speak of the game's `own` list instead: a number
 * is a row of the list it was written for, and a starter's rows are not those of a spec given later.
 */
export function ofList(tags: Tag[], checks: SpecCheck[], own: SpecCheck[]): [Tag[], Tag[]] {
  const row = (list: SpecCheck[], n: number): string | undefined => list.find((c) => c.n === n)?.text.replace(/\s+/g, ' ');
  const there = (t: Tag): boolean => { const mine = row(own, t.n); return mine !== undefined && mine !== row(checks, t.n); };
  return [tags.filter((t) => !there(t)), tags.filter(there)];
}

/** The file that lists the game's checks: CHECKS.md in the game folder, else the SPEC.md `done` reads. */
export const checksFile = (dir: string): string | undefined => [join(dir, 'CHECKS.md'), join(dir, 'SPEC.md'), join(dir, '..', 'SPEC.md')].find((f) => existsSync(f));

/** The SPEC.md a game was written from: in its folder, one up, or where the command runs when the game is in there. */
export function specOf(dir: string): string | undefined {
  const at = relative(process.cwd(), resolve(dir)), inside = at !== '' && !at.startsWith('..') && !isAbsolute(at);
  return [join(dir, 'SPEC.md'), join(dir, '..', 'SPEC.md'), ...(inside ? ['SPEC.md'] : [])].find((f) => existsSync(f));
}

/** A note cut to a line's length. */
export const shortNote = (s: string): string => (s.length > 110 ? `${s.slice(0, 107)}...` : s);

/**
 * What `test DIR` says about the spec's checks. pass: every expect tagged with it ran and held, and
 * nothing of it is left to a judge; part: the same, with a judge note; judge: a note only; open: no
 * expect says anything of it; FAIL: an expect tagged with it did not hold, or did not run.
 */
export function checkLines(spec: string, checks: SpecCheck[], tags: Tag[], ran: Ran[]): string[] {
  const out: string[] = [], by: Record<string, number[]> = { pass: [], part: [], judge: [], open: [], FAIL: [] };
  for (const c of checks) {
    const mine = tags.filter((t) => t.n === c.n), shown = mine.filter((t) => t.kind === 'check' && t.expects.length);
    const why = mine.filter((t) => t.kind === 'judge').map((t) => t.why).filter(Boolean).join('; ');
    const bad = shown.flatMap((t) => {
      const runs = ran.filter((r) => r.from === t.file);
      return t.expects.filter((l) => !runs.length || runs.some((r) => !r.failed || r.failed.has(l))).map((l) => `${t.file}:${l}${runs.length ? '' : ' (not run)'}`);
    });
    const judged = mine.some((t) => t.kind === 'judge');
    const is = bad.length ? 'FAIL' : shown.length ? (judged ? 'part' : 'pass') : judged ? 'judge' : 'open';
    by[is].push(c.n);
    if (is === 'FAIL') out.push(`check ${c.n} FAIL ${bad.join(' ')} -- ${shortNote(c.text)}`);
    else if (is === 'open') out.push(`check ${c.n} open -- ${shortNote(c.text)}`);
    else if (is !== 'pass') out.push(`check ${c.n} ${is}, a person looks: ${why || shortNote(c.text)}`);
  }
  for (const t of tags) {
    if (!checks.some((c) => c.n === t.n)) out.push(`W ${t.file}:${t.line} '# ${t.kind} ${t.n}': ${spec} has no check ${t.n}`);
    else if (t.kind === 'check' && !t.expects.length) out.push(`W ${t.file}:${t.line} '# check ${t.n}' has no expect line under it`);
  }
  if (by.open.length) out.push('open: put # check N above the expects that show it, or # judge N: why (guide checks)');
  const say = (k: string): string => `${k}=${by[k].length}`;
  out.push(`checks ${spec}: ${by.pass.length} of ${checks.length} shown by test alone (${Math.round((100 * by.pass.length) / checks.length)}%)${by.pass.length ? ` [${by.pass.join(',')}]` : ''} ${['part', 'judge', 'open', 'FAIL'].map(say).join(' ')}`);
  return out;
}

/** The tags of every scene and input file of a folder. */
export const tagsOf = (dir: string, files: string[]): Tag[] => files.filter((f) => /\.(kiln|input)$/.test(f)).flatMap((f) => tagsIn(readFileSync(join(dir, f), 'utf8'), f));
