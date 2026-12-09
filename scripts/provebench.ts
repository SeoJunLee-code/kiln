// The bench that judges `kiln prove`: nine archived pilot games (S1, S2, S4 x 3, built
// 2026-12-03), 43 screen checks, and the verdicts an independent AI judge gave them by playing
// (proof/ttvg/pilot/*.json). It runs the executable checks of each spec on each game, times
// each game's whole judgement, and scores the engine's verdict against the judge's, row by row.
//
//   node scripts/provebench.ts            run all nine, print the table, write proof/prove/bench.json
//   node scripts/provebench.ts S4-1 S4-2  only these
//   node scripts/provebench.ts --score    score proof/prove/results/*.json as they are (no run)
//   node scripts/provebench.ts --json     the table as JSON
//
// The pilot games were made and judged with the player page as it was before #146 (2026-12-09:
// every key to the game, the pointer as input, no page keys). Agreement is measured with the model
// of that page (prove's page 'v1', engine main 5e771c6); the same checks are then run with the
// page as it is now ('v2'), and the rows whose verdict the engine change turned are listed apart.
//
// A judge's 'unsure' row has no answer to agree with: it is counted apart (the engine decided
// it or not). A disagreement is not called a mistake of either side here; an independent
// adjudicator decides those from the evidence (proof/prove/ADJUDICATION.md).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const GAMES = ['S1-1', 'S1-2', 'S1-3', 'S2-1', 'S2-2', 'S2-3', 'S4-1', 'S4-2', 'S4-3'];
/** Judge wall clock per game in the pilot (RESULT-2026-12-09.ko.md: subagent wall clock / 3), seconds. */
export const JUDGE_SECONDS: Record<string, number> = { S1: 56 * 60, S2: 32 * 60, S4: 3.6 * 60 };
export const ROWS: Record<string, number> = { S1: 12, S2: 17, S4: 14 };

export type Judge = 'pass' | 'fail' | 'unsure';
export type Engine = 'pass' | 'fail' | 'unknown' | 'human' | 'missing';
export interface EngineRow { v: Engine; why?: string }
export interface EngineResult { game: string; spec: string; ms: number; rows: Record<string, EngineRow>; error?: string }

export interface Score {
  game: string; rows: number; ms: number; judgeS: number; times: number;
  agree: number; disagree: number[]; judgeUnsure: number[]; engineUnknown: number[]; human: number[]; missing: number[];
}

export const specOf = (game: string): string => game.split('-')[0];

export function judgeOf(game: string): Record<string, Judge> {
  const d = JSON.parse(readFileSync(join(ROOT, 'proof/ttvg/pilot', `${game}.json`), 'utf8'));
  return Object.fromEntries(Object.entries(d.checks as Record<string, { v: Judge }>).map(([k, v]) => [k, v.v]));
}

/** One game's engine verdicts against the judge's. */
export function score(r: EngineResult, judge = judgeOf(r.game)): Score {
  const s: Score = { game: r.game, rows: ROWS[specOf(r.game)], ms: r.ms, judgeS: JUDGE_SECONDS[specOf(r.game)], times: 0, agree: 0, disagree: [], judgeUnsure: [], engineUnknown: [], human: [], missing: [] };
  s.times = r.ms > 0 ? (s.judgeS * 1000) / r.ms : 0;
  for (let n = 1; n <= s.rows; n++) {
    const j = judge[String(n)], e = r.rows[String(n)]?.v ?? 'missing';
    if (e === 'missing') s.missing.push(n);
    else if (e === 'human') s.human.push(n);
    else if (e === 'unknown') s.engineUnknown.push(n);
    if (e !== 'pass' && e !== 'fail') continue;
    if (j === 'unsure') s.judgeUnsure.push(n);
    else if (j === e) s.agree++;
    else s.disagree.push(n);
  }
  return s;
}

export function table(scores: Score[]): string {
  const out = ['| game | rows | agree | disagree | judge unsure (engine decided) | engine unknown | human | engine s | judge s | times |', '|---|---|---|---|---|---|---|---|---|---|'];
  const list = (a: number[]): string => (a.length ? a.join(' ') : '-');
  for (const s of scores) out.push(`| ${s.game} | ${s.rows} | ${s.agree} | ${list(s.disagree)} | ${list(s.judgeUnsure)} | ${list(s.engineUnknown)} | ${list(s.human)}${s.missing.length ? ` (missing ${list(s.missing)})` : ''} | ${(s.ms / 1000).toFixed(2)} | ${s.judgeS.toFixed(0)} | ${s.times.toFixed(0)} |`);
  const sum = (f: (s: Score) => number): number => scores.reduce((a, s) => a + f(s), 0);
  const decided = sum((s) => s.agree + s.disagree.length);
  out.push(`| all | ${sum((s) => s.rows)} | ${sum((s) => s.agree)} | ${sum((s) => s.disagree.length)} | ${sum((s) => s.judgeUnsure.length)} | ${sum((s) => s.engineUnknown.length)} | ${sum((s) => s.human.length)} | ${(sum((s) => s.ms) / 1000).toFixed(2)} | ${sum((s) => s.judgeS).toFixed(0)} | ${(sum((s) => s.judgeS * 1000) / Math.max(1, sum((s) => s.ms))).toFixed(0)} |`);
  out.push('', `agreement where both decided: ${sum((s) => s.agree)}/${decided}${decided ? ` (${((100 * sum((s) => s.agree)) / decided).toFixed(1)}%)` : ''}`);
  return out.join('\n');
}

