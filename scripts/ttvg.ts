// Time-to-Verified-Game, protocol v1 (proof/ttvg/PROTOCOL.ko.md): the order of the series, the
// budget gate, one series run (build -> independent judge -> fix, up to two fixes), where the
// time went, the results table and the sample a person checks.
//
//   node scripts/ttvg.ts plan --seed SEED                 the 18 series in their order (JSON)
//   node scripts/ttvg.ts gate --next USD [--series DIR]   exit 0 when the month's ledger total plus
//        USD stays within $100 and the series total plus USD within $45; exit 1 and say why if not
//   node scripts/ttvg.ts series --spec S1 --engine kiln|godot --rep N --out DIR [--dry]
//        [--kiln ENGINE_DIR] [--godot PATH] [--gmr DIR] [--claude PATH]
//        one series. --dry prints the commands and spends nothing. Not dry, it spends money: the
//        gate is checked before every build and every judge, and a refusal stops the series.
//   node scripts/ttvg.ts judge --spec S --engine E --game DIR --out DIR --name NAME --cap USD [--trial] [--dry]
//        one judge of a game that exists, as a series judges it; --trial (Kiln) adds kiln trial
//        (proof/ttvg/JUDGE-TRIAL.md). OUT/NAME/run.json: time, cost, calls by kind, the verdict
//   node scripts/ttvg.ts time LOG.jsonl...                where each build's time went
//   node scripts/ttvg.ts table DIR                        the results table from DIR/*/series.json
//   node scripts/ttvg.ts sample --seed SEED DIR           SAMPLE.md: two series per engine for a person
//
// The judge never gets the build log, done.txt, summary.json or the game's source: it gets the
// spec, the checks and the play box (scripts/ttvg/playbox.ts). The fix round gets only the
// failed checks' numbers, their Do/See text and the judge's one-line reasons.
import { spawn } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cost } from './agentcost.ts'
import { LEDGER } from './ledger.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const SPECS = ['S1', 'S2', 'S4'] as const
export const ENGINES = ['kiln', 'godot'] as const
export const REPS = 3
export const BUILD = { model: 'claude-sonnet-5-5', effort: 'medium', usd: 3, seconds: 2400 }
export const JUDGE = { model: 'claude-opus-5-5', effort: 'medium', usd: 2, seconds: 1200 }
export const FIXES = 2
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
  return readSeries(dir).reduce((s, x) => s + x.rounds.reduce((t, r) => t + (r.build?.usd ?? 0) + (r.judge?.usd ?? 0), 0), 0)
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

/** What the fix round is told: failed and unsure checks, their Do/See text, the judge's reason. Nothing else. */
export function feedback(checks: string, verdict: Verdict): string {
  const rows = new Map<string, string>()
  for (const l of checks.split('\n')) { const m = /^\|\s*(\d+)\s*\|(.*)\|\s*$/.exec(l); if (m) rows.set(m[1], m[2].split('|').map((s) => s.trim()).join(' -> ')) }
  const lines = Object.entries(verdict.checks).filter(([, c]) => c.v !== 'pass').sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([n, c]) => `- Check ${n}: ${rows.get(n) ?? '(not in the table)'}\n  Tester (${c.v}): ${c.why}`)
  return `# What the tester found\n\n${lines.join('\n')}\n`
}

export function judgePrompt(specFile: string, playbox: string, work: string): string {
  const tpl = readFileSync(join(ROOT, 'proof', 'ttvg', 'JUDGE-PROMPT.md'), 'utf8').split(/^---$/m)[1].trim()
  const { spec, checks } = specParts(specFile)
  return tpl.replace('{SPEC}', spec).replace('{CHECKS}', checks).replaceAll('{PLAYBOX}', playbox).replaceAll('{WORK}', work)
}

export interface Check { v: 'pass' | 'fail' | 'unsure', why: string }
export interface Verdict { checks: Record<string, Check>, plays?: number }

