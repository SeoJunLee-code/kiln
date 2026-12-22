// The bar of BAR.ko.md: games and defects written by someone who did not see the prover, judged as they are handed over
// and again after every line the prover offers was pasted in unread.
//   node lab/verify-proof/practice/bar.ts DIR [--list]
// DIR holds the right games, a folder each, and defects.json: [{ game, kind, what, file, edits: [[from, to]] }].
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { complete } from '../engine/lines.ts';
import { verify } from '../engine/verify.ts';
import type { Verdict } from '../engine/verify.ts';
import type { Defect } from './defects.ts';

type Way = 'kept' | 'fitted' | 'dropped';
type Answer = 'right' | 'unproved' | 'wrong';
const WAYS: Way[] = ['kept', 'fitted', 'dropped'], ANSWER: Record<Verdict['answer'], Answer> = { 'right by its promise': 'right', 'not proved': 'unproved', wrong: 'wrong' };
const DIR = resolve(process.argv[2]), list = process.argv.includes('--list'), tmp = mkdtempSync(join(tmpdir(), 'kiln-bar-'));

/** What failed is written anew to what the game does, or taken out, until nothing fails. As score.ts does it. */
async function agree(dir: string, way: Way): Promise<void> {
  if (way !== 'kept') for (let round = 0; round < 8; round++) {
    const v = await verify(dir, { sieve: false, budget: 0.1 });
    if (!v.failed.length) return;
    for (const from of new Set(v.failed.map((f) => f.from))) {
      const ls = readFileSync(join(dir, from), 'utf8').split('\n');
      for (const f of v.failed.filter((x) => x.from === from && x.line)) {
        const real = /^actual ([^,\s]+)/.exec(f.note)?.[1], l = ls[f.line - 1];
        ls[f.line - 1] = way === 'fitted' && real !== undefined && !/no '/.test(f.note) && / == \S+( at \d+)?$/.test(l) ? l.replace(/ == \S+?(?= at |$)/, ` == ${real}`) : '';
      }
      writeFileSync(join(dir, from), ls.join('\n'));
    }
  }
}
const why = (v: Verdict): string => [...(v.cannot ?? []), ...v.failed.map((f) => `FAIL ${f.from}:${f.line} ${f.text} (${f.note.slice(0, 60)})`), ...(v.look?.errors ?? []), ...v.twice, ...v.rows.filter((r) => r.v === 'loose' || r.v === 'none').map((r) => `check ${r.n}: ${r.why.join('; ')}`), ...v.unpromised.map((k) => `nobody promises ${k.what}`), ...v.untouched.map((k) => `no play comes to ${k.file}:${k.line} ${k.was.trim()}`), ...(v.hidden ?? []).map((h) => `check ${h.n}: ${h.name} is ${h.how}`), ...(v.look?.unseen ?? []), ...(v.unlike ?? [])].join(' | ').slice(0, 600);

let n = 0, whole = false;
process.on('exit', (code) => { if (!whole) console.log(`ENDED EARLY (code ${code}): this is no score`); });
/** As it is handed over, and after the pasting. */
async function both(game: string, d?: Defect, way: Way = 'kept'): Promise<{ now: Verdict; then: Verdict; lines: number }> {
  const dir = join(tmp, String(n++));
  cpSync(join(DIR, game), dir, { recursive: true });
  if (d) {
    let t = readFileSync(join(dir, d.file), 'utf8');
    for (const [a, b] of d.edits) { if (!t.includes(a)) throw new Error(`${d.game}: '${a}' is not in ${d.file}`); t = t.replace(a, () => b); }
    writeFileSync(join(dir, d.file), t);
    await agree(dir, way);
  }
  try { const now = await verify(dir, { budget: 5 }); if (now.answer !== 'not proved') return { now, then: now, lines: 0 }; const { v, put } = await complete(dir); return { now, then: v, lines: put.length }; } finally { rmSync(dir, { recursive: true, force: true }); }
}

const games = readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(DIR, e.name, 'CHECKS.md'))).map((e) => e.name).sort(), base = new Map<string, Answer>();
for (const g of games) {
  const r = await both(g);
  base.set(g, ANSWER[r.then.answer]);
  console.log(`${g}: ${ANSWER[r.now.answer]}, after ${r.lines} lines ${ANSWER[r.then.answer]}, ${(r.now.ms.all / 1000).toFixed(1)} s${r.now.answer === 'right by its promise' ? '' : `\n    ${why(r.now)}`}${r.then.answer === 'right by its promise' || r.then === r.now ? '' : `\n    then: ${why(r.then)}`}`);
}
const rows: { d: Defect; way: Way; now: Answer; then: Answer }[] = [];
for (const d of JSON.parse(readFileSync(join(DIR, 'defects.json'), 'utf8')) as Defect[]) for (const way of WAYS) {
  const r = await both(d.game, d, way), row = { d, way, now: ANSWER[r.now.answer], then: ANSWER[r.then.answer] };
  rows.push(row);
  if (list || row.now === 'right' || row.then === 'right') console.log(`${row.now === 'right' ? 'FALSE PASS' : row.then === 'right' ? 'PASTED    ' : row.now.padEnd(10)} ${way.padEnd(7)} ${d.kind.padEnd(7)} ${d.game}: ${d.what}${row.now === 'right' ? '' : ` -- ${why(r.now).slice(0, 200)}`}`);
}
rmSync(tmp, { recursive: true, force: true });
const count = (xs: Answer[], a: Answer): number => xs.filter((x) => x === a).length, pct = (a: number, b: number): string => `${a} of ${b}${b ? ` (${((100 * a) / b).toFixed(1)}%)` : ''}`;
console.log(`\nright games ${games.length}: right at the end ${count([...base.values()], 'right')}, held up at the end ${count([...base.values()], 'unproved')}, called wrong ${count([...base.values()], 'wrong')}`);
const open = rows.filter((r) => base.get(r.d.game) === 'right');
for (const [name, xs] of [['all defects', rows], ['of games that end right', open]] as const) console.log(`${name}: false passes as handed over ${pct(xs.filter((r) => r.now === 'right').length, xs.length)}, after pasting ${pct(xs.filter((r) => r.then === 'right').length, xs.length)}; ${WAYS.map((w) => { const y = xs.filter((r) => r.way === w); return `${w} ${y.filter((r) => r.now === 'right').length} / ${y.filter((r) => r.then === 'right').length} of ${y.length}`; }).join(', ')}`);
whole = true;
