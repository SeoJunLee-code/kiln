// The ledger of agent runs: one JSON line per run in bench/agent-runs.jsonl, so cost can be put
// beside success. A run's price alone says little; what the engine is for is games that work,
// so the figure that matters is the price of the runs divided by the runs that succeeded.
//
//   node scripts/ledger.ts add LOG.jsonl --spec H3 [--class 3d-physics] [--game DIR] [--engine SHA] [--setup kiln]
//        [--effort medium] [--judge pass|fail] [--note TEXT] [--ledger FILE]
//       reads the log with agentcost, runs `done` on the game folder (the engine's own verdict,
//       no screen) and appends a line.
//   node scripts/ledger.ts report [--by spec,setup,model,effort,engine] [--ledger FILE]
//       per group: runs, done passed, judged passed, median and total price, and the price per
//       success two ways: per run that passed `done`, and per run a person or judge passed.
//       TTVG judge runs are also kept apart by judge protocol (key ends in @v1.3, @v1.4).
//
// What counts as success is said in every column: `done` is the engine checking the game
// against the agent's own expects and the play-through; `judge` is someone looking at the screen.
// A run with neither recorded is in the price columns and in no success column. The first lines
// come from proof/compare/BASELINE.md and REMEASURE.md (their `source` field), measured before
// `done` existed: they record only that each game passed its own test and check (selfTest).
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cost } from './agentcost.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** KILN_LEDGER names another file (the tests use one, so they never write the kept ledger). */
export const LEDGER = process.env.KILN_LEDGER ? resolve(process.env.KILN_LEDGER) : join(ROOT, 'bench', 'agent-runs.jsonl');

export interface Run {
  date: string; spec: string;
  /** What kind of game the spec asks for (scripts/agentrun.ts classify): what routing compares. */
  class?: string;
  setup: string; engine: string; model: string; effort: string;
  usd: number; turns: number; output: number | null; seconds: number | null; failures: number | null;
  /** The engine's `done` on the game folder: true passed, false failed, null not run. */
  done: boolean | null;
  /** Someone looked at the screen: 'pass', 'fail', or null. */
  judge: 'pass' | 'fail' | null;
  selfTest?: boolean; steps?: { model: string; effort: string; usd: number; done: boolean | null }[];
  source?: string; note?: string;
}

/** The judge protocol of a TTVG judge's line, from its source (ttvg-v1.4 -> v1.4); undefined for every other run. */
export const judgedBy = (r: Pick<Run, 'setup' | 'source'>): string | undefined =>
  /^judge/.test(r.setup) ? /^ttvg-(.+)$/.exec(r.source ?? '')?.[1] : undefined;

export function readLedger(file = LEDGER): Run[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('//')).map((l) => JSON.parse(l) as Run);
}

const median = (xs: number[]): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface Group { key: string; runs: number; done: number; doneKnown: number; judged: number; judgedPass: number; median: number; total: number; perDone: number | null; perJudged: number | null }

/** The ledger grouped by the fields named, with the price of a success. Judge runs of two protocols never share a group: their times and prices are not comparable. */
export function summarize(runs: Run[], by: (keyof Run)[] = ['spec', 'setup', 'model', 'effort']): Group[] {
  const groups = new Map<string, Run[]>();
  for (const r of runs) {
    const protocol = by.includes('source') ? undefined : judgedBy(r);
    const key = by.map((k) => String(r[k] ?? '-')).join(' ') + (protocol ? ` @${protocol}` : '');
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, rs]) => {
    const total = rs.reduce((n, r) => n + r.usd, 0);
    const done = rs.filter((r) => r.done === true).length, judgedPass = rs.filter((r) => r.judge === 'pass').length;
    const doneKnown = rs.filter((r) => r.done !== null).length, judged = rs.filter((r) => r.judge !== null).length;
    // Price per success over the runs whose success is known, so unknown runs do not count as failures.
    const known = (f: (r: Run) => boolean): number => rs.filter(f).reduce((n, r) => n + r.usd, 0);
    return {
      key, runs: rs.length, done, doneKnown, judged, judgedPass, median: median(rs.map((r) => r.usd)), total,
      perDone: doneKnown ? (done ? known((r) => r.done !== null) / done : Infinity) : null,
      perJudged: judged ? (judgedPass ? known((r) => r.judge !== null) / judgedPass : Infinity) : null,
    };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

export function reportText(groups: Group[], by: string[]): string {
  const money = (v: number | null): string => (v === null ? 'unknown' : v === Infinity ? 'no success' : `$${v.toFixed(3)}`);
  return [
    `${by.join(' ')} | runs | done passed | judged passed | median | total | per done pass | per judged pass`,
    ...groups.map((g) => `${g.key} | ${g.runs} | ${g.doneKnown ? `${g.done}/${g.doneKnown}` : '-'} | ${g.judged ? `${g.judgedPass}/${g.judged}` : '-'} | $${g.median.toFixed(3)} | $${g.total.toFixed(2)} | ${money(g.perDone)} | ${money(g.perJudged)}`),
  ].join('\n') + '\n';
}

/** The engine's `done` on a game folder: true, false, or null when it could not be run. */
export function doneOf(game: string, engine = ROOT): { ok: boolean | null; text: string } {
  const r = spawnSync(process.execPath, [join(engine, 'src', 'cli.ts'), 'done', game], { encoding: 'utf8', timeout: 600_000 });
  if (r.status === null || r.status === 2 && !/done/.test(r.stdout)) return { ok: null, text: r.stdout + r.stderr };
  return { ok: r.status === 0, text: r.stdout };
}

function main(argv: string[]): number {
  const flag = (n: string): string | undefined => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const file = flag('--ledger') ?? LEDGER;
  if (argv[0] === 'report') {
    const by = (flag('--by') ?? 'spec,setup,model,effort').split(',') as (keyof Run)[];
    process.stdout.write(reportText(summarize(readLedger(file), by), by));
    return 0;
  }
  if (argv[0] === 'add' && argv[1]) {
    const c = cost(readFileSync(argv[1], 'utf8'));
    const game = flag('--game');
    const done = game ? doneOf(resolve(game)).ok : null;
    const judge = flag('--judge');
    const run: Run = {
      date: new Date().toISOString().slice(0, 10), spec: flag('--spec') ?? '?', ...(flag('--class') ? { class: flag('--class') } : {}), setup: flag('--setup') ?? 'kiln', engine: flag('--engine') ?? '?',
      model: c.model, effort: flag('--effort') ?? '?', usd: c.usd, turns: c.turns, output: c.output, seconds: c.seconds, failures: c.failures,
      done, judge: judge === 'pass' || judge === 'fail' ? judge : null, ...(flag('--note') ? { note: flag('--note') } : {}),
    };
    appendFileSync(file, JSON.stringify(run) + '\n');
    console.log(`added ${run.spec} ${run.model} $${run.usd.toFixed(3)} turns=${run.turns} done=${run.done}`);
    return 0;
  }
  console.log('E K002 usage: node scripts/ledger.ts add LOG.jsonl --spec NAME [--game DIR] | report [--by FIELDS]');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
