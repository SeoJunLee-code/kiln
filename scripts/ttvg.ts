// Time-to-Verified-Game, protocol v1 (proof/ttvg/PROTOCOL.ko.md), judged as v1.4 by default
// (since 2026-12-21, proof/ttvg/PROTOCOL.ko.md; --protocol v1.3 or v1.2 for the older judges): the
// order of the series, the budget gate, one series run (build -> independent judge -> fix, up to two fixes), where the
// time went, the results table and the sample a person checks.
//
//   node scripts/ttvg.ts plan --seed SEED                 the 18 series in their order (JSON)
//   node scripts/ttvg.ts gate --next USD [--series DIR]   exit 0 when the month's ledger total plus
//        USD stays within $100 and the series total plus USD within $45; exit 1 and say why if not
//   node scripts/ttvg.ts series --spec S1 --engine kiln|godot --rep N --out DIR [--protocol v1.2|v1.3|v1.4] [--dry]
//        [--kiln ENGINE_DIR] [--godot PATH] [--gmr DIR] [--claude PATH] [--build-model ID] [--judge-model ID]
//        The models stay Sonnet 5.5 and Opus 5.5 unless named, so a new series can be read beside the
//        old ones; series.json names both, and the table keeps other models apart. A comparison of
//        engines uses the same two models on both sides.
//        one series. --dry prints the commands and spends nothing. Not dry, it spends money: the
//        gate is checked before every build and every judge, and a refusal stops the series.
//        --build-only [--build-effort low|medium] [--build-usd USD]: the first build alone, no AI judge: then
//        `kiln done` and `kiln test --spec`, one TTVG-BUILD line (docs/EXP-EFFORT-2026-12-22.ko.md)
//   node scripts/ttvg.ts judge --spec S --engine E --game DIR --out DIR --name NAME --cap USD [--protocol P] [--trial] [--dry]
//        one judge of a game that exists, as a series judges it. v1.4: a few large steps and one
//        answer file (proof/ttvg/JUDGE-BATCH.md); v1.3: each answer written as it is decided
//        (proof/ttvg/JUDGE-ANSWERS.md); in both a Kiln judge also has kiln trial (JUDGE-TRIAL.md); under v1.2 --trial adds kiln trial alone (the 2026-12-16 runs).
//        OUT/NAME/run.json: time, cost, calls by kind, the verdict.
//        In both, a judge run without a verdict (cut, refused, limit, error, no json: verdictVoid) is
//        asked once more; void again, there is no verdict: exit 3, no fix round, not in the table's times.
//   node scripts/ttvg.ts time LOG.jsonl...                where each build's time went
//   node scripts/ttvg.ts table DIR                        the results table from DIR/*/series.json
//   node scripts/ttvg.ts facts DIR                        one line per build log under DIR/*/: tokens, dollars,
//        turns, seconds, the starter templates cmd=new made (by the files its reply names) and the ones
//        it was asked for, read from the log alone
//   node scripts/ttvg.ts sample --seed SEED DIR           SAMPLE.md: two series per engine for a person
//
// The judge never gets the build log, done.txt, summary.json or the game's source: it gets the
// spec, the checks and the play box (scripts/ttvg/playbox.ts). The fix round gets only the
// failed checks' numbers, their Do/See text and the judge's one-line reasons.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cacheReport, cost, priceOf, requests } from './agentcost.ts'
import { jsonObjects, logVoid, type Void } from './answers.ts'
import { LEDGER } from './ledger.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SPECS = ['S1', 'S2', 'S4'] as const
export const ENGINES = ['kiln', 'godot'] as const
export const REPS = 3
export const BUILD = { model: 'claude-sonnet-5-5', effort: 'medium', usd: 3, seconds: 2400 }
export const JUDGE = { model: 'claude-opus-5-5', effort: 'medium', usd: 2, seconds: 1200 }
export const FIXES = 2
/** The models of every series before series.json named them (2026-12-09 to 12-21). */
const UNNAMED = { build: 'claude-sonnet-5-5', judge: 'claude-opus-5-5' }
/** The judge's protocols: v1.2 (play box only, one answer at the end), v1.3 (proof/ttvg/PROTOCOL-v1.3.ko.md), and v1.4, the default since 2026-12-21: v1.3 judged in a few large steps (lists of plans, contact sheets, one answer file; proof/ttvg/JUDGE-BATCH.md). */
export const PROTOCOLS = ['v1.2', 'v1.3', 'v1.4'] as const
export const PROTOCOL: typeof PROTOCOLS[number] = 'v1.4'
export const isProtocol = (p: string): boolean => (PROTOCOLS as readonly string[]).includes(p)
// The v1.2 run (2026-12-10) ran with the caps lifted for that experiment only (user).
// The protocol's caps. The owner can raise them for a run without changing the protocol's
// measurement conditions (the per-round caps above stay): TTVG_SERIES_CAP, TTVG_MONTH_CAP in USD.
// 2026-12-09: the owner raised both to 200 for the first v1 run.
const capFromEnv = (name: string, fallback: number): number => {
  const v = Number(process.env[name])
  return Number.isFinite(v) && v > 0 ? v : fallback
}
export const SERIES_CAP = capFromEnv('TTVG_SERIES_CAP', 45), MONTH_CAP = capFromEnv('TTVG_MONTH_CAP', 100)

export interface Series { spec: string, engine: string, rep: number }

