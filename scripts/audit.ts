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
//   node scripts/audit.ts report --cards [--week YYYY-MM-DD]    closed hub and worker cards of a week
//        (default this week, from its UTC Monday) by kind, then by model and kind: sums, medians, share
//        A card line is written by `node scripts/hub.ts done TITLE --usage FILE|JSON` (see there).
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
  kind: 'work' | 'tick' | 'card'; card: string; stage: string;
  /** ISO time for work; ms from the start of the tick for a tick stage. */
  start: string | number; end: string | number; ms: number;
  calls: number; tokensIn: number; tokensOut: number; usd: number; note?: string;
  // kind 'card' only: one hub or worker card as it closed (scripts/hub.ts done --usage).
  /** The card's kind of work in .claude/hub/workers.json: core, verify, feature, research, mechanical, hub. */
  cardKind?: string; session?: string; model?: string; effort?: string;
  /** 'kind': get_session gave no effort, so `effort` is the one the card's kind runs at, not a recorded one. */
  effortFrom?: 'kind';
  input?: number; cacheRead?: number; cacheWrite?: number;
  /** get_session's usage.cost_usd: the tokens at API list price. Not money spent (usd is). */
  listUsd?: number;
  /** get_session's rate_limit_info when the card closed (the hub's own, for a worker card). */
  limit?: { type?: string; status?: string; resetsAt?: number; overage?: boolean };
  /** Weekly limit used, in percent, as the owner's usage page showed it when the card closed (--week). */
  weekPct?: number;
}

/** The JSON object in a get_session result, given as the text itself or a file holding it. Any wrapper around the object is dropped. */
export function sessionOf(text: string): any {
  const t = existsSync(text) ? readFileSync(text, 'utf8') : text;
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON object in --usage');
  const d = JSON.parse(t.slice(a, b + 1));
  return d.ccr ?? d;
}

/**
 * One audit line for a card that closes now. `session` is a get_session result (its `usage`, from
 * external_metadata or at the top) or a bare usage object; without usage, `self` takes the tokens from
 * this folder's transcript (the hub closing its own card, whose get_session has no usage yet).
 */
export function cardLine(title: string, cardKind: string, session: any, o: { now?: string; week?: number; self?: { calls: number; tokensIn: number; tokensOut: number; model?: string } } = {}): Line {
  const meta = session?.external_metadata ?? {};
  const u = meta.usage ?? session?.usage ?? (session && 'cache_read_tokens' in session ? session : undefined);
  if (!u && !o.self) throw new Error('no usage in the get_session result: pass a worker\'s get_session, or --self for this session');
  const end = o.now ?? session?.updated_at ?? new Date().toISOString();
  const start = session?.created_at ?? end;
  const rl = meta.rate_limit_info;
  const line: Line = {
    kind: 'card', card: title, stage: 'card', cardKind, start, end, ms: Math.max(0, Date.parse(end) - Date.parse(start)),
    calls: o.self?.calls ?? 0,
    tokensIn: u ? (u.input_tokens ?? 0) + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0) : o.self!.tokensIn,
    tokensOut: u ? u.output_tokens ?? 0 : o.self!.tokensOut,
    usd: 0,
  };
  if (session?.id) line.session = session.id;
  const model = meta.last_served_model ?? session?.session_context?.model ?? (u ? undefined : o.self?.model);
  if (model) line.model = model;
  if (session?.session_context?.effort_level) line.effort = session.session_context.effort_level;
  if (u) Object.assign(line, { input: u.input_tokens ?? 0, cacheRead: u.cache_read_tokens ?? 0, cacheWrite: u.cache_write_tokens ?? 0 });
  if (u?.cost_usd != null) line.listUsd = +Number(u.cost_usd).toFixed(4);
  if (rl) line.limit = { type: rl.rateLimitType, status: rl.status, resetsAt: rl.resetsAt, overage: rl.isUsingOverage };
  if (o.week != null && Number.isFinite(o.week)) line.weekPct = o.week;
  if (!u) line.note = 'tokens from this session\'s transcript (get_session had no usage)';
  return line;
}

