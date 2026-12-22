// The C1 pilot (docs/AMBITION-2026-12-08.ko.md, "C1"; proof/c1/PLAN.ko.md): what the runs are given,
// the budget gate before each run, and the record afterwards. It spends nothing itself.
//
//   node scripts/c1pilot.ts prep --commit SHA --engine DIR --out RUNS --round N [--specs N1,N2,...]
//       checks the seals, writes RUNS/given/ID.md (what the agent reads) and RUNS/contracts/rN-ID.json
//       (scripts/agentrun.ts --contract), and prints the engine-copy and agentrun commands. Prints no
//       spec text: S3, S5 and S6 give the agent only the text between their two lines.
//   node scripts/c1pilot.ts gate --next ID [--ledger FILE]
//       the pilot's spend so far (ledger lines of pilot specs) and whether the next run may start:
//       spend + that run's ceiling must stay within the cap for runs. Exit 0 go, 3 stop.
//   node scripts/c1pilot.ts report --runs RUNS [--outcomes FILE]
//       per spec: runs, done, independent result, price, time, turns, causes of failure.
//
// The independent checks (proof/c1/checks/) are never copied into a run folder or an engine copy.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readLedger } from './ledger.ts';
import type { Run } from './ledger.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const C1 = join(ROOT, 'proof', 'c1');
const SEALED = join(ROOT, 'proof', 'compare', 'sealed');

/** The whole pilot budget (owner, 2026-12-09) and the part kept for the automatic judge. */
export const CAP = 25, JUDGE_RESERVE = 1.5, RUN_CAP = CAP - JUDGE_RESERVE;

export interface PilotSpec { id: string; tier: 1 | 2 | 3 | 4; est: number; ceiling: number; file: string; sealed: 'c1' | 'compare' }
/** Tier, expected price of a run (a guess from the ledger's medians, not a measurement) and the per-run ceiling. */
export const PILOT: PilotSpec[] = [
  ['N1', 1, 0.35, 1.5], ['N2', 1, 0.4, 1.5], ['N3', 2, 0.7, 2.5], ['N4', 2, 0.7, 2.5], ['N5', 2, 0.8, 2.5],
  ['S3', 2, 0.6, 2.5], ['S5', 2, 0.7, 2.5], ['S6', 2, 0.7, 2.5],
  ['N8', 3, 1.0, 3.5], ['N6', 3, 1.5, 4], ['N7', 3, 1.8, 4], ['N9', 4, 2.0, 5], ['N10', 4, 2.5, 5],
].map(([id, tier, est, ceiling]) => {
  const s = String(id).startsWith('S');
  return { id: String(id), tier: tier as PilotSpec['tier'], est: Number(est), ceiling: Number(ceiling), file: s ? join(SEALED, `${id}.md`) : join(C1, 'specs', `${id}.md`), sealed: s ? 'compare' : 'c1' };
});

/** Lines of a SEAL.sha256 file whose hash does not match the file beside it. */
export function sealFailures(dir: string): string[] {
  const bad: string[] = [];
  for (const line of readFileSync(join(dir, 'SEAL.sha256'), 'utf8').split('\n').filter((l) => l.trim())) {
    const [hash, name] = line.trim().split(/\s+/);
    const file = join(dir, name);
    if (!existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex') !== hash) bad.push(name);
  }
  return bad;
}

/** What the agent reads: for the 2026-11-28 specs the text between the first and the last `---` line, else the whole file. */
export function givenText(markdown: string, betweenLines: boolean): string {
  if (!betweenLines) return markdown;
  const lines = markdown.split('\n');
  const seps = lines.flatMap((l, i) => (/^---\s*$/.test(l) ? [i] : []));
  if (seps.length < 2) throw new Error('E K002 a sealed spec needs two --- lines around the text the agent reads');
  return lines.slice(seps[0] + 1, seps[seps.length - 1]).join('\n').trim() + '\n';
}

const filesUnder = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? filesUnder(join(dir, n)) : [join(dir, n)]));