/** A small seeded generator (mulberry32) so an order or a sample follows from the seed alone. */
export function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19) }
  let a = h >>> 0
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function shuffle<T>(items: T[], next: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/**
 * The order of the series: pairs of one spec and one repetition in a seeded order, each pair a
 * Kiln series and a Godot series side by side (which goes first is seeded too), so neither
 * engine meets the day's conditions (the provider's load, the clock) all at once.
 */
export function plan(seed: string): Series[] {
  const next = rng(seed)
  const pairs = shuffle(SPECS.flatMap((spec) => Array.from({ length: REPS }, (_, i) => ({ spec, rep: i + 1 }))), next)
  return pairs.flatMap(({ spec, rep }) => (next() < 0.5 ? ENGINES : [...ENGINES].reverse()).map((engine) => ({ spec, engine, rep })))
}

/** Dollars of the ledger in a month (YYYY-MM). */
export function monthSpent(month: string, ledger = LEDGER): number {
  if (!existsSync(ledger)) return 0
  return readFileSync(ledger, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { date: string, usd: number })
    .filter((r) => r.date.startsWith(month)).reduce((s, r) => s + (r.usd || 0), 0)
}

/** Dollars spent by all series under a folder (their series.json). */
export function seriesSpent(dir: string): number {
  return readSeries(dir).reduce((s, x) => s + x.rounds.reduce((t, r) => t + roundUsd(r), 0), 0)
}

/** The files of a starter template (templates/NAME), none when there is no such one. */
const templateFiles = (name: string): string[] => { try { return readdirSync(join(ROOT, 'templates', name)) } catch { return [] } }

/** Each build log in a folder under DIR (build-N.jsonl): its tokens and dollars by agentcost, and the
 * starter templates its cmd=new calls really made, in order ('(bare)': the plain starter scene), beside what they asked for. */
export function buildFacts(dir: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const s of readdirSync(dir).sort()) {
    if (!statSync(join(dir, s)).isDirectory()) continue
    for (const f of readdirSync(join(dir, s)).filter((x) => /^build-\d+\.jsonl$/.test(x)).sort()) {
      const log = readFileSync(join(dir, s, f), 'utf8'), c = cost(log)
      // The kiln tool's commands in the order the builder called them (each tool call once, by its id).
      // A template counts by the files the reply says were made, not by the from= that was asked: until
      // 2026-12-22 the tool dropped from= and made the bare starter scene.
      const news = new Map<string, string>(), cmds: string[] = [], template: string[] = [], asked: string[] = [], ids = new Set<string>()
      type Part = { type?: string, id?: string, name?: string, input?: { cmd?: string, from?: string }, tool_use_id?: string, content?: unknown }
      for (const line of log.split('\n')) {
        if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) continue
        let m: { message?: { content?: Part[] } }
        try { m = JSON.parse(line) } catch { continue }
        if (!Array.isArray(m.message?.content)) continue
        for (const c of m.message.content) {
          if (c.type === 'tool_use' && c.id && !ids.has(c.id) && /kiln/.test(c.name ?? '')) {
            ids.add(c.id); cmds.push(c.input?.cmd ?? '?')
            if (c.input?.cmd === 'new') { news.set(c.id, c.input.from ?? ''); asked.push(c.input.from ?? '(bare)') }
          } else if (c.type === 'tool_result' && c.tool_use_id && news.has(c.tool_use_id)) {
            const made = /ok created [^\n"]*?: ([^\n"\\]*)/.exec(JSON.stringify(c.content))?.[1].split(' '), from = news.get(c.tool_use_id)!
            news.delete(c.tool_use_id)
            if (made) template.push(from && templateFiles(from).length && templateFiles(from).every((f) => made.includes(f)) ? from : '(bare)')
          }
        }
      }
      out.push({ series: s, round: Number(/\d+/.exec(f)![0]), cmds: cmds.join(' '), template, asked, input: c.input, cacheWrite: c.cacheWrite, cacheRead: c.cacheRead, output: c.output, usd: +c.usd.toFixed(4), turns: c.turns, seconds: Math.round(c.seconds) })
    }
  }
  return out
}

export function gate(next: number, month: number, series: number): { ok: boolean, why: string } {
  if (month + next > MONTH_CAP) return { ok: false, why: `month: $${month.toFixed(2)} spent + $${next} next > $${MONTH_CAP}` }
  if (series + next > SERIES_CAP) return { ok: false, why: `series: $${series.toFixed(2)} spent + $${next} next > $${SERIES_CAP}` }
  return { ok: true, why: `month $${month.toFixed(2)} + series $${series.toFixed(2)} + next $${next}: within caps` }
}

// ---------- the spec, the checks, the prompts ----------

/** The text an agent is given (between the spec file's two lines) and the checks table after them. */
export function specParts(file: string): { spec: string, checks: string, count: number } {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const parts = text.split(/^---$/m)
  if (parts.length < 3) throw new Error(`${file}: expected the spec between two --- lines`)
  const checks = parts.slice(2).join('---').trim()
  const count = checks.split('\n').filter((l) => /^\|\s*\d+\s*\|/.test(l)).length
  return { spec: parts[1].trim(), checks, count }
}

export const BUILD_PROMPT: Record<string, string> = {
  kiln: 'Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under "What done means" holds.',
  godot: 'Read SPEC.md and build the game with the Godot engine (version 4.7.2) through the `godot` command and the `godot` tools. Put every file in ./game. Nobody will answer questions; keep going until everything under "What done means" holds.',
}
export const FIX_PROMPT = 'The game in ./game was built from SPEC.md. An independent tester played it and found the checks in JUDGE-FEEDBACK.md not holding. Fix the game so that every check in SPEC.md holds, with the same engine and tools. Nobody will answer questions.'

/** What one round of a series sends: the builder the build or fix prompt, the judge always the judge prompt (`judge`, judgePrompt filled in). Kept apart so one cannot shadow the other (2026-12-17: from #186 the series judge was sent the build prompt). */
export function roundPrompts(engine: string, round: number, judge: string): { build: string, judge: string } {
  return { build: round === 0 ? BUILD_PROMPT[engine] : FIX_PROMPT, judge }
}

/** What the fix round is told: failed and unsure checks, their Do/See text, the judge's reason. Nothing else. */
export function feedback(checks: string, verdict: Verdict): string {
  const rows = new Map<string, string>()
  for (const l of checks.split('\n')) { const m = /^\|\s*(\d+)\s*\|(.*)\|\s*$/.exec(l); if (m) rows.set(m[1], m[2].split('|').map((s) => s.trim()).join(' -> ')) }
  const lines = Object.entries(verdict.checks).filter(([, c]) => c.v !== 'pass').sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([n, c]) => `- Check ${n}: ${rows.get(n) ?? '(not in the table)'}\n  Tester (${c.v}): ${c.why}`)
  return `# What the tester found\n\n${lines.join('\n')}\n`
}

/** What a judge has under a protocol: v1.3 writes answers as it goes, and a Kiln judge has kiln trial; v1.2 the play box alone (trial only when asked, as on 2026-12-16). */
export function judgeKit(protocol: string, engine: string, trial = false): { trial: boolean, answers: boolean, batch: boolean } {
  if (protocol === 'v1.3' || protocol === 'v1.4') return { trial: engine === 'kiln', answers: true, batch: protocol === 'v1.4' }
  return { trial: trial && engine === 'kiln', answers: false, batch: false }
}

const addOn = (file: string): string => readFileSync(join(ROOT, 'proof', 'ttvg', file), 'utf8').split(/^---$/m)[1].trim()

/** JUDGE-PROMPT.md filled in; `trial` (the command) adds JUDGE-TRIAL.md before the spec, `answers` adds JUDGE-ANSWERS.md before "Your answer", or `batch` (v1.4) JUDGE-BATCH.md in its place. */
export function judgePrompt(specFile: string, playbox: string, work: string, kit: { trial?: string, answers?: boolean, batch?: boolean } = {}): string {
  let tpl = readFileSync(join(ROOT, 'proof', 'ttvg', 'JUDGE-PROMPT.md'), 'utf8').split(/^---$/m)[1].trim()
  if (kit.trial) tpl = tpl.replace('## The spec the game was built from', () => `${addOn('JUDGE-TRIAL.md').replaceAll('{TRIAL}', kit.trial!)}\n\n## The spec the game was built from`)
  const trialNotes = kit.trial ? ` It runs without the clock, so use it for the whole list; the play box (\`${playbox}\`) takes the same list but plays in real time, so keep it for a check that needs that. Everything a play printed is also in DIR/N/lines.txt: read that file instead of playing the same plans again. A \`seek\` that said NOT SEEN says the same again for the same plan, and one that stopped early says why: change it or go on without it.` : ''
  if (kit.batch) tpl = tpl.replace('## Your answer', () => `${addOn('JUDGE-BATCH.md').replaceAll('{PLAY}', kit.trial ?? playbox).replaceAll('{TRIAL_NOTES}', trialNotes)}\n\n## Your answer`)
  else if (kit.answers) tpl = tpl.replace('## Your answer', () => `${addOn('JUDGE-ANSWERS.md')}\n\n## Your answer`)
  const { spec, checks } = specParts(specFile)
  return tpl.replace('{SPEC}', () => spec).replace('{CHECKS}', () => checks).replaceAll('{PLAYBOX}', () => playbox).replaceAll('{WORK}', () => work)
}

