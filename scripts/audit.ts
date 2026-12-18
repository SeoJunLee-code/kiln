// The efficiency audit: one JSON line per stage of a piece of work, with when it began and ended,
// the tokens it took and what it cost. Cheap on purpose: no model reads anything here, and a line is
// a few hundred bytes. The same line shape holds a stage of a Kiln tick (bench/physbench/stages.ts),
// where tokens and cost are 0 and the times are milliseconds within the tick.
//
//   node scripts/audit.ts begin STAGE [--card ID] [--log FILE]   note where this session stands now
//   node scripts/audit.ts end STAGE [--usd N] [--note TEXT] [--log FILE]
//        writes the line: start, end, minutes, model calls, tokens read (sum of each call's context),
//        tokens written, and usd (money actually spent: 0 on a subscription unless --usd says otherwise)
//   node scripts/audit.ts report [--card ID] [--log FILE]       a table of the lines
//
// The line: { kind: 'work'|'tick', card, stage, start, end, ms, calls, tokensIn, tokensOut, usd, note }.
// Tokens come from this folder's newest Claude Code transcript, as scripts/sessioncost.ts reads it.
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const AUDIT = join(ROOT, 'bench', 'audit.jsonl');

export interface Line {
  kind: 'work' | 'tick'; card: string; stage: string;
  /** ISO time for work; ms from the start of the tick for a tick stage. */
  start: string | number; end: string | number; ms: number;
  calls: number; tokensIn: number; tokensOut: number; usd: number; note?: string;
}

/** Where the session stands: model calls so far, the context each read, summed, and the tokens written. */
export function tally(file?: string): { calls: number; tokensIn: number; tokensOut: number } {
  let f = file;
  if (!f) {
    const dir = join(homedir(), '.claude', 'projects', resolve(process.cwd()).replace(/[/.]/g, '-'));
    if (!existsSync(dir)) return { calls: 0, tokensIn: 0, tokensOut: 0 };
    const files = readdirSync(dir).filter((x) => x.endsWith('.jsonl')).map((x) => join(dir, x));
    files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    f = files[0];
    if (!f) return { calls: 0, tokensIn: 0, tokensOut: 0 };
  }
  const seen = new Set<string>();
  let calls = 0, tokensIn = 0, tokensOut = 0;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let d: any;
    try { d = JSON.parse(line); } catch { continue; }
    const m = d.message;
    if (d.type !== 'assistant' || !m?.usage || seen.has(m.id)) continue;
    seen.add(m.id);
    const u = m.usage;
    calls++;
    tokensIn += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    tokensOut += u.output_tokens ?? 0;
  }
  return { calls, tokensIn, tokensOut };
}

export const readAudit = (file = AUDIT): Line[] => existsSync(file)
  ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line) : [];

export const appendLine = (line: Line, file = AUDIT): void => appendFileSync(file, JSON.stringify(line) + '\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, stage] = process.argv.slice(2);
  const opt = (k: string): string | undefined => { const i = process.argv.indexOf(k); return i < 0 ? undefined : process.argv[i + 1]; };
  const log = opt('--log') ?? AUDIT, open = log + '.open';
  const pending: Record<string, { card: string; start: string; calls: number; tokensIn: number; tokensOut: number }> =
    existsSync(open) ? JSON.parse(readFileSync(open, 'utf8')) : {};
  if (cmd === 'begin' && stage) {
    pending[stage] = { card: opt('--card') ?? 'none', start: new Date().toISOString(), ...tally() };
    writeFileSync(open, JSON.stringify(pending));
    console.log(`begin ${stage}`);
  } else if (cmd === 'end' && stage) {
    const b = pending[stage];
    if (!b) { console.error(`no open stage '${stage}'`); process.exit(1); }
    const now = tally(), end = new Date().toISOString();
    const line: Line = {
      kind: 'work', card: b.card, stage, start: b.start, end, ms: Date.parse(end) - Date.parse(b.start),
      calls: now.calls - b.calls, tokensIn: now.tokensIn - b.tokensIn, tokensOut: now.tokensOut - b.tokensOut,
      usd: +(opt('--usd') ?? 0), ...(opt('--note') ? { note: opt('--note') } : {}),
    };
    appendLine(line, log);
    delete pending[stage];
    writeFileSync(open, JSON.stringify(pending));
    console.log(JSON.stringify(line));
  } else if (cmd === 'report') {
    const card = opt('--card');
    const L = readAudit(log).filter((l) => l.kind === 'work' && (!card || l.card === card));
    console.log('| card | stage | minutes | calls | tokens in | tokens out | usd |');
    console.log('|---|---|---:|---:|---:|---:|---:|');
    for (const l of L) console.log(`| ${l.card} | ${l.stage} | ${(l.ms / 60000).toFixed(1)} | ${l.calls} | ${(l.tokensIn / 1000).toFixed(0)}k | ${(l.tokensOut / 1000).toFixed(1)}k | ${l.usd} |`);
    const sum = (k: 'ms' | 'calls' | 'tokensIn' | 'tokensOut' | 'usd') => L.reduce((s, l) => s + l[k], 0);
    console.log(`| total | | ${(sum('ms') / 60000).toFixed(1)} | ${sum('calls')} | ${(sum('tokensIn') / 1000).toFixed(0)}k | ${(sum('tokensOut') / 1000).toFixed(1)}k | ${sum('usd')} |`);
  } else {
    console.error('usage: node scripts/audit.ts begin|end|report STAGE [--card ID] [--usd N] [--note TEXT] [--log FILE]');
    process.exit(2);
  }
}