function prep(flag: (k: string) => string | undefined, log: (s: string) => void): number {
  const commit = flag('--commit'), engine = flag('--engine'), out = flag('--out'), round = flag('--round') ?? '1';
  if (!commit || !engine || !out) { log('E K002 prep needs --commit SHA --engine DIR --out RUNS'); return 2; }
  const bad = [...sealFailures(C1).map((n) => `proof/c1/${n}`), ...sealFailures(SEALED).map((n) => `proof/compare/sealed/${n}`)];
  if (bad.length) { log(`E K010 seal broken: ${bad.join(', ')}. A spec whose hash no longer matches is not held out.`); return 2; }
  const want = flag('--specs')?.split(',');
  const specs = PILOT.filter((p) => !want || want.includes(p.id));
  mkdirSync(join(out, 'given'), { recursive: true }); mkdirSync(join(out, 'contracts'), { recursive: true });
  log(`# engine copy (once per commit; proof/ is removed so no spec or check is reachable from a run)`);
  log(`git archive ${commit} | tar -x -C ${engine} && rm -rf ${join(engine, 'proof')} && npm ci --prefix ${join(engine, 'backends', 'rapier')}`);
  log(`# round ${round}: before each run, node scripts/c1pilot.ts gate --next ID; stop on exit 3`);
  for (const p of specs) {
    const given = join(out, 'given', `${p.id}.md`);
    writeFileSync(given, givenText(readFileSync(p.file, 'utf8'), p.sealed === 'compare'));
    const contract: Record<string, unknown> = { spec: given, name: p.id, out: join(out, `r${round}`), engine, models: 'sonnet55:medium', route: 'first', repeat: 1, parallel: 1, budget: p.ceiling, timeout: 3600 };
    if (p.id === 'S3') {
      const start = join(ROOT, 'proof', 'compare', 'runs-2026-12-03', 'S1-1', 'game');
      contract.files = Object.fromEntries(filesUnder(start).map((f) => [join('game', relative(start, f)), f]));
      contract.note = 'S3 starts from the S1-1 game of 2026-12-03; the session that runs it checks S3 for its own prompt and files';
    }
    const file = join(out, 'contracts', `r${round}-${p.id}.json`);
    writeFileSync(file, JSON.stringify(contract, null, 2) + '\n');
    log(`node scripts/c1pilot.ts gate --next ${p.id} && node scripts/agentrun.ts --contract ${file}    # tier ${p.tier}, ceiling $${p.ceiling}`);
  }
  return 0;
}

/** Spend so far on pilot specs, and whether a run of `next` may start under the cap. */
export function gate(runs: Run[], next: string): { spent: number; ceiling: number; go: boolean } {
  const ids = new Set(PILOT.map((p) => p.id));
  const spent = runs.filter((r) => ids.has(r.spec)).reduce((s, r) => s + r.usd, 0);
  const ceiling = PILOT.find((p) => p.id === next)?.ceiling ?? NaN;
  return { spent, ceiling, go: spent + ceiling <= RUN_CAP };
}

export interface Outcome { run: string; spec: string; judge: 'person' | 'auto' | 'both'; checks: Record<string, 'pass' | 'fail' | 'skip' | 'unsure'>; cause?: string | null; note?: string }
export interface Row { spec: string; tier: number; runs: number; done: number; judged: number; strict: number; usable: number; total: number; median: number; seconds: number; turns: number; perStrict: number | null; causes: Record<string, number> }

const median = (xs: number[]): number => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** A judged run passes strictly when no check failed; it is usable at 80% or more of the checks it judged. */
export function verdict(o: Outcome): { strict: boolean; usable: boolean } {
  const v = Object.values(o.checks).filter((x) => x === 'pass' || x === 'fail');
  const pass = v.filter((x) => x === 'pass').length;
  return { strict: v.length > 0 && pass === v.length, usable: v.length > 0 && pass / v.length >= 0.8 };
}