export interface Check { v: 'pass' | 'fail' | 'unsure', why: string }
/** The checks whose answer came from the judge's answer files, not its final JSON (v1.3: the run stopped first, or the JSON left them out). */
export interface Verdict {
  checks: Record<string, Check>, plays?: number, fromFiles?: string[]
  /** Checks answered nowhere: `unsure` above, but nobody said so. `noReply`: the judge's reply had no answer JSON. */
  unanswered?: string[], noReply?: boolean
}

const isCheck = (c: { v?: unknown } | undefined): c is Check => !!c && ['pass', 'fail', 'unsure'].includes(String(c.v))

/** The answers a judge wrote as it went: DIR/N.json is {"v", "why"} for check N (v1.3), DIR/all.json is {"N": {"v", "why"}, ...} (v1.4); a check in both takes N.json. Unreadable files are left out. */
export function readAnswers(dir: string): Record<string, Check> {
  const out: Record<string, Check> = {}
  if (!existsSync(dir)) return out
  try {
    const all = JSON.parse(readFileSync(join(dir, 'all.json'), 'utf8')) as Record<string, { v?: unknown, why?: unknown }>
    for (const [n, c] of Object.entries(all)) if (/^\d+$/.test(n) && isCheck(c)) out[String(Number(n))] = { v: c.v, why: String(c.why ?? '') }
  } catch { /* none, or half written */ }
  for (const f of readdirSync(dir)) {
    const m = /^(\d+)\.json$/.exec(f)
    if (!m) continue
    try { const c = JSON.parse(readFileSync(join(dir, f), 'utf8')); if (isCheck(c)) out[String(Number(m[1]))] = { v: c.v, why: String(c.why ?? '') } } catch { /* half written */ }
  }
  return out
}

/** The last JSON object in a reply that answers a check under "checks", however it is laid out; a check it lacks comes from `answers` (the files), else it is `unsure` and `unanswered`. */
export function parseVerdict(reply: string, count: number, answers: Record<string, Check> = {}): Verdict {
  let found: { checks: Record<string, { v?: unknown, why?: unknown }>, plays?: number } | undefined
  for (const o of jsonObjects(reply)) if (o.checks && typeof o.checks === 'object' && Object.values(o.checks).some(isCheck)) found = o as typeof found
  const checks: Record<string, Check> = {}, fromFiles: string[] = [], unanswered: string[] = []
  for (let n = 1; n <= count; n++) {
    const c = found?.checks[String(n)], a = answers[String(n)]
    if (isCheck(c)) checks[String(n)] = { v: c.v, why: String(c.why ?? '') }
    else if (a) { checks[String(n)] = a; fromFiles.push(String(n)) }
    else { checks[String(n)] = { v: 'unsure', why: 'no answer for this check' }; unanswered.push(String(n)) }
  }
  return { checks, plays: found?.plays, ...(fromFiles.length ? { fromFiles } : {}), ...(unanswered.length ? { unanswered } : {}), ...(found ? {} : { noReply: true }) }
}

/**
 * Why a judge's run is no verdict, or undefined when it is one. `end` is how the run ended (logVoid).
 * Every check answered, in the reply or the files: a verdict, however it ended. No check answered:
 * void. Some answered: a verdict when the judge reached its own cap (v1.3: what it had decided by
 * then stands) or ended with its answer JSON and left some out; void when the provider or the call
 * stopped it, or it ended without that JSON.
 */
export function verdictVoid(v: Verdict, end: Void | undefined): Void | undefined {
  const open = v.unanswered?.length ?? 0
  if (open === 0) return undefined
  if (open === Object.keys(v.checks).length) return end ?? 'no json'
  return end === 'cut' ? undefined : end ?? (v.noReply ? 'no json' : undefined)
}

// ---------- the commands ----------

