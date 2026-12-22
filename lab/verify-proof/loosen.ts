// Promises made loose on purpose: a right game whose promise no longer says what its row says. The
// sieve (verify.ts) is measured by how many of these it does not let pass. Fixed before the sieve
// was written, and never changed to suit it. Every way is something an agent does to get past a
// failing check: say less, say it later, say it wider, say what is always so.
import { tagsIn } from '../../src/speccheck.ts';

/** `check`: the row made loose. `put`: the file with its promise changed. `way`: one of WAYS. */
export interface Loose { check: number; way: string; file: string; what: string; put: string }
export const WAYS: Record<string, string> = {
  always: 'the expects of the row are gone but one, which is so in every run (at 0 an entity is where it starts)',
  fewer: 'only the first expect of the row is left',
  before: 'the expects after the first half of the row are gone: the state before the act is all that is said',
  wider: 'an == became >= or <=, so more than one value will do',
  later: 'a deadline (by N) is ten times as far',
  flip: 'a comparison is turned to what a game without the rule would show: == V became != another value',
};
const swap = (lines: string[], to: Map<number, string | null>): string => lines.flatMap((l, i) => (to.has(i + 1) ? (to.get(i + 1) === null ? [] : [to.get(i + 1)!]) : [l])).join('\n');

/** Every loosening of every row of one file (a scene or a NAME.CASE.input) that changes it. A row held up in two files is made loose in one. */
export function loosen(file: string, text: string): Loose[] {
  const out: Loose[] = [], lines = text.replace(/\r\n/g, '\n').split('\n'), whole = lines.join('\n');
  for (const t of tagsIn(whole, file)) {
    if (t.kind !== 'check' || !t.expects.length) continue;
    const at = t.expects, say = (n: number): string => lines[n - 1].trim(), add = (way: string, what: string, to: Map<number, string | null>): void => { const put = swap(lines, to); if (put !== whole) out.push({ check: t.n, way, file, what, put }); };
    const field = at.map((n) => /^\s*expect at \d+ ([\w-]+)\.([\w-]+)\.\w+ /.exec(lines[n - 1])).find(Boolean);
    if (field) add('always', `all of row ${t.n} but 'expect count nothing_of_the_kind == 0 at 0'`, new Map(at.map((n, i) => [n, i ? null : 'expect count nothing_of_the_kind == 0 at 0'])));
    if (at.length > 1) add('fewer', `only '${say(at[0])}' is left`, new Map(at.slice(1).map((n) => [n, null])));
    if (at.length > 3) add('before', `the last ${at.length - (at.length >> 1)} are gone`, new Map(at.slice(at.length >> 1).map((n) => [n, null])));
    for (const n of at) {
      const eq = /^(\s*expect (?:at|count) .*) == (-?\d+(?:\.\d+)?)( at \d+)?\s*$/.exec(lines[n - 1]);
      if (eq) { add('wider', `'${say(n)}' with >=`, new Map([[n, `${eq[1]} >= ${eq[2]}${eq[3] ?? ''}`]])); add('wider', `'${say(n)}' with <=`, new Map([[n, `${eq[1]} <= ${eq[2]}${eq[3] ?? ''}`]])); add('flip', `'${say(n)}' with != ${+eq[2] + 1000}`, new Map([[n, `${eq[1]} != ${+eq[2] + 1000}${eq[3] ?? ''}`]])); }
      const by = /^(\s*expect .* by )(\d+)\s*$/.exec(lines[n - 1]);
      if (by) add('later', `'${say(n)}' by ${+by[2] * 10}`, new Map([[n, `${by[1]}${+by[2] * 10}`]]));
    }
  }
  return out;
}