/** The last JSON object with "checks" in a reply. Missing checks are `unsure`. */
export function parseVerdict(reply: string, count: number): Verdict {
  let found: Verdict | undefined
  for (let i = reply.lastIndexOf('{"checks"'); i >= 0; i = reply.lastIndexOf('{"checks"', i - 1)) {
    for (let end = reply.length; end > i; end = reply.lastIndexOf('}', end - 1)) {
      try { found = JSON.parse(reply.slice(i, end + 1)); break } catch { /* shorter */ }
      if (end <= i) break
    }
    if (found) break
    if (i === 0) break
  }
  const checks: Record<string, Check> = {}
  for (let n = 1; n <= count; n++) {
    const c = found?.checks?.[String(n)]
    checks[String(n)] = c && ['pass', 'fail', 'unsure'].includes(c.v) ? { v: c.v, why: String(c.why ?? '') } : { v: 'unsure', why: 'no answer for this check' }
  }
  return { checks, plays: found?.plays }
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

export function claudeArgs(prompt: string, model: string, effort: string, mcpFile: string, tools: string, allowed: string, usd: number): string[] {
  return ['-p', prompt, '--model', model, '--effort', effort, '--setting-sources', '', '--strict-mcp-config', '--mcp-config', mcpFile,
    '--tools', tools, '--allowedTools', allowed, '--permission-mode', 'acceptEdits', '--disable-slash-commands', '--no-session-persistence',
    '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(usd)]
}

interface Ran { seconds: number, usd: number, log: string, reply: string, turns: number, failures: number, modelSeconds: number, toolSeconds: number, secondsBy: Record<string, number> }

function runClaude(claude: string, args: string[], cwd: string, log: string, seconds: number, env: NodeJS.ProcessEnv): Promise<Ran> {
  return new Promise((ok) => {
    const start = Date.now()
    const child = spawn(claude, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], env })
    const chunks: Buffer[] = []
    child.stdout.on('data', (d: Buffer) => chunks.push(d))
    child.stderr.on('data', (d: Buffer) => chunks.push(d))
    const timer = setTimeout(() => child.kill('SIGTERM'), seconds * 1000)
    child.on('close', () => {
      clearTimeout(timer)
      const text = Buffer.concat(chunks).toString('utf8')
      writeFileSync(log, text)
      const c = cost(text)
      let reply = ''
      for (const l of text.split('\n')) { try { const j = JSON.parse(l); if (j.type === 'result' && typeof j.result === 'string') reply = j.result } catch { /* not JSON */ } }
      ok({ seconds: Math.round((Date.now() - start) / 1000), usd: c.usd, log, reply, turns: c.turns, failures: c.failures, modelSeconds: c.modelSeconds, toolSeconds: c.toolSeconds, secondsBy: c.secondsBy })
    })
  })
}

export interface Round { round: number, build?: Omit<Ran, 'reply' | 'log'> & { log: string }, judge?: { seconds: number, usd: number, log: string, verdict: Verdict, errors: number } }
export interface SeriesRecord extends Series {
  seed?: string, kiln: string, godot: string, protocol: 'v1', rounds: Round[]
  interventions: { what: string, why: string }[], passed: boolean, ttvg: number | null
}

