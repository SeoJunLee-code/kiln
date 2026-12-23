// The six lines of the finish exam from what the runs left: every step's folder (bench/versus3/run.ts) and the talks (person.ts). It says no word
// of a game but its number, so it may be printed where everybody reads.
//   node bench/finish/report.ts DIR [DIR DIR] [--talk DIR] [--way kiln,NAME]    a step a folder; the ways are all that are no rival
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { armOf, collect, type Look, type Row } from '../versus3/run.ts';
import { fits, type Talked, type Tried } from './person.ts';
import { RIVALS, table, type Exam } from './six.ts';

const lines = <T>(f: string): T[] => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T) : []);
export function examOf(steps: { rows: Row[]; looks: Look[] }[], talks: Talked[] = [], tried: Tried[] = []): Exam {
  const rows = steps.flatMap((s) => s.rows), ways = new Set(rows.map((r) => armOf(r.run)).filter((a) => !RIVALS.includes(a)));
  return {
    runs: rows.map(({ run: r, score: s }) => ({ game: r.game, rep: r.rep, arm: armOf(r), usd: r.usd, seconds: r.seconds, cut: !!r.capped, void: r.peeked, starts: s.starts, kept: s.kept, of: s.of, verify: s.verify, ...(s.planted ? { planted: { planted: s.planted.planted, caught: s.planted.caught } } : {}) })),
    asked: steps.flatMap((s) => s.looks).filter((l) => l.answer).map((l) => ({ game: l.game, rep: l.rep, a: l.a, b: l.b, ...(l.answer!.better === 'same' ? {} : { chose: l.answer!.better === 'A' ? l.a : l.b }) })),
    talks: talks.filter((t) => !t.void).map((t) => ({ game: t.game, arm: t.arm, said: t.said })), personFit: fits(tried).fit, candidates: Math.max(1, ways.size),
  };
}
/** Whether the judge knew what it looked at, and what it chose where it did and where it did not: a cover that leaks is no cover. */
export function leak(looks: Look[]): string {
  const l = looks.filter((x) => x.answer && x.guess), knew = l.filter((x) => x.guess!.A === x.a && x.guess!.B === x.b), won = (of: Look[]): string => { const c = of.filter((x) => x.answer!.better !== 'same').map((x) => (x.answer!.better === 'A' ? x.a : x.b)); return `${c.filter((a) => !RIVALS.includes(a)).length} of ${c.length}`; };
  return `The judge named both makers right in ${knew.length} of ${l.length} looks; a way that is no rival was chosen in ${won(knew)} of those and in ${won(l.filter((x) => !knew.includes(x)))} of the others.`;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), of = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a.splice(i, 2)[1]; }, talk = of('--talk'), way = of('--way')?.split(',');
  if (!a.length) { console.log('node bench/finish/report.ts DIR [DIR DIR] [--talk DIR] [--way kiln,NAME]'); process.exitCode = 2; } else {
    const steps = a.map((d) => collect(resolve(d))), e = examOf(steps, talk ? lines<Talked>(join(talk, 'talks.jsonl')) : [], talk ? lines<Tried>(join(talk, 'fit.jsonl')) : []), looks = steps.flatMap((s) => s.looks);
    console.log(table(e, way ?? [...new Set(e.runs.map((r) => r.arm))].filter((x) => !RIVALS.includes(x))));
    if (looks.length) console.log(`\n${leak(looks)}`);
  }
}