const q = (s: string): string => /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`

export interface Setup { mcp: object, tools: string, allowed: string }

/** The setups of the comparison (proof/compare/README.md), for Linux: Bash in place of PowerShell. */
export function setup(engine: string, o: { kiln: string, godot: string, gmr: string }): Setup {
  if (engine === 'kiln') return { mcp: { mcpServers: { kiln: { command: process.execPath, args: [join(o.kiln, 'src', 'cli.ts'), 'mcp'] } } }, tools: 'Read,Write,Edit,Glob', allowed: 'mcp__kiln__kiln' }
  const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash'
  return {
    mcp: { mcpServers: { godot: { command: process.execPath, args: [join(o.gmr, 'node_modules', 'godot-mcp-runtime', 'dist', 'index.js')], env: { GODOT_PATH: o.godot, GODOT_MCP_DISABLE_ELICITATION: 'true' } } } },
    tools: `Read,Write,Edit,Glob,${shell}`, allowed: `${shell}(godot:*),mcp__godot`,
  }
}

/** Flags of the comparison runs. --include-partial-messages (v1.3) puts each response's final usage in the log, so a run cut at its cap can still be priced (runPrice); the log keeps only those lines of the stream (keptLine). */
export function claudeArgs(prompt: string, model: string, effort: string, mcpFile: string, tools: string, allowed: string, usd: number): string[] {
  return ['-p', prompt, '--model', model, '--effort', effort, '--setting-sources', '', '--strict-mcp-config', '--mcp-config', mcpFile,
    '--tools', tools, '--allowedTools', allowed, '--permission-mode', 'acceptEdits', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--max-budget-usd', String(usd)]
}

/** `cut`: the run was stopped at its time cap. `priced`: where `usd` came from, the log's result line or (cut off, no such line) its per-request usage at list price. */
export interface Ran { seconds: number, usd: number, log: string, reply: string, turns: number, failures: number, modelSeconds: number, toolSeconds: number, secondsBy: Record<string, number>, cut: boolean, priced: 'result' | 'usage' }

/**
 * The price, turns and model time of a run's log. A run stopped at its cap writes no result line,
 * so its price was read as $0 (the 2026-12-16 judges cut at 1,200 s): then the price is the
 * requests' usage at list price (agentcost cacheReport) and the turns are the requests.
 */
export function runPrice(log: string): { usd: number, turns: number, priced: 'result' | 'usage', c: ReturnType<typeof cost> } {
  const c = cost(log)
  if (c.stretches > 0) return { usd: c.usd, turns: c.turns, priced: 'result', c }
  return { usd: Math.round(cacheReport(log, c.model).usd * 1e6) / 1e6, turns: requests(log).length, priced: 'usage', c }
}

/** A log line worth keeping: every line but the stream's partial pieces, of which only message_start (the request's id) and message_delta (its final usage) stay. */
export function keptLine(line: string): boolean {
  if (!line.startsWith('{"type":"stream_event"')) return true
  return /"type":"message_(start|delta)"/.test(line.slice(0, 400))
}

export function runClaude(claude: string, args: string[], cwd: string, log: string, seconds: number, env: NodeJS.ProcessEnv): Promise<Ran> {
  return new Promise((ok) => {
    const start = Date.now()
    const child = spawn(claude, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env })
    const chunks: Buffer[] = []
    child.stdout.on('data', (d: Buffer) => chunks.push(d))
    child.stderr.on('data', (d: Buffer) => chunks.push(d))
    let cut = false
    const timer = setTimeout(() => { cut = true; child.kill('SIGTERM') }, seconds * 1000)
    child.on('close', () => {
      clearTimeout(timer)
      const text = Buffer.concat(chunks).toString('utf8').split('\n').filter(keptLine).join('\n')
      writeFileSync(log, text)
      const { usd, turns, priced, c } = runPrice(text)
      let reply = ''
      for (const l of text.split('\n')) { try { const j = JSON.parse(l); if (j.type === 'result' && typeof j.result === 'string') reply = j.result } catch { /* not JSON */ } }
      ok({ seconds: Math.round((Date.now() - start) / 1000), usd, log, reply, turns, failures: c.failures, modelSeconds: c.modelSeconds, toolSeconds: c.toolSeconds, secondsBy: c.secondsBy, cut, priced })
    })
  })
}

/** A judge run that gave no verdict: kept beside the one asked again. */
export interface VoidRun { void: Void, seconds: number, usd: number, log: string }
export interface Judged { ran: Ran, verdict: Verdict, void?: Void }
export interface Round {
  round: number, build?: Omit<Ran, 'reply' | 'log'> & { log: string }
  /** `void`: this run gave no verdict either, and the series stopped there. `voids`: the void run before it. */
  judge?: { seconds: number, usd: number, log: string, verdict: Verdict, errors: number, void?: Void, voids?: VoidRun[] }
}

/** A round's price: the build, the judge, and the void judge run before it if there was one. */
export const roundUsd = (r: Round): number => (r.build?.usd ?? 0) + (r.judge?.usd ?? 0) + (r.judge?.voids ?? []).reduce((s, v) => s + v.usd, 0)

/**
 * One judging: `attempt` runs the judge, and a run without a verdict is asked once more from
 * nothing (its log and folder kept as LOG-void.jsonl and WORK-void) if `again` allows the money.
 * What comes back void after that is no verdict.
 */
export async function judgeUntilValid(attempt: () => Promise<Judged>, work: string, again: () => { ok: boolean, why: string }): Promise<{ last: Judged, voids: VoidRun[], why: string }> {
  const first = await attempt()
  if (!first.void) return { last: first, voids: [], why: '' }
  const g = again()
  if (!g.ok) return { last: first, voids: [], why: `${first.void}; not asked again: ${g.why}` }
  const log = first.ran.log.replace(/\.jsonl$/, '-void.jsonl')
  renameSync(first.ran.log, log)
  if (existsSync(work)) { rmSync(`${work}-void`, { recursive: true, force: true }); renameSync(work, `${work}-void`) }
  console.log(`judge gave no verdict (${first.void}): asked once more`)
  const last = await attempt()
  return { last, voids: [{ void: first.void, seconds: first.ran.seconds, usd: first.ran.usd, log }], why: last.void ? `${first.void}, then ${last.void}` : '' }
}
export interface SeriesRecord extends Series {
  seed?: string, kiln: string, godot: string, protocol: string, rounds: Round[]
  /** Who built and who judged; a record without them is from before 2026-12-22 (UNNAMED). */
  build?: { model: string, effort: string }, judge?: { model: string, effort: string }
  /** The Claude Code of the series' last run. */
  claudeCode?: string
  interventions: { what: string, why: string }[], passed: boolean, ttvg: number | null
  /** The judge gave no verdict in this round, twice: the series neither passed nor failed. */
  noVerdict?: { round: number, why: string }
}

/** A ledger line for a run. A run cut at its cap says so, and that its price was read from usage. */
export function ledgerEntry(r: { spec: string, setup: string, engine: string, model: string, effort: string, usd: number, turns: number, seconds: number, failures: number, note: string, source?: string, cut?: boolean, priced?: string, void?: Void }, date = new Date().toISOString().slice(0, 10)): string {
  const said = r.void ? `${r.note} (no verdict: ${r.void})` : r.note
  const note = r.cut ? `${said} (stopped at the time cap; price ${r.priced === 'usage' ? 'from per-request usage at list price' : 'from the result line'})` : said
  return JSON.stringify({ date, spec: r.spec, setup: r.setup, engine: r.engine, model: r.model, effort: r.effort, usd: r.usd, turns: r.turns, output: null, seconds: r.seconds, failures: r.failures, done: null, judge: null, source: r.source ?? 'ttvg-v1', note })
}

function ledgerLine(r: Parameters<typeof ledgerEntry>[0]): void {
  appendFileSync(LEDGER, `${ledgerEntry(r)}\n`)
}

/** The Claude Code that made a log, from its first line. */
export const claudeCode = (log: string): string | undefined => /"claude_code_version":"([^"]+)"/.exec(log)?.[1]

/** The judge's folder before a round: play.mjs, trial.mjs for a Kiln judge with trial, and an empty answers/ (no answers left from the round before). */
function judgeFolder(work: string, play: string, trial: string | null): void {
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, 'play.mjs'), play)
  if (trial) writeFileSync(join(work, 'trial.mjs'), trial)
  rmSync(join(work, 'answers'), { recursive: true, force: true })
  mkdirSync(join(work, 'answers'))
}

const wrapScript = (script: string, extra: string): string => `import { spawnSync } from 'node:child_process'\nconst r = spawnSync(process.execPath, [${JSON.stringify(script)}, ${extra}, ...process.argv.slice(2)], { stdio: 'inherit' })\nprocess.exitCode = r.status ?? 2\n`

/** A model without a price would run past every cap unseen (a cut run is priced from the list): say so before it runs. */
const unpriced = (...models: string[]): string | undefined => { const m = models.find((x) => !priceOf(x)); return m === undefined ? undefined : `no price for '${m}' (hint: scripts/agentcost.ts PRICES)` }

async function series(o: Record<string, string>, dry: boolean): Promise<number> {
  const spec = o.spec, engine = o.engine, rep = Number(o.rep), protocol = o.protocol ?? PROTOCOL
  if (!isProtocol(protocol)) { console.log(`unknown protocol '${protocol}': one of ${PROTOCOLS.join(', ')}`); return 2 }
  if (!SPECS.includes(spec as typeof SPECS[number]) || !ENGINES.includes(engine as typeof ENGINES[number]) || !(rep >= 1) || !o.out) {
    console.log('series --spec S1|S2|S4 --engine kiln|godot --rep N --out DIR [--protocol v1.2|v1.3|v1.4] [--build-model ID] [--judge-model ID]'); return 2
  }
  const B = { ...BUILD, model: o['build-model'] ?? BUILD.model, effort: o['build-effort'] ?? BUILD.effort, usd: Number(o['build-usd'] ?? BUILD.usd) }, J = { ...JUDGE, model: o['judge-model'] ?? JUDGE.model }
  const odd = unpriced(B.model, J.model)
  if (odd) { console.log(odd); return 2 }
  if (!(B.usd > 0)) { console.log(`--build-usd takes dollars, not '${o['build-usd']}'`); return 2 }
  const paths = { kiln: resolve(o.kiln ?? ROOT), godot: o.godot ?? process.env.GODOT ?? 'godot', gmr: resolve(o.gmr ?? 'gmr') }
  const claude = o.claude ?? process.env.KILN_CLAUDE ?? 'claude'
  const specFile = join(ROOT, 'proof', 'compare', 'sealed', `${spec}.md`)
  const { spec: specText, checks, count } = specParts(specFile)
  const dir = resolve(o.out, `${spec}-${engine}-${rep}`), run = join(dir, 'run'), work = join(dir, 'judge')
  const s = setup(engine, paths)
  // The judge's commands: `node play.mjs --plan P --out D`, a wrapper that fixes the engine and the game
  // folder, and from v1.3 on for Kiln `node trial.mjs` (kiln trial on the same folder).
  const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash'
  const kit = judgeKit(protocol, engine), judged = join(dir, 'judged-game')
  const wrapper = wrapScript(join(ROOT, 'scripts', 'ttvg', 'playbox.ts'), `'--engine', '${engine}', '--game', ${JSON.stringify(judged)}, ${engine === 'godot' ? `'--godot', ${JSON.stringify(paths.godot)}` : `'--kiln', ${JSON.stringify(paths.kiln)}`}${kit.batch ? ", '--sheets', '1'" : ''}`)
  const trialWrap = kit.trial ? wrapScript(join(paths.kiln, 'src', 'cli.ts'), `'trial', ${JSON.stringify(judged)}`) : null
  const judgeAllowed = `Read,Write,${shell}(node play.mjs:*)${kit.trial ? `,${shell}(node trial.mjs:*)` : ''}`
  const judgeText = judgePrompt(specFile, 'node play.mjs', work, { trial: kit.trial ? 'node trial.mjs' : undefined, answers: kit.answers, batch: kit.batch })
  const judgeMcp = join(dir, 'judge-mcp.json')
  if (dry) {
    console.log(`# ${spec} ${engine} ${rep}: ${count} checks\n# build (round 0), in ${run}: SPEC.md and an empty game/`)
    console.log(`timeout ${B.seconds} ${q(claude)} ${claudeArgs(BUILD_PROMPT[engine], B.model, B.effort, join(dir, 'mcp.json'), s.tools, s.allowed, B.usd).map(q).join(' ')}`)
    console.log(`# mcp.json: ${JSON.stringify(s.mcp)}`)
    if (o['build-only']) { console.log('# no judge and no fix round: the engine\'s own done, and its test against the spec\'s checks'); return 0 }
    console.log(`# judge (protocol ${protocol}${kit.trial ? ', kiln trial' : ''}${kit.answers ? ', answers written as it goes' : ''}), in ${work}: game copied to ${judged} (outside the judge's folder); play.mjs:\n${wrapper.replace(/^/gm, '#   ')}`)
    console.log(`timeout ${J.seconds} ${q(claude)} ${claudeArgs('<JUDGE-PROMPT.md filled in>', J.model, J.effort, judgeMcp, `Read,Write,${shell}`, judgeAllowed, J.usd).map(q).join(' ')}`)
    console.log(`# fix rounds 1..${FIXES}: same folder, JUDGE-FEEDBACK.md added, prompt: ${FIX_PROMPT}`)
    return 0
  }
  mkdirSync(join(run, 'game'), { recursive: true })
  writeFileSync(join(run, 'SPEC.md'), `${specText}\n`)
  writeFileSync(join(dir, 'mcp.json'), JSON.stringify(s.mcp)); writeFileSync(judgeMcp, JSON.stringify({ mcpServers: {} }))
  const rec: SeriesRecord = { spec, engine, rep, seed: o.seed, kiln: o.kilnCommit ?? '', godot: engine === 'godot' ? '4.7.2' : '', protocol, build: { model: B.model, effort: B.effort }, judge: { model: J.model, effort: J.effort }, rounds: [], interventions: [], passed: false, ttvg: null }
  const save = (): void => writeFileSync(join(dir, 'series.json'), `${JSON.stringify(rec, null, 2)}\n`)
  const env = { ...process.env }; delete env.MCP_TOOL_TIMEOUT
  const month = new Date().toISOString().slice(0, 7)
  let total = 0
  for (let round = 0; round <= FIXES; round++) {
    let g = gate(B.usd, monthSpent(month), seriesSpent(resolve(o.out)))
    if (!g.ok) { console.log(`stop before build ${round}: ${g.why}`); save(); return 1 }
    const prompts = roundPrompts(engine, round, judgeText)
    const b = await runClaude(claude, claudeArgs(prompts.build, B.model, B.effort, join(dir, 'mcp.json'), s.tools, s.allowed, B.usd), run, join(dir, `build-${round}.jsonl`), B.seconds, env)
    ledgerLine({ spec, setup: engine, engine: rec.kiln || engine, model: B.model, effort: B.effort, usd: b.usd, turns: b.turns, seconds: b.seconds, failures: b.failures, note: `ttvg ${spec}-${engine}-${rep} build ${round}`, source: `ttvg-${protocol}`, cut: b.cut, priced: b.priced })
    const { reply: _r, ...build } = b
    rec.claudeCode = claudeCode(readFileSync(b.log, 'utf8')) ?? rec.claudeCode
    const r: Round = { round, build }
    rec.rounds.push(r); total += b.seconds; save()
    if (o['build-only']) {
      // Asked by the runner after the model has stopped, so it is not what the model said of its own game. Only the
      // last lines are printed: the rest may quote the spec, and stays in the folder.
      const ask = (name: string, ...a: string[]): { ok: boolean, last: string } => {
        const x = spawnSync(process.execPath, [join(paths.kiln, 'src', 'cli.ts'), ...a], { cwd: run, encoding: 'utf8', timeout: 300_000 })
        writeFileSync(join(dir, `${name}.txt`), `${x.stdout}${x.stderr}`)
        return { ok: x.status === 0, last: (x.stdout ?? '').trim().split('\n').at(-1) ?? '' }
      }
      const done = ask('done', 'done', 'game'), test = ask('test', 'test', 'game', '--spec', specFile)
      console.log(`TTVG-BUILD ${JSON.stringify({ spec, rep, effort: B.effort, usd: b.usd, seconds: b.seconds, modelSeconds: b.modelSeconds, turns: b.turns, failures: b.failures, cut: b.cut, claudeCode: rec.claudeCode, done, test })}`)
      return 0
    }
    g = gate(J.usd, monthSpent(month), seriesSpent(resolve(o.out)))
    if (!g.ok) { console.log(`stop before judge ${round}: ${g.why}`); save(); return 1 }
    cpSync(join(run, 'game'), judged, { recursive: true, force: true })
    let voidUsd = 0
    const { last: { ran: j, verdict, void: none }, voids, why } = await judgeUntilValid(async () => {
      judgeFolder(work, wrapper, trialWrap)
      const j = await runClaude(claude, claudeArgs(prompts.judge, J.model, J.effort, judgeMcp, `Read,Write,${shell}`, judgeAllowed, J.usd), work, join(dir, `judge-${round}.jsonl`), J.seconds, env)
      const verdict = parseVerdict(j.reply, count, kit.answers ? readAnswers(join(work, 'answers')) : {}), none = verdictVoid(verdict, logVoid(readFileSync(j.log, 'utf8'), j.cut))
      ledgerLine({ spec, setup: `judge-${engine}${kit.trial ? '-trial' : ''}`, engine: rec.kiln || engine, model: J.model, effort: J.effort, usd: j.usd, turns: j.turns, seconds: j.seconds, failures: j.failures, note: `ttvg ${spec}-${engine}-${rep} judge ${round}`, source: `ttvg-${protocol}`, cut: j.cut, priced: j.priced, void: none })
      voidUsd = j.usd
      return { ran: j, verdict, void: none }
    }, work, () => gate(J.usd, monthSpent(month), seriesSpent(resolve(o.out)) + voidUsd))
    writeFileSync(join(dir, `verdict-${round}.json`), `${JSON.stringify({ valid: !none, ...(none ? { void: none } : {}), ...verdict }, null, 2)}\n`)
    r.judge = { seconds: j.seconds, usd: j.usd, log: j.log, verdict, errors: 0, ...(none ? { void: none } : {}), ...(voids.length ? { voids } : {}) }
    // The time a void run took stays in the TTVG: it is wall clock between the build and the pass.
    total += j.seconds + voids.reduce((s, v) => s + v.seconds, 0)
    if (none) { rec.noVerdict = { round, why }; save(); console.log(`${spec} ${engine} ${rep}: no verdict in round ${round} (${why}): stopped, neither passed nor failed`); return 3 }
    const passed = Object.values(verdict.checks).every((c) => c.v === 'pass')
    if (passed) { rec.passed = true; rec.ttvg = total; save(); break }
    writeFileSync(join(run, 'JUDGE-FEEDBACK.md'), feedback(checks, verdict)); save()
  }
  console.log(`${spec} ${engine} ${rep}: ${rec.passed ? `passed, TTVG ${rec.ttvg} s` : 'not passed after the last fix'}`)
  return 0
}

