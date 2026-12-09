// The bench that judges mission E ("the engine that finds", docs/FIND-2026-12-09.ko.md), built
// before the engine. It measures, with the same rules for the baseline and for `kiln find`:
//   baseline  the games agents wrote by hand on 2026-12-03 (proof/compare/runs-2026-12-03):
//             lines written, turns, output tokens, wall clock, and the pilot judge's rows
//   synth     each sketch in bench/find/cases: its lines, how long `find` takes, whether every
//             check passes, `check` has no error, the witnesses replay to the hashes written
//             in the evidence, and the same sketch and seed give the same bytes twice
//   repair    games with a change that breaks a check (made from the corpus's change requests):
//             how many `find --fix` repairs without touching a check, and how long it takes
//   trials    agents that saw the spec for the first time and wrote a sketch
//             (bench/find/trials.jsonl, written by hand from their transcripts), beside the
//             baseline of the same spec. Not TTVG: no Godot, no independent judge, not the ledger.
//   node scripts/findbench.ts [baseline|synth|repair|trials|all] [--json] [--check] [--case NAME]
// --check exits 1 when a sketch misses a target of the done definition: at most 40 lines,
// synthesis in at most 60 s, every check passing, `check` clean, witnesses replaying, same bytes.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = join(ROOT, 'proof/compare/runs-2026-12-03');
const PILOT = join(ROOT, 'proof/ttvg/pilot');
const CASES = join(ROOT, 'bench/find/cases');
const TRIALS = join(ROOT, 'bench/find/trials.jsonl');
export const TARGET = { lines: 40, seconds: 60, turns: 3 };

/** Lines a person or agent wrote: not blank, not only a comment (`#` in scenes and sketches, `//` in scripts). */
export function written(text: string, comment: '#' | '//'): number {
  return text.split(/\r?\n/).filter((l) => { const t = l.trim(); return t !== '' && !t.startsWith(comment); }).length;
}
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };

export interface BaseRow { run: string; spec: string; lines: number; turns: number; output: number; seconds: number; usd: number; judged: string }
export function baseline(): BaseRow[] {
  const rows: BaseRow[] = [];
  for (const run of readdirSync(RUNS).filter((d) => /^S\d-\d$/.test(d)).sort()) {
    const sum = JSON.parse(readFileSync(join(RUNS, run, 'summary.json'), 'utf8'));
    const game = join(RUNS, run, 'game');
    let lines = 0;
    for (const f of readdirSync(game)) {
      if (f.endsWith('.kiln')) lines += written(readFileSync(join(game, f), 'utf8'), '#');
      else if (/\.[cm]?ts$/.test(f)) lines += written(readFileSync(join(game, f), 'utf8'), '//');
    }
    let judged = '';
    const pj = join(PILOT, `${run}.json`);
    if (existsSync(pj)) {
      const v = Object.values(JSON.parse(readFileSync(pj, 'utf8')).checks as Record<string, { v: string }>);
      judged = `${v.filter((c) => c.v === 'pass').length}/${v.length}`;
    }
    rows.push({ run, spec: sum.spec, lines, turns: sum.turns, output: sum.output, seconds: sum.seconds, usd: sum.usd, judged });
  }
  return rows;
}

export interface SynthRow {
  name: string; lines: number; seconds: number; ok: boolean; checks: string; clean: boolean; replay: boolean; same: boolean;
  evals: number; note: string;
}

/** The engine is loaded only when it is asked for, so the baseline prints before it exists. */
async function engine(): Promise<{ find?: Function; fix?: Function; command?: Function }> {
  const out: { find?: Function; fix?: Function; command?: Function } = {};
  const f = join(ROOT, 'src/find.ts');
  if (existsSync(f)) { const m = await import(pathToFileURL(f).href); out.find = m.find; out.fix = m.fix; }
  out.command = (await import(pathToFileURL(join(ROOT, 'src/commands.ts')).href)).command;
  return out;
}

const writeAll = (dir: string, files: Record<string, string>): void => {
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
};