function ledgerLine(r: { spec: string, setup: string, engine: string, model: string, effort: string, usd: number, turns: number, seconds: number, failures: number, note: string }): void {
  appendFileSync(LEDGER, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), spec: r.spec, setup: r.setup, engine: r.engine, model: r.model, effort: r.effort, usd: r.usd, turns: r.turns, output: null, seconds: r.seconds, failures: r.failures, done: null, judge: null, source: 'ttvg-v1', note: r.note })}\n`)
}

async function series(o: Record<string, string>, dry: boolean): Promise<number> {
  const spec = o.spec, engine = o.engine, rep = Number(o.rep)
  if (!SPECS.includes(spec as typeof SPECS[number]) || !ENGINES.includes(engine as typeof ENGINES[number]) || !(rep >= 1) || !o.out) {
    console.log('series --spec S1|S2|S4 --engine kiln|godot --rep N --out DIR'); return 2
  }
  const paths = { kiln: resolve(o.kiln ?? ROOT), godot: o.godot ?? process.env.GODOT ?? 'godot', gmr: resolve(o.gmr ?? 'gmr') }
  const claude = o.claude ?? process.env.KILN_CLAUDE ?? 'claude'
  const specFile = join(ROOT, 'proof', 'compare', 'sealed', `${spec}.md`)
  const { spec: specText, checks, count } = specParts(specFile)
  const dir = resolve(o.out, `${spec}-${engine}-${rep}`), run = join(dir, 'run'), work = join(dir, 'judge')
  const s = setup(engine, paths)
  // The judge's one command: `node play.mjs --plan P --out D`, a wrapper that fixes the engine and the game folder.
  const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash'
  const playbox = 'node play.mjs', judgeAllowed = `Read,Write,${shell}(node play.mjs:*)`
  const wrapper = `import { spawnSync } from 'node:child_process'\nconst r = spawnSync(process.execPath, [${JSON.stringify(join(ROOT, 'scripts', 'ttvg', 'playbox.ts'))}, '--engine', '${engine}', '--game', ${JSON.stringify(join(dir, 'judged-game'))}, ${engine === 'godot' ? `'--godot', ${JSON.stringify(paths.godot)}` : `'--kiln', ${JSON.stringify(paths.kiln)}`}, ...process.argv.slice(2)], { stdio: 'inherit' })\nprocess.exitCode = r.status ?? 2\n`
  const judgeMcp = join(dir, 'judge-mcp.json')
  if (dry) {
    console.log(`# ${spec} ${engine} ${rep}: ${count} checks\n# build (round 0), in ${run}: SPEC.md and an empty game/`)
    console.log(`timeout ${BUILD.seconds} ${q(claude)} ${claudeArgs(BUILD_PROMPT[engine], BUILD.model, BUILD.effort, join(dir, 'mcp.json'), s.tools, s.allowed, BUILD.usd).map(q).join(' ')}`)
    console.log(`# mcp.json: ${JSON.stringify(s.mcp)}`)
    console.log(`# judge, in ${work}: game copied to ${join(dir, 'judged-game')} (outside the judge's folder); play.mjs:\n${wrapper.replace(/^/gm, '#   ')}`)
    console.log(`timeout ${JUDGE.seconds} ${q(claude)} ${claudeArgs('<JUDGE-PROMPT.md filled in>', JUDGE.model, JUDGE.effort, judgeMcp, `Read,Write,${shell}`, judgeAllowed, JUDGE.usd).map(q).join(' ')}`)
    console.log(`# fix rounds 1..${FIXES}: same folder, JUDGE-FEEDBACK.md added, prompt: ${FIX_PROMPT}`)
    return 0
  }
  mkdirSync(join(run, 'game'), { recursive: true }); mkdirSync(work, { recursive: true })
  writeFileSync(join(work, 'play.mjs'), wrapper)
  writeFileSync(join(run, 'SPEC.md'), `${specText}\n`)
  writeFileSync(join(dir, 'mcp.json'), JSON.stringify(s.mcp)); writeFileSync(judgeMcp, JSON.stringify({ mcpServers: {} }))
  const rec: SeriesRecord = { spec, engine, rep, seed: o.seed, kiln: o.kilnCommit ?? '', godot: engine === 'godot' ? '4.7.2' : '', protocol: 'v1', rounds: [], interventions: [], passed: false, ttvg: null }
  const save = (): void => writeFileSync(join(dir, 'series.json'), `${JSON.stringify(rec, null, 2)}\n`)
  const env = { ...process.env }; delete env.MCP_TOOL_TIMEOUT
  const month = new Date().toISOString().slice(0, 7)
  let total = 0
  for (let round = 0; round <= FIXES; round++) {
    let g = gate(BUILD.usd, monthSpent(month), seriesSpent(resolve(o.out)))
    if (!g.ok) { console.log(`stop before build ${round}: ${g.why}`); save(); return 1 }
    const prompt = round === 0 ? BUILD_PROMPT[engine] : FIX_PROMPT
    const b = await runClaude(claude, claudeArgs(prompt, BUILD.model, BUILD.effort, join(dir, 'mcp.json'), s.tools, s.allowed, BUILD.usd), run, join(dir, `build-${round}.jsonl`), BUILD.seconds, env)
    ledgerLine({ spec, setup: engine, engine: rec.kiln || engine, model: BUILD.model, effort: BUILD.effort, usd: b.usd, turns: b.turns, seconds: b.seconds, failures: b.failures, note: `ttvg ${spec}-${engine}-${rep} build ${round}` })
    const { reply: _r, ...build } = b
    const r: Round = { round, build }
    rec.rounds.push(r); total += b.seconds; save()
    g = gate(JUDGE.usd, monthSpent(month), seriesSpent(resolve(o.out)))
    if (!g.ok) { console.log(`stop before judge ${round}: ${g.why}`); save(); return 1 }
    cpSync(join(run, 'game'), join(dir, 'judged-game'), { recursive: true, force: true })
    const j = await runClaude(claude, claudeArgs(judgePrompt(specFile, playbox, work), JUDGE.model, JUDGE.effort, judgeMcp, `Read,Write,${shell}`, judgeAllowed, JUDGE.usd), work, join(dir, `judge-${round}.jsonl`), JUDGE.seconds, env)
    ledgerLine({ spec, setup: `judge-${engine}`, engine: rec.kiln || engine, model: JUDGE.model, effort: JUDGE.effort, usd: j.usd, turns: j.turns, seconds: j.seconds, failures: j.failures, note: `ttvg ${spec}-${engine}-${rep} judge ${round}` })
    const verdict = parseVerdict(j.reply, count)
    writeFileSync(join(dir, `verdict-${round}.json`), `${JSON.stringify(verdict, null, 2)}\n`)
    r.judge = { seconds: j.seconds, usd: j.usd, log: j.log, verdict, errors: 0 }
    total += j.seconds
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
        const kind = /trial\.mjs/.test(cmd) ? 'trial' : /play\.mjs/.test(cmd) ? 'playbox' : b.name === 'Read' ? (/\.png$/i.test(file) ? 'read picture' : 'read file') : b.name === 'Write' ? 'write' : b.name === 'Bash' || b.name === 'PowerShell' ? 'shell other' : String(b.name)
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
  const spec = o.spec, engine = o.engine, trial = o.trial === '1'
  if (!SPECS.includes(spec as typeof SPECS[number]) || !ENGINES.includes(engine as typeof ENGINES[number]) || !o.game || !o.out || !o.name || (!dry && !(Number(o.cap) > 0)) || (trial && engine !== 'kiln')) {
    console.log('judge --spec S1|S2|S4 --engine kiln|godot --game DIR --out DIR --name NAME --cap USD [--trial (kiln)] [--dry]'); return 2
  }
  const paths = { kiln: resolve(o.kiln ?? ROOT), godot: o.godot ?? process.env.GODOT ?? 'godot' }
  const claude = o.claude ?? process.env.KILN_CLAUDE ?? 'claude'
  const specFile = join(ROOT, 'proof', 'compare', 'sealed', `${spec}.md`), { count } = specParts(specFile)
  const out = resolve(o.out), dir = join(out, o.name), work = join(dir, 'judge'), game = join(dir, 'judged-game')
  const shell = process.platform === 'win32' ? 'PowerShell' : 'Bash'
  const wrap = (script: string, extra: string): string => `import { spawnSync } from 'node:child_process'\nconst r = spawnSync(process.execPath, [${JSON.stringify(script)}, ${extra}, ...process.argv.slice(2)], { stdio: 'inherit' })\nprocess.exitCode = r.status ?? 2\n`
  const play = wrap(join(ROOT, 'scripts', 'ttvg', 'playbox.ts'), `'--engine', '${engine}', '--game', ${JSON.stringify(game)}, ${engine === 'godot' ? `'--godot', ${JSON.stringify(paths.godot)}` : `'--kiln', ${JSON.stringify(paths.kiln)}`}`)
  const trialWrap = wrap(join(paths.kiln, 'src', 'cli.ts'), `'trial', ${JSON.stringify(game)}`)
  const allowed = `Read,Write,${shell}(node play.mjs:*)${trial ? `,${shell}(node trial.mjs:*)` : ''}`
  let prompt = judgePrompt(specFile, 'node play.mjs', work)
  if (trial) {
    const add = readFileSync(join(ROOT, 'proof', 'ttvg', 'JUDGE-TRIAL.md'), 'utf8').split(/^---$/m)[1].trim().replaceAll('{TRIAL}', 'node trial.mjs')
    prompt = prompt.replace('## The spec the game was built from', `${add}\n\n## The spec the game was built from`)
  }
  const spent = existsSync(out) ? readdirSync(out).reduce((s, d) => { const f = join(out, d, 'run.json'); return s + (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).usd ?? 0 : 0) }, 0) : 0
  if (dry) {
    console.log(`# judge ${spec} ${engine} ${o.name}${trial ? ' (with kiln trial)' : ''}: ${count} checks, game ${resolve(o.game)} copied to ${game}; spent under ${out}: $${spent.toFixed(2)}`)
    console.log(`timeout ${JUDGE.seconds} ${q(claude)} ${claudeArgs('<prompt below>', JUDGE.model, JUDGE.effort, join(dir, 'judge-mcp.json'), `Read,Write,${shell}`, allowed, JUDGE.usd).map(q).join(' ')}`)
    console.log(prompt)
    return 0
  }
  if (spent + JUDGE.usd > Number(o.cap)) { console.log(`stop: $${spent.toFixed(2)} spent under ${out} + $${JUDGE.usd} next > cap $${o.cap}`); return 1 }
  if (existsSync(dir)) { console.log(`stop: ${dir} exists`); return 1 }
  mkdirSync(work, { recursive: true })
  cpSync(resolve(o.game), game, { recursive: true })
  writeFileSync(join(work, 'play.mjs'), play)
  if (trial) writeFileSync(join(work, 'trial.mjs'), trialWrap)
  writeFileSync(join(dir, 'judge-mcp.json'), JSON.stringify({ mcpServers: {} }))
  writeFileSync(join(dir, 'prompt.md'), prompt)
  const env = { ...process.env }; delete env.MCP_TOOL_TIMEOUT
  const j = await runClaude(claude, claudeArgs(prompt, JUDGE.model, JUDGE.effort, join(dir, 'judge-mcp.json'), `Read,Write,${shell}`, allowed, JUDGE.usd), work, join(dir, 'judge.jsonl'), JUDGE.seconds, env)
  ledgerLine({ spec, setup: `judge-${engine}${trial ? '-trial' : ''}`, engine, model: JUDGE.model, effort: JUDGE.effort, usd: j.usd, turns: j.turns, seconds: j.seconds, failures: j.failures, note: `judge speed ${o.name}` })
  const verdict = parseVerdict(j.reply, count), calls = judgeCalls(readFileSync(j.log, 'utf8'))
  const tally: Record<string, number> = {}
  for (const c of Object.values(verdict.checks)) tally[c.v] = (tally[c.v] ?? 0) + 1
  const rec = { spec, engine, trial, game: resolve(o.game), seconds: j.seconds, usd: j.usd, turns: j.turns, failures: j.failures, ...calls, verdict: tally, plays: verdict.plays }
  writeFileSync(join(dir, 'verdict.json'), `${JSON.stringify(verdict, null, 2)}\n`)
  writeFileSync(join(dir, 'run.json'), `${JSON.stringify(rec, null, 2)}\n`)
  console.log(JSON.stringify(rec))
  return 0
}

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