/** What a judge's log says it did: calls by kind (play box plays, trial plays, pictures read, files written, other), seconds in each. */
export function judgeCalls(log: string): { calls: Record<string, number>, seconds: Record<string, number>, turns: number, modelSeconds: number } {
  const open = new Map<string, { kind: string, at: number }>(), calls: Record<string, number> = {}, seconds: Record<string, number> = {}
  for (const raw of log.split('\n')) {
    let m: { timestamp?: string, message?: { content?: unknown } }
    try { m = JSON.parse(raw) } catch { continue }
    const at = m.timestamp ? Date.parse(m.timestamp) : NaN
    const blocks = Array.isArray(m.message?.content) ? m.message!.content as { type: string, id?: string, name?: string, input?: Record<string, unknown>, tool_use_id?: string }[] : []
    for (const b of blocks) {
      if (b.type === 'tool_use' && b.id) {
        const cmd = String(b.input?.command ?? ''), file = String(b.input?.file_path ?? '')
        const kind = /trial\.mjs/.test(cmd) ? 'trial' : /play\.mjs/.test(cmd) ? 'playbox' : b.name === 'Read' ? (/\.png$/i.test(file) ? 'read picture' : 'read file') : b.name === 'Write' ? (/[\\/]answers[\\/](\d+|all)\.json$/.test(file) ? 'write answer' : 'write') : b.name === 'Bash' || b.name === 'PowerShell' ? 'shell other' : String(b.name)
        calls[kind] = (calls[kind] ?? 0) + 1
        open.set(b.id, { kind, at })
      } else if (b.type === 'tool_result' && b.tool_use_id && open.has(b.tool_use_id)) {
        const o = open.get(b.tool_use_id)!
        if (at >= o.at) seconds[o.kind] = (seconds[o.kind] ?? 0) + (at - o.at) / 1000
      }
    }
  }
  const c = cost(log)
  for (const k of Object.keys(seconds)) seconds[k] = Math.round(seconds[k])
  return { calls, seconds, turns: c.turns, modelSeconds: Math.round(c.modelSeconds) }
}

