// The lines of a game that make something happen, each taken out or turned round once: a scene's rule gone, a condition
// of a script the other way. Nothing is drawn by lot. A copy changes one place of the game, never an expect or an input.
import type { Change } from './mends.ts';

export interface Copy extends Change { id: number; what: string }
/** Those that only place, size or draw a thing, or say how fast it is, are not among them. */
const RULES = /^ {2}(trigger|tally|when|button|timer|race)\b/;
const OPS: [RegExp, string][] = [[/ < /g, ' >= '], [/ > /g, ' <= '], [/ >= /g, ' < '], [/ <= /g, ' > '], [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && ']];

export function copiesOf(files: Map<string, string>): Copy[] {
  const rules: Omit<Copy, 'id'>[] = [], conds: Omit<Copy, 'id'>[] = [];
  for (const [file, text] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) text.split('\n').forEach((was, i) => {
    if (file.endsWith('.kiln') && RULES.test(was)) rules.push({ file, line: i + 1, was, now: '', what: 'taken out' });
    if (!file.endsWith('.ts') || /^\s*(\/\/|\*|import|k\.component)/.test(was)) return;
    // Not inside a comment or a text.
    const code = was.replace(/\/\/.*$/, (c) => ' '.repeat(c.length)).replace(/'[^']*'|"[^"]*"|`[^`]*`/g, (c) => c[0] + '\u0001'.repeat(c.length - 2) + c[0]);
    for (const [re, to] of OPS) for (const m of code.matchAll(re)) conds.push({ file, line: i + 1, was, now: was.slice(0, m.index) + to + was.slice(m.index + m[0].length), what: `'${m[0].trim()}' as '${to.trim()}'` });
  });
  return [...rules, ...conds].map((c, id) => ({ id, ...c }));
}
