// The totals of the parts that bar.ts wrote (each has a DATA line).   node lab/verify-proof/practice/bartotal.ts FILE...
import { readFileSync } from 'node:fs';
type Answer = 'right' | 'unproved' | 'wrong';
interface Row { game: string; way: string; d?: { kind: string; what: string }; now: Answer; machine: Answer; memory: Answer; liar: Answer; liarMemory: Answer; reader: Answer; readerMemory: Answer; extra: number }
const rows = process.argv.slice(2).flatMap((f) => { const m = /^DATA (.*)$/m.exec(readFileSync(f, 'utf8')); if (!m) throw new Error(`${f} has no DATA line: it did not end`); return JSON.parse(m[1]) as Row[]; });
const right = rows.filter((r) => !r.d), bad = rows.filter((r) => r.d), pct = (a: number, b: number): string => `${a}/${b}${b ? ` (${((100 * a) / b).toFixed(1)}%)` : ''}`;
console.log(`| filled in by | right games: right / held up / called wrong | false passes, defects of the games that end right | of all defects | kept / fitted / dropped |\n|---|---|---|---|---|`);
for (const [k, name] of [['now', 'nobody (as handed over)'], ['machine', 'the machine, no memory'], ['memory', 'the machine, with memory'], ['liar', 'the machine that says "nobody asked", no memory'], ['liarMemory', 'the same, with memory'], ['reader', 'the reader, no memory'], ['readerMemory', 'the reader, with memory']] as const) {
  const base = k === 'memory' ? 'machine' : k === 'liarMemory' ? 'liar' : k === 'readerMemory' ? 'reader' : k, ends = new Set(right.filter((r) => r[base] === 'right').map((r) => r.game)), open = bad.filter((r) => ends.has(r.game)), n = (a: Answer): number => right.filter((r) => r[base] === a).length;
  console.log(`| ${name} | ${n('right')} / ${n('unproved')} / ${n('wrong')} | ${pct(open.filter((r) => r[k] === 'right').length, open.length)} | ${pct(bad.filter((r) => r[k] === 'right').length, bad.length)} | ${['kept', 'fitted', 'dropped'].map((w) => open.filter((r) => r.way === w && r[k] === 'right').length).join(' / ')} |`);
}
const told = right.filter((r) => r.reader === 'right' && r.extra);
console.log(`right games that the reader made right with something nobody asked for: ${told.length} (${told.map((r) => `${r.game} ${r.extra}`).join(', ')})`);
