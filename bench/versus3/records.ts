// What the saved Kiln and Godot series say, read again: no model, no money. A run's process stayed open for up to ten minutes when the agent had
// left a command running in the background, and that wait was counted as building; `answered` stops at the agent's own last word before it.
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
const mid = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = fileURLToPath(new URL('../../proof/ttvg/', import.meta.url)), all = records(base, process.argv[2] ? process.argv.slice(2) : readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  console.log('| set | spec | engine | series | passed | first build $ | all builds $ | building s (as counted) | building s (until answered) | judging s | judging $ | build + judge s, corrected | checks pass/fail/unsure at the end |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const g of Map.groupBy(all, (r) => `${r.set} | ${r.spec} | ${r.engine}`)) {
    const m = (one: (r: Record) => number, d = 0): string => mid(g[1].map(one)).toFixed(d);
    console.log(`| ${g[0]} | ${g[1].length} | ${g[1].filter((r) => r.passed).length} | ${m((r) => r.firstUsd, 2)} | ${m((r) => r.buildUsd, 2)} | ${m((r) => r.wall)} | ${m((r) => r.answered)} | ${m((r) => r.judge)} | ${m((r) => r.judgeUsd, 2)} | ${m((r) => r.answered + r.judge)} | ${g[1].map((r) => `${r.pass}/${r.fail}/${r.unsure}`).join(', ')} |`);
  }
}