export interface Cell { spec: string, engine: string, n: number, passed: number, ttvg: number[], usd: number[], rounds: number[], interventions: number, completeness: number[], playable: number }

export function cells(all: SeriesRecord[]): Cell[] {
  const out: Cell[] = []
  for (const spec of SPECS) for (const engine of ENGINES) {
    const rs = all.filter((r) => r.spec === spec && r.engine === engine)
    if (rs.length === 0) continue
    const last = (r: SeriesRecord): Verdict | undefined => [...r.rounds].reverse().find((x) => x.judge)?.judge?.verdict
    out.push({
      spec, engine, n: rs.length, passed: rs.filter((r) => r.passed).length,
      ttvg: rs.map((r) => (r.passed && r.ttvg !== null ? r.ttvg : Infinity)),
      usd: rs.map((r) => r.rounds.reduce((s, x) => s + (x.build?.usd ?? 0) + (x.judge?.usd ?? 0), 0)),
      rounds: rs.map((r) => r.rounds.length),
      interventions: rs.reduce((s, r) => s + r.interventions.length, 0),
      completeness: rs.map((r) => { const v = last(r); if (!v) return 0; const c = Object.values(v.checks); return c.filter((x) => x.v === 'pass').length / c.length }),
      playable: rs.filter((r) => { const v = last(r); return v?.checks['1']?.v === 'pass' && v?.checks['2']?.v === 'pass' }).length,
    })
  }
  return out
}