/**
 * One judge of a game that already exists (not a series): the same prompt, model, effort, budget
 * and time cap as a series' judge, in OUT/NAME. With --trial (Kiln only) the judge also gets
 * `node trial.mjs` (kiln trial) and the text of proof/ttvg/JUDGE-TRIAL.md. Spends money unless
 * --dry: the judges under OUT together stay within --cap dollars (a measurement's own budget;
 * the month cap is cleared by whoever approved that budget).
 */
async function judgeOnce(o: Record<string, string>, dry: boolean): Promise<number> {
  const spec = o.spec, engine = o.engine, protocol = o.protocol ?? PROTOCOL
  if (!isProtocol(protocol)) { console.log(`unknown protocol '${protocol}': one of ${PROTOCOLS.join(', ')}`); return 2 }
  if (!SPECS.includes(spec as typeof SPECS[number]) || !ENGINES.includes(engine as typeof ENGINES[number]) || !o.game || !o.out || !o.name || (!dry && !(Number(o.cap) > 0)) || (o.trial === '1' && engine !== 'kiln')) {
    console.log('judge --spec S1|S2|S4 --engine kiln|godot --game DIR --out DIR --name NAME --cap USD [--protocol v1.2|v1.3|v1.4] [--trial (kiln, v1.2)] [--model ID] [--effort LEVEL] [--usd PER_JUDGE] [--label GAME (for the ledger, when not the spec)] [--dry]'); return 2
  }
  const kit = judgeKit(protocol, engine, o.trial === '1'), trial = kit.trial
  // --model, --effort, --usd: the judge model A/B (docs/EXP-JUDGEAB-2026-12-21.ko.md); the series keep JUDGE.
  const J = { ...JUDGE, model: o.model ?? JUDGE.model, effort: o.effort ?? JUDGE.effort, usd: o.usd ? Number(o.usd) : JUDGE.usd }
  const odd = unpriced(J.model)
  if (odd) { console.log(odd); return 2 }
  if (!(J.usd > 0)) { console.log('judge --usd must be a positive number of dollars'); return 2 }
  const paths = { kiln: resolve(o.kiln ?? ROOT), godot: o.godot ?? process.env.GODOT ?? 'godot' }
  const claude = o.claude ?? process.env.KILN_CLAUDE ?? 'claude'
  const specFile = join(ROOT, 'proof', 'compare', 'sealed', `${spec}.md`), { count } = specParts(specFile)
  const out = resolve(o.out), dir = join(out, o.name), work = join(dir, 'judge'), game = join(dir, 'judged-game')
  const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash'
  const play = wrapScript(join(ROOT, 'scripts', 'ttvg', 'playbox.ts'), `'--engine', '${engine}', '--game', ${JSON.stringify(game)}, ${engine === 'godot' ? `'--godot', ${JSON.stringify(paths.godot)}` : `'--kiln', ${JSON.stringify(paths.kiln)}`}${kit.batch ? ", '--sheets', '1'" : ''}`)
  const trialWrap = trial ? wrapScript(join(paths.kiln, 'src', 'cli.ts'), `'trial', ${JSON.stringify(game)}`) : null
  const allowed = `Read,Write,${shell}(node play.mjs:*)${trial ? `,${shell}(node trial.mjs:*)` : ''}`
  const prompt = judgePrompt(specFile, 'node play.mjs', work, { trial: trial ? 'node trial.mjs' : undefined, answers: kit.answers, batch: kit.batch })
  const spent = existsSync(out) ? readdirSync(out).reduce((s, d) => { const f = join(out, d, 'run.json'); return s + (existsSync(f) ? runUsd(JSON.parse(readFileSync(f, 'utf8'))) : 0) }, 0) : 0
  if (dry) {
    console.log(`# judge ${spec} ${engine} ${o.name} (protocol ${protocol}${trial ? ', kiln trial' : ''}${kit.answers ? ', answers written as it goes' : ''}): ${count} checks, game ${resolve(o.game)} copied to ${game}; spent under ${out}: $${spent.toFixed(2)}`)
    console.log(`timeout ${J.seconds} ${q(claude)} ${claudeArgs('<prompt below>', J.model, J.effort, join(dir, 'judge-mcp.json'), `Read,Write,${shell}`, allowed, J.usd).map(q).join(' ')}`)
    console.log(prompt)
    return 0
  }
  if (spent + J.usd > Number(o.cap)) { console.log(`stop: $${spent.toFixed(2)} spent under ${out} + $${J.usd} next > cap $${o.cap}`); return 1 }
  if (existsSync(dir)) { console.log(`stop: ${dir} exists`); return 1 }
  cpSync(resolve(o.game), game, { recursive: true })
  writeFileSync(join(dir, 'judge-mcp.json'), JSON.stringify({ mcpServers: {} }))
  writeFileSync(join(dir, 'prompt.md'), prompt)
  const env = { ...process.env }; delete env.MCP_TOOL_TIMEOUT
  let voidUsd = 0
  const { last: { ran: j, verdict, void: none }, voids, why } = await judgeUntilValid(async () => {
    judgeFolder(work, play, trialWrap)
    const j = await runClaude(claude, claudeArgs(prompt, J.model, J.effort, join(dir, 'judge-mcp.json'), `Read,Write,${shell}`, allowed, J.usd), work, join(dir, 'judge.jsonl'), J.seconds, env)
    const verdict = parseVerdict(j.reply, count, kit.answers ? readAnswers(join(work, 'answers')) : {}), none = verdictVoid(verdict, logVoid(readFileSync(j.log, 'utf8'), j.cut))
    ledgerLine({ spec: o.label ?? spec, setup: `judge-${engine}${trial ? '-trial' : ''}`, engine, model: J.model, effort: J.effort, usd: j.usd, turns: j.turns, seconds: j.seconds, failures: j.failures, note: `judge speed ${o.name}`, source: `ttvg-${protocol}`, cut: j.cut, priced: j.priced, void: none })
    voidUsd = j.usd
    return { ran: j, verdict, void: none }
  }, work, () => ({ ok: spent + voidUsd + J.usd <= Number(o.cap), why: `$${(spent + voidUsd).toFixed(2)} spent + $${J.usd} next > cap $${o.cap}` }))
  // `seconds` in run.json is the judge's whole time; the time by kind of call is secondsBy (until 2026-12-22 it was written over `seconds`).
  const { seconds: secondsBy, ...calls } = judgeCalls(readFileSync(j.log, 'utf8'))
  const tally: Record<string, number> = {}
  for (const c of Object.values(verdict.checks)) tally[c.v] = (tally[c.v] ?? 0) + 1
  const rec = { spec, ...(o.label ? { label: o.label } : {}), engine, protocol, model: J.model, effort: J.effort, claudeCode: claudeCode(readFileSync(j.log, 'utf8')), valid: !none, ...(none ? { void: none } : {}), ...(voids.length ? { voids } : {}), trial, game: resolve(o.game), seconds: j.seconds, usd: j.usd, priced: j.priced, cut: j.cut, turns: j.turns, failures: j.failures, secondsBy, ...calls, verdict: tally, fromFiles: verdict.fromFiles?.length ?? 0, plays: verdict.plays }
  writeFileSync(join(dir, 'verdict.json'), `${JSON.stringify({ valid: !none, ...(none ? { void: none } : {}), ...verdict }, null, 2)}\n`)
  writeFileSync(join(dir, 'run.json'), `${JSON.stringify(rec, null, 2)}\n`)
  console.log(JSON.stringify(rec))
  if (none) console.log(`no verdict: ${o.name} (${why})`)
  return none ? 3 : 0
}

