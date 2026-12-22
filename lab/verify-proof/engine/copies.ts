// Broken copies of a game, by rule and in a fixed order: every line that makes something happen is
// taken out, every number in such a line is changed, and every condition, comparison, sum and number
// of a script is another one. Nothing is drawn by lot, so what was and was not tried can be said.
// A copy changes one place of the game, never a promise (an expect, an input).

/** `rule` a scene line taken out, `cond` a condition of a script turned round, `number` a number of a scene rule,
 *  `script` a sum or a number of a script. The verdict needs the first three; of the last, as many as there is time for:
 *  what a script adds and by how much is as often a size or a place as a rule. `thing`: a text or a picture taken away, a
 *  place or a size changed: played only for a promise about that thing. `value`, `by`: the number changed, and by how much. */
export interface Copy { id: number; kind: 'rule' | 'cond' | 'number' | 'script' | 'thing'; block?: string; value?: number; by?: 1 | -1; /** the name it is of: `laps=3`, `g.missed === 3` */ key?: string; file: string; line: number; was: string; now: string; what: string; at?: [number, number] }

/** Lines that make something happen. Those that only place, size or draw a thing are not among them. */
const RULES = new Set(['trigger', 'tally', 'when', 'button', 'push', 'race', 'ctrl', 'drive', 'car', 'solid', 'timer', 'bounce', 'nav', 'pace', 'body', 'impulse', 'force', 'rigid', 'vel', 'thing', 'rule']);
/** Of those, the ones whose numbers are the rule (three lives, two laps), not a feel (a speed, a weight). */
const COUNTS = new Set(['tally', 'race', 'timer', 'rule', 'when', 'trigger']);
const NUM = /(?<=[ =,:])-?\d+(?:\.\d+)?(?=$|[ ,:+])/g;

export function sceneCopies(file: string, text: string): Omit<Copy, 'id'>[] {
  const out: Omit<Copy, 'id'>[] = [];
  let who = '';
  text.split('\n').forEach((l, i) => {
    const h = /^(entity|prefab) (\S+)/.exec(l);
    if (h) who = h[2];
    const m = /^ {2}([a-z]\w*)(.*)$/.exec(l);
    if (m && (m[1] === 'label' || m[1] === 'sprite')) out.push({ kind: 'thing', block: who, file, line: i + 1, was: l, now: '', what: `${who}: '${l.trim()}' taken out` });
    if (m && (m[1] === 'pos' || m[1] === 'box')) for (const n of l.matchAll(NUM)) { const now = l.slice(0, n.index) + String(+(+n[0] + 1).toFixed(3)) + l.slice(n.index + n[0].length); out.push({ kind: 'thing', block: who, file, line: i + 1, was: l, now, what: `${who}: '${l.trim()}' -> '${now.trim()}'` }); }
    if (!m || !RULES.has(m[1])) return;
    out.push({ kind: 'rule', block: who, file, line: i + 1, was: l, now: '', what: `${who}: '${l.trim()}' taken out` });
    if (COUNTS.has(m[1])) for (const n of l.matchAll(NUM)) {
      const v = +n[0];
      // One more and one less: a promise of three must know both four and two.
      for (const by of [1, -1] as const) {
        if (by < 0 && v <= 0) continue;
        const now = l.slice(0, n.index) + String(v < 0 ? v - by : v + by) + l.slice(n.index + n[0].length);
        out.push({ kind: 'number', block: who, value: Math.abs(v), by, key: /(\w+)=$/.exec(l.slice(0, n.index))?.[1], file, line: i + 1, was: l, now, what: `${who}: '${l.trim()}' -> '${now.trim()}'` });
      }
    }
  });
  return out;
}

const OPS: [RegExp, (m: string) => string][] = [
  [/ < /g, () => ' >= '], [/ > /g, () => ' <= '], [/ >= /g, () => ' < '], [/ <= /g, () => ' > '], [/ === /g, () => ' !== '], [/ !== /g, () => ' === '], [/ && /g, () => ' || '], [/ \|\| /g, () => ' && '],
  [/ \+ /g, () => ' - '], [/ - /g, () => ' + '], [/ \+= /g, () => ' -= '], [/ -= /g, () => ' += '], [/\+\+/g, () => '--'],
  [/(?<=[ (,[])\d+(?:\.\d+)?(?=[ );,\]]|$)/g, (m) => String(+m + 1)],
];
export function scriptCopies(file: string, text: string): Omit<Copy, 'id'>[] {
  const out: Omit<Copy, 'id'>[] = [];
  text.split('\n').forEach((l, i) => {
    if (/^\s*(\/\/|\*|import|export const api|k\.component)/.test(l)) return;
    // Not inside a comment or a text.
    const code = l.replace(/\/\/.*$/, (c) => ' '.repeat(c.length)).replace(/'[^']*'|"[^"]*"|`[^`]*`/g, (c) => c[0] + '\u0001'.repeat(c.length - 2) + c[0]);
    for (const [re, to] of OPS) for (const m of code.matchAll(re)) {
      // A loop that counts the wrong way never ends: that copy would show nothing of any promise.
      if (m[0] === '++' && /\bfor \([^)]*$/.test(code.slice(0, m.index))) continue;
      // A number a condition is held against is a number of a rule.
      if (/^\d/.test(m[0]) && / (?:[<>]=?|[!=]==) $/.test(code.slice(0, m.index))) {
        for (const by of [1, -1] as const) if (+m[0] + by >= 0) { const t = String(+m[0] + by); out.push({ kind: 'number', value: +m[0], by, key: /(\w+)(?: as number\))? (?:[<>]=?|[!=]==) $/.exec(code.slice(0, m.index))?.[1], file, line: i + 1, was: l, now: l.slice(0, m.index) + t + l.slice(m.index + m[0].length), what: `'${m[0]}' -> '${t}' in '${l.trim().slice(0, 80)}'`, at: [m.index, m.index + m[0].length] }); }
        continue;
      }
      const now = l.slice(0, m.index) + to(m[0]) + l.slice(m.index + m[0].length);
      out.push({ kind: /^ (?:[<>]=?|[!=]==|&&|\|\|) $/.test(m[0]) ? 'cond' : 'script', file, line: i + 1, was: l, now, what: `'${m[0].trim()}' -> '${to(m[0]).trim()}' in '${l.trim().slice(0, 80)}'`, at: [m.index, m.index + m[0].length] });
    }
  });
  return out;
}

export function copiesOf(files: Map<string, string>): Copy[] {
  const out: Omit<Copy, 'id'>[] = [];
  for (const [f, t] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) out.push(...(f.endsWith('.kiln') ? sceneCopies(f, t) : f.endsWith('.ts') ? scriptCopies(f, t) : []));
  // Rules first, then conditions, then the rules' numbers, then the rest of the scripts: what is not tried when the time is up is the last.
  const rank = { rule: 0, cond: 1, number: 2, script: 3, thing: 4 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]).map((c, id) => ({ id, ...c }));
}
export const apply = (text: string, c: Copy): string => { const l = text.split('\n'); if (c.now === '' && c.kind === 'rule') l.splice(c.line - 1, 1, ''); else l[c.line - 1] = c.now; return l.join('\n'); };