export async function synth(only?: string): Promise<SynthRow[] | string> {
  const { find, command } = await engine();
  if (!find) return 'find: not built yet (src/find.ts)';
  if (!existsSync(CASES)) return 'no sketches yet (bench/find/cases)';
  const rows: SynthRow[] = [];
  for (const f of readdirSync(CASES).filter((x) => x.endsWith('.sketch')).sort()) {
    const name = basename(f, '.sketch');
    if (only && only !== name) continue;
    const file = join(CASES, f), text = readFileSync(file, 'utf8');
    const t0 = performance.now();
    const r = await find(text, { file });
    const seconds = (performance.now() - t0) / 1000;
    const row: SynthRow = { name, lines: written(text, '#'), seconds, ok: !!r.ok, checks: `${r.rows.filter((x: { ok: boolean }) => x.ok).length}/${r.rows.length}`, clean: false, replay: false, same: false, evals: r.evals ?? 0, note: r.note ?? '' };
    if (r.ok) {
      const dir = mkdtempSync(join(tmpdir(), 'findbench-'));
      try {
        writeAll(dir, r.files);
        const main = Object.keys(r.files).find((p) => p.endsWith('.kiln') && !p.includes('/'))!;
        const chk = await command!('check', { file: join(dir, main) });
        row.clean = chk.code === 0 && !/^[EW] /m.test(chk.text);
        // Every witness is replayed by `test` from the files alone, and must end on the hash the evidence names.
        row.replay = r.rows.length > 0;
        for (const w of r.rows as { name: string; input?: string; tick: number; hash: string }[]) {
          const t = await command!('test', { file: join(dir, main), ...(w.input ? { input: readFileSync(join(dir, w.input), 'utf8'), inputFile: w.input } : {}) });
          const m = /^ok tick=(\d+) hash=(\w+)/m.exec(t.text);
          if (!m || +m[1] !== w.tick || m[2] !== w.hash) { row.replay = false; row.note ||= `witness ${w.name} did not replay: ${t.text.trim().split('\n').at(-1)}`; }
        }
        const again = await find(text, { file });
        row.same = JSON.stringify(again.files) === JSON.stringify(r.files);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
    rows.push(row);
  }
  return rows;
}

export interface RepairRow { name: string; broke: string; fixed: boolean; seconds: number; changes: string; checksKept: boolean }
export async function repair(): Promise<RepairRow[] | string> {
  const { fix } = await engine();
  if (!fix) return 'find --fix: not built yet';
  const cases = join(ROOT, 'bench/find/repair');
  if (!existsSync(cases)) return 'no repair cases yet (bench/find/repair)';
  const rows: RepairRow[] = [];
  for (const f of readdirSync(cases).filter((x) => x.endsWith('.kiln')).sort()) {
    const file = join(cases, f), text = readFileSync(file, 'utf8');
    const meta = existsSync(file.replace(/\.kiln$/, '.json')) ? JSON.parse(readFileSync(file.replace(/\.kiln$/, '.json'), 'utf8')) : {};
    const t0 = performance.now();
    const inputFile = file.replace(/\.kiln$/, '.input'), input = existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : '';
    const r = await fix(text, { file, input, keep: meta.keep ?? [] });
    const seconds = (performance.now() - t0) / 1000;
    const exp = (s: string): string => s.split(/\r?\n/).filter((l) => /^\s*expect\b/.test(l)).join('\n');
    // a fix keeps the checks (the scene's expect lines and the input file's) and the lines the change wrote
    const kept = (meta.keep ?? []).every((n: number) => r.scene.split('\n')[n - 1] === text.split('\n')[n - 1]);
    rows.push({ name: basename(f, '.kiln'), broke: meta.broke ?? '', fixed: !!r.ok, seconds, changes: (r.changes ?? []).join('; ') || r.note, checksKept: !r.ok || (exp(r.scene) === exp(text) && exp(r.input) === exp(input) && kept) });
  }
  return rows;
}

export interface Trial { spec: string; agent: string; turns: number; output: number; seconds: number; lines: number; verified: boolean; date: string; note?: string }
export function trials(): Trial[] {
  if (!existsSync(TRIALS)) return [];
  return readFileSync(TRIALS, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// ---- printing ----
const table = (head: string[], rows: (string | number)[][]): string =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const s1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '-');

async function main(): Promise<void> {
  const args = process.argv.slice(2), what = args.find((a) => !a.startsWith('--')) ?? 'all';
  const json = args.includes('--json'), check = args.includes('--check');
  const only = args.includes('--case') ? args[args.indexOf('--case') + 1] : undefined;
  const out: Record<string, unknown> = {};
  let bad = 0;
  const base = baseline();
  if (what === 'baseline' || what === 'all' || what === 'trials') out.baseline = base;
  if (what === 'synth' || what === 'all') out.synth = await synth(only);
  if (what === 'repair' || what === 'all') out.repair = await repair();
  if (what === 'trials' || what === 'all') out.trials = trials();
  if (json) { console.log(JSON.stringify(out, null, 1)); }
  else {
    if (out.baseline) {
      console.log('## Baseline: games written by hand, 2026-12-03 (claude-sonnet-5-5 medium, Kiln e821abe)\n');
      console.log(table(['run', 'lines', 'turns', 'output tok', 'seconds', 'judge rows'], base.map((r) => [r.run, r.lines, r.turns, r.output, r.seconds, r.judged || '-'])));
      const specs = [...new Set(base.map((r) => r.spec))];
      console.log('\n' + table(['spec', 'median lines', 'median turns', 'median output', 'median seconds'], specs.map((s) => {
        const b = base.filter((r) => r.spec === s);
        return [s, median(b.map((r) => r.lines)), median(b.map((r) => r.turns)), median(b.map((r) => r.output)), median(b.map((r) => r.seconds))];
      })));
    }
    if (out.synth !== undefined) {
      console.log('\n## Synthesis: `kiln find` on bench/find/cases\n');
      if (typeof out.synth === 'string') console.log(out.synth);
      else console.log(table(['sketch', 'lines', 'seconds', 'checks', 'check clean', 'replays', 'same bytes', 'evals', 'note'],
        (out.synth as SynthRow[]).map((r) => [r.name, r.lines, s1(r.seconds), r.checks, r.clean ? 'yes' : 'NO', r.replay ? 'yes' : 'NO', r.same ? 'yes' : 'NO', r.evals, r.note])));
    }
    if (out.repair !== undefined) {
      console.log('\n## Repair: `kiln find --fix` on games a change broke\n');
      if (typeof out.repair === 'string') console.log(out.repair);
      else {
        const rr = out.repair as RepairRow[], ok = rr.filter((r) => r.fixed);
        console.log(table(['game', 'what broke it', 'fixed', 'seconds', 'changes'], rr.map((r) => [r.name, r.broke, r.fixed ? 'yes' : 'no', s1(r.seconds), r.changes])));
        console.log(`\nfixed ${ok.length} of ${rr.length}; median seconds ${s1(median(rr.map((r) => r.seconds)))}; checks untouched in every fix: ${rr.every((r) => r.checksKept) ? 'yes' : 'NO'}`);
      }
    }
    if (out.trials !== undefined) {
      console.log('\n## Trials: an agent that sees the spec for the first time (not TTVG: no Godot, no independent judge, outside the ledger)\n');
      const tr = out.trials as Trial[];
      if (!tr.length) console.log('no trials yet (bench/find/trials.jsonl)');
      else console.log(table(['spec', 'agent', 'turns', 'output tok', 'seconds', 'lines', 'verified', 'baseline median turns / seconds', 'wall-clock factor'], tr.map((t) => {
        const b = base.filter((r) => r.spec === t.spec), bt = median(b.map((r) => r.turns)), bs = median(b.map((r) => r.seconds));
        return [t.spec, t.agent, t.turns, t.output, t.seconds, t.lines, t.verified ? 'yes' : 'no', b.length ? `${bt} / ${bs}` : '-', b.length && t.seconds ? `${s1(bs / t.seconds)}x` : '-'];
      })));
    }
  }
  if (check && Array.isArray(out.synth)) {
    for (const r of out.synth as SynthRow[]) {
      const miss = [r.lines > TARGET.lines && `lines ${r.lines} > ${TARGET.lines}`, r.seconds > TARGET.seconds && `seconds ${s1(r.seconds)} > ${TARGET.seconds}`,
        !r.ok && `checks ${r.checks}`, !r.clean && 'check not clean', !r.replay && 'witness does not replay', !r.same && 'bytes differ between two runs'].filter(Boolean);
      if (miss.length) { bad++; console.error(`MISS ${r.name}: ${miss.join(', ')}`); }
    }
  }
  if (check && typeof out.synth === 'string') { bad++; console.error(`MISS ${out.synth}`); }
  process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