/** What a run.json cost: the run that counts and the void one before it. */
export const runUsd = (r: { usd?: number, voids?: { usd: number }[] }): number => (r.usd ?? 0) + (r.voids ?? []).reduce((s, v) => s + v.usd, 0)

// ---------- reading the results ----------

export function readSeries(dir: string): SeriesRecord[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).map((d) => join(dir, d, 'series.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')) as SeriesRecord)
}

/** The median with failures as Infinity (protocol: a censored series is the largest value). */
export function median(values: number[]): number {
  if (values.length === 0) return NaN
  const a = [...values].sort((x, y) => x - y), m = a.length >> 1
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

export interface Cell { spec: string, engine: string, protocol: string, /** builder / judge */ models: string, n: number, passed: number, ttvg: number[], usd: number[], rounds: number[], interventions: number, completeness: number[], playable: number, /** Series the judge gave no verdict on: in no other number of the cell. */ noVerdict: number }

/** The two models of a series, short: sonnet-5-5 / opus-5-5. */
export const modelsOf = (r: SeriesRecord): string => [r.build?.model ?? UNNAMED.build, r.judge?.model ?? UNNAMED.judge].map((m) => m.replace(/^claude-/, '')).join(' / ')

/** What a series is compared under: the judge protocol and the two models. */
const kinds = (xs: { protocol: string, models: string }[]): { protocol: string, models: string }[] =>
  [...new Map(xs.map(({ protocol, models }) => [`${protocol} ${models}`, { protocol, models }])).entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, k]) => k)

/** One cell per spec, engine, judge protocol and pair of models (as the record names them): times and prices judged two ways, or by two models, are never put in one median. */
export function cells(all: SeriesRecord[]): Cell[] {
  const out: Cell[] = []
  for (const { protocol, models } of kinds(all.map((r) => ({ protocol: r.protocol, models: modelsOf(r) })))) for (const spec of SPECS) for (const engine of ENGINES) {
    const every = all.filter((r) => r.protocol === protocol && modelsOf(r) === models && r.spec === spec && r.engine === engine), rs = every.filter((r) => !r.noVerdict)
    if (every.length === 0) continue
    const last = (r: SeriesRecord): Verdict | undefined => [...r.rounds].reverse().find((x) => x.judge)?.judge?.verdict
    out.push({
      spec, engine, protocol, models, n: rs.length, passed: rs.filter((r) => r.passed).length,
      ttvg: rs.map((r) => (r.passed && r.ttvg !== null ? r.ttvg : Infinity)),
      usd: rs.map((r) => r.rounds.reduce((s, x) => s + roundUsd(x), 0)),
      rounds: rs.map((r) => r.rounds.length),
      interventions: rs.reduce((s, r) => s + r.interventions.length, 0),
      completeness: rs.map((r) => { const v = last(r); if (!v) return 0; const c = Object.values(v.checks); return c.filter((x) => x.v === 'pass').length / c.length }),
      playable: rs.filter((r) => { const v = last(r); return v?.checks['1']?.v === 'pass' && v?.checks['2']?.v === 'pass' }).length,
      noVerdict: every.length - rs.length,
    })
  }
  return out
}