const RESULTS = join(ROOT, 'proof/prove/results');

async function runOne(game: string, page: 'v1' | 'v2' = 'v1'): Promise<EngineResult> {
  const spec = specOf(game), dir = join(ROOT, 'proof/compare/runs-2026-12-03', game, 'game');
  const checks = join(ROOT, 'proof/prove/checks', `${spec}.ts`);
  if (!existsSync(checks)) return { game, spec, ms: 0, rows: {}, error: `no checks at ${checks}` };
  const { prove } = await import('../src/prove.ts');
  const t0 = performance.now();
  const r = await prove(dir, checks, { page });
  const ms = performance.now() - t0;
  const rows: Record<string, EngineRow> = {};
  for (const row of r.rows) rows[String(row.n)] = { v: row.v, why: row.why };
  mkdirSync(join(RESULTS, game), { recursive: true });
  // The verdicts and their evidence are the same on every run; the wall-clock times are not, and
  // go to bench.json only, so a rerun leaves these files as they are unless a verdict changed.
  const steady = { ...r, ms: undefined, game: `proof/compare/runs-2026-12-03/${game}/game`, checks: `proof/prove/checks/${spec}.ts`, rows: r.rows.map(({ ms: _, ...x }) => x) };
  writeFileSync(join(RESULTS, game, page === 'v1' ? 'verdict.json' : 'verdict-v2.json'), JSON.stringify(steady, null, 1) + '\n');
  return { game, spec, ms, rows, error: r.error };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), json = args.includes('--json'), only = args.filter((a) => !a.startsWith('--'));
  const games = only.length ? only : GAMES;
  const results: EngineResult[] = [];
  for (const g of games) {
    if (args.includes('--score')) {
      const f = join(RESULTS, g, 'verdict.json');
      if (!existsSync(f)) { results.push({ game: g, spec: specOf(g), ms: 0, rows: {}, error: 'not run' }); continue; }
      const r = JSON.parse(readFileSync(f, 'utf8'));
      results.push({ game: g, spec: specOf(g), ms: r.ms ?? 0, rows: Object.fromEntries(r.rows.map((x: { n: number; v: Engine; why: string }) => [String(x.n), { v: x.v, why: x.why }])) });
    } else results.push(await runOne(g));
  }
  const scores = results.map((r) => score(r));
  for (const r of results) if (r.error) console.error(`${r.game}: ${r.error}`);
  // The same checks with the page as it is now: what the engine change turned.
  const turned: string[] = [];
  const now: EngineResult[] = [];
  if (!args.includes('--score') && !args.includes('--v1')) for (const r of results) {
    if (r.error) continue;
    const v2 = await runOne(r.game, 'v2');
    now.push(v2);
    for (const [n, row] of Object.entries(v2.rows)) if (row.v !== r.rows[n]?.v) turned.push(`${r.game} row ${n}: ${r.rows[n]?.v} -> ${row.v} (${row.why.slice(0, 140)})`);
  }
  if (json) console.log(JSON.stringify({ scores, turned }, null, 1));
  else {
    console.log('page v1 (the page the pilot was judged with), against the judge:\n' + table(scores));
    if (now.length) console.log(`\npage v2 (now): ${(now.reduce((a, r) => a + r.ms, 0) / 1000).toFixed(2)} s for ${now.length} games; rows the engine change turned: ${turned.length}${turned.map((t) => `\n  ${t}`).join('')}`);
  }
  if (!only.length && !args.includes('--score')) {
    mkdirSync(join(ROOT, 'proof/prove'), { recursive: true });
    writeFileSync(join(ROOT, 'proof/prove/bench.json'), JSON.stringify({ when: new Date().toISOString().slice(0, 10), node: process.version, cpus: (await import('node:os')).cpus().length, page: 'v1', scores, turned }, null, 1) + '\n');
  }
  void readdirSync;
}
