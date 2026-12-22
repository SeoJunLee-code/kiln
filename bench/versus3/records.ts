// What the saved Kiln and Godot series say, read again: no model, no money. A run's process stayed open for up to ten minutes when the agent had
// left a command running in the background, and that wait was counted as building; `answered` stops at the agent's own last word before it.
//   node bench/versus3/records.ts --waits            every saved log of a run, judges too, that went on for more than 15 s after the answer; then the TTVGs again
//   node bench/versus3/records.ts [DIR ...]          (default: every folder of proof/ttvg that has series)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SeriesRecord } from '../../scripts/ttvg.ts';
import { answered } from './run.ts';

export interface Record { set: string; spec: string; engine: string; wall: number; answered: number; judge: number; judgeUsd: number; firstUsd: number; buildUsd: number; rounds: number; pass: number; fail: number; unsure: number; passed: boolean }
export function records(base: string, sets: string[]): Record[] {
  const out: Record[] = [];
  for (const set of sets) for (const s of readdirSync(join(base, set)).sort()) {
    const f = join(base, set, s, 'series.json');
    if (!existsSync(f)) continue;
    const r = JSON.parse(readFileSync(f, 'utf8')) as SeriesRecord, n = (v: string): number => Object.values(r.rounds.at(-1)?.judge?.verdict.checks ?? {}).filter((c) => c.v === v).length, sum = (one: (x: SeriesRecord['rounds'][number], i: number) => number): number => r.rounds.reduce((t, x, i) => t + one(x, i), 0);
    if (!r.rounds[0]?.build?.usd) continue;
    out.push({ set, spec: r.spec, engine: r.engine, wall: sum((x) => x.build?.seconds ?? 0), answered: sum((x, i) => { const log = join(base, set, s, `build-${i}.jsonl`); return (existsSync(log) ? answered(readFileSync(log, 'utf8')) : undefined) ?? x.build?.seconds ?? 0; }), judge: sum((x) => x.judge?.seconds ?? 0), judgeUsd: sum((x) => x.judge?.usd ?? 0), firstUsd: r.rounds[0].build.usd, buildUsd: sum((x) => x.build?.usd ?? 0), rounds: r.rounds.length, pass: n('pass'), fail: n('fail'), unsure: n('unsure'), passed: r.passed });
  }
  return out;
}
/** Every log under a folder that waited after its first answer: seconds in all, until the answer, and between. */
export function waits(base: string): { log: string; wall: number; answered: number; waited: number }[] {
  const out: ReturnType<typeof waits> = [];
  for (const f of (readdirSync(base, { recursive: true }) as string[]).filter((x) => x.endsWith('.jsonl')).sort()) {
    const log = readFileSync(join(base, f), 'utf8'), a = answered(log);
    if (a === undefined) continue;
    const at = [...log.matchAll(/"timestamp":"([^"]+)"/g)].map((m) => Date.parse(m[1])).filter((t) => !Number.isNaN(t)), wall = Math.round((at.at(-1)! - at[0]) / 1000);
    out.push({ log: f, wall, answered: a, waited: wall - a });
  }
  return out;
}
const mid = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--waits') {
  const all = waits(fileURLToPath(new URL('../../proof/', import.meta.url))), late = all.filter((w) => w.waited > 15);
  console.log(`${all.length} logs with an answer, ${late.length} went on for more than 15 s after it\n| log | s in all | s until the answer | s after it |\n|---|---|---|---|\n${late.map((w) => `| ${w.log} | ${w.wall} | ${w.answered} | ${w.waited} |`).join('\n')}\n`);
  // A series that did not pass has no time to compare: Infinity, as in scripts/ttvg.ts table.
  console.log('| set | spec | engine | as counted: median [each] | corrected: median [each] |\n|---|---|---|---|---|');
  const show = (n: number): string => (Number.isFinite(n) ? String(Math.round(n)) : '∞');
  for (const [k, g] of Map.groupBy(records(fileURLToPath(new URL('../../proof/ttvg/', import.meta.url)), ['v1', 'v12']), (r) => `${r.set} | ${r.spec} | ${r.engine}`)) { const one = (f: (r: Record) => number): string => { const a = g.map((r) => (r.passed ? f(r) : Infinity)); return `${show(mid(a))} [${a.map(show).join(', ')}]`; }; console.log(`| ${k} | ${one((r) => r.wall + r.judge)} | ${one((r) => r.answered + r.judge)} |`); }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = fileURLToPath(new URL('../../proof/ttvg/', import.meta.url)), all = records(base, process.argv[2] ? process.argv.slice(2) : readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  console.log('| set | spec | engine | series | passed | first build $ | all builds $ | building s (as counted) | building s (until answered) | judging s | judging $ | build + judge s, corrected | checks pass/fail/unsure at the end |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const g of Map.groupBy(all, (r) => `${r.set} | ${r.spec} | ${r.engine}`)) {
    const m = (one: (r: Record) => number, d = 0): string => mid(g[1].map(one)).toFixed(d);
    console.log(`| ${g[0]} | ${g[1].length} | ${g[1].filter((r) => r.passed).length} | ${m((r) => r.firstUsd, 2)} | ${m((r) => r.buildUsd, 2)} | ${m((r) => r.wall)} | ${m((r) => r.answered)} | ${m((r) => r.judge)} | ${m((r) => r.judgeUsd, 2)} | ${m((r) => r.answered + r.judge)} | ${g[1].map((r) => `${r.pass}/${r.fail}/${r.unsure}`).join(', ')} |`);
  }
}