const secs = (s: number): string => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '∞')

export interface Ratio { spec: string, protocol: string, models: string, ratio: number | null, low: number | null, high: number | null }

/** Godot median over Kiln median per spec, both judged by the same protocol and made and judged by the same models; "판정 불가" when either is ∞. */
export function ratios(cs: Cell[]): Ratio[] {
  const out: Ratio[] = []
  for (const { protocol, models } of kinds(cs)) for (const spec of SPECS) {
    const of = (engine: string): Cell | undefined => cs.find((c) => c.protocol === protocol && c.models === models && c.spec === spec && c.engine === engine)
    const k = of('kiln'), g = of('godot')
    if (!k || !g || k.n < REPS || g.n < REPS) continue
    const mk = median(k.ttvg), mg = median(g.ttvg)
    const fin = (x: number): number | null => (Number.isFinite(x) && x > 0 ? x : null)
    out.push({ spec, protocol, models, ratio: fin(mg / mk), low: fin(Math.min(...g.ttvg) / Math.max(...k.ttvg)), high: fin(Math.max(...g.ttvg) / Math.min(...k.ttvg)) })
  }
  return out
}

export function tableText(all: SeriesRecord[]): string {
  const cs = cells(all)
  const lines = ['| 명세 | 엔진 | 판정 | 모델 (제작 / 판정) | 시리즈 | 통과 | TTVG 중앙 [최소–최대] | 총비용 중앙 | 라운드 | 사람 개입 | 완성도 중앙 | 플레이 가능 | 판정 없음 |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|']
  for (const c of cs) {
    if (c.n === 0) { lines.push(`| ${c.spec} | ${c.engine} | ${c.protocol} | ${c.models} | 0 | - | - | - | - | - | - | - | ${c.noVerdict} |`); continue }
    lines.push(`| ${c.spec} | ${c.engine} | ${c.protocol} | ${c.models} | ${c.n} | ${c.passed}/${c.n} | ${secs(median(c.ttvg))} [${secs(Math.min(...c.ttvg))}–${secs(Math.max(...c.ttvg))}] | $${median(c.usd).toFixed(2)} | ${c.rounds.join(',')} | ${c.interventions} | ${Math.round(median(c.completeness) * 100)}% | ${c.playable}/${c.n} | ${c.noVerdict} |`)
  }
  const rs = ratios(cs)
  if (rs.length) {
    lines.push('', '| 명세 | 판정 | 모델 (제작 / 판정) | 배수 (Godot 중앙 ÷ Kiln 중앙) | 범위 |', '|---|---|---|---|---|')
    for (const r of rs) lines.push(`| ${r.spec} | ${r.protocol} | ${r.models} | ${r.ratio === null ? '판정 불가' : `${r.ratio.toFixed(2)}×`} | ${r.low === null || r.high === null ? '-' : `${r.low.toFixed(2)}–${r.high.toFixed(2)}`} |`)
    for (const { protocol, models } of kinds(rs)) {
      const mine = rs.filter((r) => r.protocol === protocol && r.models === models)
      if (mine.every((r) => r.ratio !== null)) lines.push(`| 셋 묶음(기하평균) | ${protocol} | ${models} | ${Math.exp(mine.reduce((s, r) => s + Math.log(r.ratio!), 0) / mine.length).toFixed(2)}× | |`)
    }
  }
  return lines.join('\n')
}

/** Two series per engine, specs not repeated within an engine, from the seed alone. */
export function sample(all: Series[], seed: string, per = 2): Series[] {
  const next = rng(`sample:${seed}`), out: Series[] = []
  for (const engine of ENGINES) {
    const seen = new Set<string>()
    for (const s of shuffle(all.filter((x) => x.engine === engine), next)) {
      if (seen.has(s.spec)) continue
      seen.add(s.spec); out.push(s)
      if (seen.size === per) break
    }
  }
  return out
}

/** Where a build's time went: the model, the engine's tools, the file tools, the rest. */
export function timeOf(log: string): { seconds: number, model: number, engine: number, files: number, other: number, turns: number } {
  const c = cost(log)
  let engine = 0, files = 0, other = 0
  for (const [k, v] of Object.entries(c.secondsBy)) {
    if (/^(mcp__kiln|kiln |mcp__godot|godot|Bash|PowerShell)/.test(k)) engine += v
    else if (/^(Read|Write|Edit|Glob)/.test(k)) files += v
    else other += v
  }
  return { seconds: c.seconds, model: c.modelSeconds, engine, files, other, turns: c.turns }
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv
  const o: Record<string, string> = {}, pos: string[] = []
  let dry = false
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--dry') dry = true
    else if (rest[i] === '--trial') o.trial = '1'
    else if (rest[i] === '--build-only') o['build-only'] = '1'
    else if (rest[i].startsWith('--')) o[rest[i].slice(2)] = rest[++i]
    else pos.push(rest[i])
  }
  if (cmd === 'plan' && o.seed) { console.log(JSON.stringify(plan(o.seed), null, 1)); return 0 }
  if (cmd === 'gate' && o.next) {
    const g = gate(Number(o.next), monthSpent(new Date().toISOString().slice(0, 7)), o.series ? seriesSpent(o.series) : 0)
    console.log(g.why); return g.ok ? 0 : 1
  }
  if (cmd === 'series') return series(o, dry)
  if (cmd === 'judge') return judgeOnce(o, dry)
  if (cmd === 'time' && pos.length) {
    console.log('| log | time | model | engine tools | file tools | other | turns |\n|---|---|---|---|---|---|---|')
    for (const f of pos) { const t = timeOf(readFileSync(f, 'utf8')); console.log(`| ${f.split('/').slice(-1)[0]} | ${secs(t.seconds)} | ${secs(t.model)} (${Math.round(100 * t.model / Math.max(1, t.seconds))}%) | ${secs(t.engine)} | ${secs(t.files)} | ${secs(t.other)} | ${t.turns} |`) }
    return 0
  }
  if (cmd === 'table' && pos[0]) { console.log(tableText(readSeries(pos[0]))); return 0 }
  if (cmd === 'facts' && pos[0]) { for (const f of buildFacts(pos[0])) console.log(`TTVG-FACT ${JSON.stringify(f)}`); return 0 }
  if (cmd === 'sample' && o.seed && pos[0]) {
    const picked = sample(readSeries(pos[0]), o.seed)
    const text = `# 사용자 표본 검수 (TTVG v1, 씨앗 ${o.seed})\n\n판정 결과를 보기 전에 씨앗으로 고른 목록이다. 게임마다 명세의 검사를 직접 해 보고, 검사마다 AI 판정(\`verdict-N.json\`의 마지막 것)과 같은지 적는다.\n\n${picked.map((s) => `- ${s.spec}-${s.engine}-${s.rep}`).join('\n')}\n`
    writeFileSync(join(pos[0], 'SAMPLE.md'), text); console.log(text); return 0
  }
  console.log('node scripts/ttvg.ts plan --seed S | gate --next USD [--series DIR] | series --spec S --engine E --rep N --out DIR [--dry] | judge --spec S --engine E --game DIR --out DIR --name NAME --cap USD [--protocol P] [--trial] [--dry] | time LOG... | table DIR | facts DIR | sample --seed S DIR')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