/** Monday 00:00 UTC of the week holding `t`: the week a card counts in. */
export const weekOf = (t: string | number): string => {
  const d = new Date(t); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The cards of a week by kind: count, sum and median of minutes, tokens read, tokens written and
 * list-price dollars, and each kind's share of the week's list-price total. If a line of the week
 * carries --week, the last one is printed under the table, and the shares are that percent split
 * by list price (a split, not a measurement per card).
 */
export function cardsReport(lines: Line[], week: string): string {
  const L = lines.filter((l) => l.kind === 'card' && weekOf(String(l.end)) === week);
  const total = L.reduce((s, l) => s + (l.listUsd ?? 0), 0);
  const withWeek = L.filter((l) => l.weekPct != null).sort((a, b) => String(a.end).localeCompare(String(b.end))).at(-1);
  const k = (n: number) => `${(n / 1e6).toFixed(2)}M`;
  const out = [`cards closed in the week of ${week} (UTC Monday): ${L.length}`];
  const table = (head: string, key: (l: Line) => string): void => {
    const keys = [...new Set(L.map(key))].sort();
    out.push('', `| ${head} | cards | minutes sum / median | tokens in sum / median | tokens out sum / median | list $ sum / median | share of the week's list $${withWeek ? ` | of the weekly limit (split)` : ''} |`,
      `|---|---:|---:|---:|---:|---:|---:|${withWeek ? '---:|' : ''}`);
    for (const name of [...keys, ...(keys.length > 1 ? ['all'] : [])]) {
      const G = name === 'all' ? L : L.filter((l) => key(l) === name);
      const col = (f: (l: Line) => number) => G.map(f);
      const sm = (xs: number[], fmt: (n: number) => string) => `${fmt(xs.reduce((a, b) => a + b, 0))} / ${fmt(median(xs))}`;
      const usd = col((l) => l.listUsd ?? 0), share = total ? usd.reduce((a, b) => a + b, 0) / total : 0;
      out.push(`| ${name} | ${G.length} | ${sm(col((l) => l.ms / 60000), (n) => n.toFixed(0))} | ${sm(col((l) => l.tokensIn), k)} | ${sm(col((l) => l.tokensOut), (n) => `${(n / 1000).toFixed(0)}k`)} | ${sm(usd, (n) => n.toFixed(2))} | ${(share * 100).toFixed(0)}%${withWeek ? ` | ${(share * withWeek.weekPct!).toFixed(1)}% |` : ' |'}`);
    }
  };
  table('kind', (l) => l.cardKind ?? '?');
  // Two models' cards in one median say nothing about either: the same cards again, by model and kind.
  table('model, kind', (l) => `${l.model ?? 'not recorded'}, ${l.cardKind ?? '?'}`);
  if (withWeek) out.push('', `weekly limit used: ${withWeek.weekPct}% when "${withWeek.card}" closed (${withWeek.end}); the last column splits it by list $, and covers only what these cards used`);
  const noUsd = L.filter((l) => l.listUsd == null).length;
  if (noUsd) out.push('', `${noUsd} card(s) without list $ (tokens from a transcript): counted as $0 in the shares`);
  const noModel = L.filter((l) => !l.model).length, noEffort = L.filter((l) => !l.effort).length, filled = L.filter((l) => l.effortFrom === 'kind').length;
  if (noModel || noEffort || filled) out.push('', `${noModel} card(s) without a model, ${noEffort} without an effort, ${filled} with the effort filled from the kind`);
  return out.join('\n');
}

/** Where the session stands: model calls so far, the context each read, summed, the tokens written, and the model of the last call. */
export function tally(file?: string): { calls: number; tokensIn: number; tokensOut: number; model?: string } {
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
  let calls = 0, tokensIn = 0, tokensOut = 0, model: string | undefined;
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let d: any;
    try { d = JSON.parse(line); } catch { continue; }
    const m = d.message;
    if (d.type !== 'assistant' || !m?.usage || seen.has(m.id)) continue;
    seen.add(m.id);
    const u = m.usage;
    calls++;
    if (m.model && m.model !== '<synthetic>') model = m.model;
    tokensIn += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    tokensOut += u.output_tokens ?? 0;
  }
  return { calls, tokensIn, tokensOut, ...(model ? { model } : {}) };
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
  } else if (cmd === 'report' && process.argv.includes('--cards')) {
    console.log(cardsReport(readAudit(log), opt('--week') ?? weekOf(Date.now())));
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