/** Per spec: the summaries of the runs (agentrun's summary.json, by folder) beside their outcomes. */
export function rows(summaries: { run: string; s: Run }[], outcomes: Outcome[]): Row[] {
  const by = new Map(outcomes.map((o) => [o.run, o]));
  return PILOT.flatMap((p) => {
    const mine = summaries.filter((x) => x.s.spec === p.id);
    if (!mine.length) return [];
    const judged = mine.map((x) => by.get(x.run)).filter((o): o is Outcome => !!o);
    const strict = judged.filter((o) => verdict(o).strict).length, total = mine.reduce((t, x) => t + x.s.usd, 0);
    const causes: Record<string, number> = {};
    for (const o of judged) if (o.cause) causes[o.cause] = (causes[o.cause] ?? 0) + 1;
    return [{
      spec: p.id, tier: p.tier, runs: mine.length, done: mine.filter((x) => x.s.done).length, judged: judged.length, strict,
      usable: judged.filter((o) => verdict(o).usable).length, total, median: median(mine.map((x) => x.s.usd)),
      seconds: median(mine.map((x) => x.s.seconds ?? NaN).filter((n) => !Number.isNaN(n))), turns: median(mine.map((x) => x.s.turns)),
      perStrict: strict ? total / strict : null, causes,
    }];
  });
}

export function rowsText(rs: Row[]): string {
  const head = 'spec tier | runs | done | judged | all checks | >=80% | median $ | total $ | $ per success | median s | median turns | causes';
  const line = (r: Row) => [`${r.spec} T${r.tier}`, r.runs, `${r.done}/${r.runs}`, r.judged, `${r.strict}/${r.judged}`, `${r.usable}/${r.judged}`, r.median.toFixed(2), r.total.toFixed(2),
    r.perStrict === null ? (r.judged ? 'no success' : 'unjudged') : r.perStrict.toFixed(2), Number.isNaN(r.seconds) ? '-' : Math.round(r.seconds), r.turns, Object.entries(r.causes).map(([k, n]) => `${k}×${n}`).join(' ') || '-'].join(' | ');
  const all = rs.reduce((t, r) => ({ runs: t.runs + r.runs, done: t.done + r.done, judged: t.judged + r.judged, strict: t.strict + r.strict, total: t.total + r.total }), { runs: 0, done: 0, judged: 0, strict: 0, total: 0 });
  return [head, ...rs.map(line), `all | ${all.runs} | ${all.done}/${all.runs} | ${all.judged} | ${all.strict}/${all.judged} | | | ${all.total.toFixed(2)} | ${all.strict ? (all.total / all.strict).toFixed(2) : '-'} | | |`].join('\n');
}

export function main(argv: string[], log: (s: string) => void = console.log): number {
  const flag = (k: string): string | undefined => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const cmd = argv[0];
  if (cmd === 'prep') return prep(flag, log);
  if (cmd === 'gate') {
    const next = flag('--next');
    if (!next || !PILOT.some((p) => p.id === next)) { log(`E K002 gate needs --next with one of ${PILOT.map((p) => p.id).join(',')}`); return 2; }
    const g = gate(readLedger(flag('--ledger')), next);
    log(`pilot spent $${g.spent.toFixed(2)} of $${RUN_CAP} for runs ($${JUDGE_RESERVE} kept for judging); ${next} may cost up to $${g.ceiling}: ${g.go ? 'go' : 'STOP'}`);
    return g.go ? 0 : 3;
  }
  if (cmd === 'report') {
    const runs = flag('--runs');
    if (!runs || !existsSync(runs)) { log('E K002 report needs --runs RUNS (the prep --out folder)'); return 2; }
    const summaries = filesUnder(runs).filter((f) => f.endsWith('summary.json')).map((f) => ({ run: relative(runs, dirname(f)), s: JSON.parse(readFileSync(f, 'utf8')) as Run }));
    const of = flag('--outcomes') ?? join(runs, 'outcomes.jsonl');
    const outcomes = existsSync(of) ? readFileSync(of, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Outcome) : [];
    log(rowsText(rows(summaries, outcomes)));
    return 0;
  }
  log('node scripts/c1pilot.ts prep|gate|report (see the top of this file)');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