const secs = (s: number): string => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '∞')

/** Godot median over Kiln median per spec; "판정 불가" when either is ∞. Geometric mean over specs. */
export function ratios(cs: Cell[]): { spec: string, ratio: number | null, low: number | null, high: number | null }[] {
  const out: { spec: string, ratio: number | null, low: number | null, high: number | null }[] = []
  for (const spec of SPECS) {
    const k = cs.find((c) => c.spec === spec && c.engine === 'kiln'), g = cs.find((c) => c.spec === spec && c.engine === 'godot')
    if (!k || !g || k.n < REPS || g.n < REPS) continue
    const mk = median(k.ttvg), mg = median(g.ttvg)
    const fin = (x: number): number | null => (Number.isFinite(x) && x > 0 ? x : null)
    out.push({ spec, ratio: fin(mg / mk), low: fin(Math.min(...g.ttvg) / Math.max(...k.ttvg)), high: fin(Math.max(...g.ttvg) / Math.min(...k.ttvg)) })
  }
  return out
}

export function tableText(all: SeriesRecord[]): string {
  const cs = cells(all)
  const lines = ['| 명세 | 엔진 | 시리즈 | 통과 | TTVG 중앙 [최소–최대] | 총비용 중앙 | 라운드 | 사람 개입 | 완성도 중앙 | 플레이 가능 |', '|---|---|---|---|---|---|---|---|---|---|']
  for (const c of cs) {
    lines.push(`| ${c.spec} | ${c.engine} | ${c.n} | ${c.passed}/${c.n} | ${secs(median(c.ttvg))} [${secs(Math.min(...c.ttvg))}–${secs(Math.max(...c.ttvg))}] | $${median(c.usd).toFixed(2)} | ${c.rounds.join(',')} | ${c.interventions} | ${Math.round(median(c.completeness) * 100)}% | ${c.playable}/${c.n} |`)
  }
  const rs = ratios(cs)
  if (rs.length) {
    lines.push('', '| 명세 | 배수 (Godot 중앙 ÷ Kiln 중앙) | 범위 |', '|---|---|---|')
    for (const r of rs) lines.push(`| ${r.spec} | ${r.ratio === null ? '판정 불가' : `${r.ratio.toFixed(2)}×`} | ${r.low === null || r.high === null ? '-' : `${r.low.toFixed(2)}–${r.high.toFixed(2)}`} |`)
    const ok = rs.filter((r) => r.ratio !== null)
    if (ok.length === rs.length) lines.push(`| 셋 묶음(기하평균) | ${Math.exp(ok.reduce((s, r) => s + Math.log(r.ratio!), 0) / ok.length).toFixed(2)}× | |`)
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
  if (cmd === 'sample' && o.seed && pos[0]) {
    const picked = sample(readSeries(pos[0]), o.seed)
    const text = `# 사용자 표본 검수 (TTVG v1, 씨앗 ${o.seed})\n\n판정 결과를 보기 전에 씨앗으로 고른 목록이다. 게임마다 명세의 검사를 직접 해 보고, 검사마다 AI 판정(\`verdict-N.json\`의 마지막 것)과 같은지 적는다.\n\n${picked.map((s) => `- ${s.spec}-${s.engine}-${s.rep}`).join('\n')}\n`
    writeFileSync(join(pos[0], 'SAMPLE.md'), text); console.log(text); return 0
  }
  console.log('node scripts/ttvg.ts plan --seed S | gate --next USD [--series DIR] | series --spec S --engine E --rep N --out DIR [--dry] | judge --spec S --engine E --game DIR --out DIR --name NAME --cap USD [--trial] [--dry] | time LOG... | table DIR | sample --seed S DIR')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
