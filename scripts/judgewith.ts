// The judge command for `scripts/autojudge.ts --judge OUT --with "COMMAND"`: one headless
// Claude Code call per packet. The pictures go in on stdin as image blocks beside the packet's
// text, and the call has no tools, so the judge sees the pictures and the checks and nothing
// else: no files, no game source, no engine state.
//
//   node scripts/judgewith.ts [--claude PATH] [--model ID] [--effort LEVEL] [--dry] PACKET_DIR
//       prints one JSON object {"1":"pass","2":"unsure",...} (autojudge reads the first one),
//       or {"void":"limit"} when the reply has no answer: why, in the words of scripts/answers.ts.
//       --claude: the Claude Code executable (default $KILN_CLAUDE, else `claude`).
//       --model: default claude-sonnet-5-5. --effort: default high, Sonnet 5.5's own default; it is
//       always said, because another model's own default may differ (Sonnet 5.6: medium).
//       --dry: print the message instead of calling.
//       Beside the packet it writes answer.json: the judge's full reply (after the JSON, the
//       picture behind each pass or fail, so a person can check it), model, effort, price.
//
// Blinding, as far as it goes: the packet's title (it names the run, so the engine) is
// replaced, pictures are numbered instead of named (`godot00000060.png` names the engine),
// and `.kiln` is cut from scene names. What stays: how each picture was taken ("replaying
// the input its agent saved" against "with no key pressed") and how each engine draws.
// The call is isolated like the comparison runs (proof/compare/README.md): no settings, no
// MCP servers, no slash commands, no saved session.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { logVoid, packetAnswer } from './answers.ts'
import type { Void } from './answers.ts'

export interface Packet { intro: string, pictures: { file: string, what: string }[], checks: string }
export type Block = { type: 'text', text: string } | { type: 'image', source: { type: 'base64', media_type: 'image/png', data: string } }

/** PACKET.md (autojudge's `packetText`) split into the words before the pictures, the pictures, and the checks. */
export function readPacket(md: string): Packet {
  const pics = md.indexOf('\n## Pictures'), checks = md.indexOf('\n## Checks')
  if (pics < 0 || checks < pics) throw new Error('E K003 PACKET.md has no "## Pictures" and "## Checks"')
  const pictures = md.slice(pics, checks).split(/\r?\n/)
    .map((l) => /^- `([^`]+\.png)`: (.*)$/.exec(l)).filter((m) => m !== null)
    .map((m) => ({ file: m![1], what: m![2] }))
  return { intro: md.slice(0, pics).trim(), pictures, checks: md.slice(checks).trim() }
}

/** The words the judge reads: no run name, no file names, no `.kiln`. */
export function blind(p: Packet): Packet {
  const scrub = (s: string): string => s.replace(/`([^`]*?)\.kiln`/g, '`$1`')
  const why = 'Reply with one JSON object first: $1. After it, one line for each `pass` or `fail`: the check\'s number, the picture that shows it, and what you see there.'
  return {
    intro: scrub(p.intro.replace(/^# .*$/m, '# Judge this game from its pictures').replace(/^Reply with one JSON object and nothing else: (.*)\.$/m, why)),
    pictures: p.pictures.map((x, i) => ({ file: `picture ${i + 1}`, what: scrub(x.what) })),
    checks: scrub(p.checks),
  }
}

/** The one user message: the instructions, each picture after its line, then the checks. */
export function message(dir: string, md: string, read: (f: string) => Buffer = readFileSync): Block[] {
  const raw = readPacket(md), p = blind(raw)
  const out: Block[] = [{ type: 'text', text: p.intro + '\n\n## Pictures\n' }]
  p.pictures.forEach((x, i) => {
    out.push({ type: 'text', text: `${x.file}: ${x.what}` })
    out.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: read(join(dir, raw.pictures[i].file)).toString('base64') } })
  })
  out.push({ type: 'text', text: p.checks })
  return out
}

/** The judge's reply and price from a stream-json log; the reply's answers as JSON, or `{}` and why there are none. `cut`: the call was stopped at its time cap. */
export function answerFrom(log: string, cut = false): { reply: string, json: string, usd: number, void?: Void } {
  let reply = '', usd = 0
  for (const line of log.split(/\r?\n/)) {
    if (!line.includes('"result"')) continue
    try { const m = JSON.parse(line); if (m.type === 'result') { reply = String(m.result ?? ''); usd = Number(m.total_cost_usd ?? 0) } } catch { /* not a line of the log */ }
  }
  const answer = packetAnswer(reply), ended = logVoid(log, cut)
  if (answer && ended !== 'refused') return { reply, json: JSON.stringify(answer), usd }
  return { reply, json: '{}', usd, void: ended ?? 'no json' }
}

export const EFFORT = 'high'
/** The arguments of the call: no tools, no settings, no saved session. */
export const judgeArgs = (model: string, effort: string): string[] => [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--model', model, '--effort', effort, '--tools', '', '--setting-sources', '', '--strict-mcp-config',
  '--mcp-config', '{"mcpServers":{}}', '--disable-slash-commands', '--no-session-persistence',
]

function main(argv: string[]): number {
  const flag = (name: string): string | undefined => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const dir = argv[argv.length - 1]
  if (!dir || dir.startsWith('--')) { console.log('E K002 give the packet folder: node scripts/judgewith.ts PACKET_DIR'); return 2 }
  const content = message(dir, readFileSync(join(dir, 'PACKET.md'), 'utf8'))
  const model = flag('--model') ?? 'claude-sonnet-5-5', effort = flag('--effort') ?? EFFORT
  if (argv.includes('--dry')) {
    console.error(`claude ${judgeArgs(model, effort).map((x) => x || "''").join(' ')}`)
    for (const b of content) console.log(b.type === 'text' ? b.text : `[image ${b.source.data.length} base64 chars]`)
    return 0
  }
  const claude = flag('--claude') ?? process.env.KILN_CLAUDE ?? 'claude'
  const r = spawnSync(claude, judgeArgs(model, effort), { input: JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n', encoding: 'utf8', timeout: 300_000, maxBuffer: 64 << 20 })
  const a = answerFrom(r.stdout ?? '', (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT')
  // A call that failed before it had a log line is the machine's problem; one with a log says what ended it.
  if ((r.error || r.status !== 0) && !(r.stdout ?? '').includes('"type":"result"') && a.void !== 'cut') { console.error(`E K005 ${claude}: ${r.error?.message ?? `exit ${r.status}`} ${(r.stderr ?? '').slice(0, 400)}`); return 1 }
  writeFileSync(join(dir, 'answer.json'), JSON.stringify({ model, effort, usd: a.usd, valid: !a.void, ...(a.void ? { void: a.void } : {}), reply: a.reply }, null, 2) + '\n')
  console.error(`${model}:${effort} $${a.usd.toFixed(4)}`)
  console.log(a.void ? JSON.stringify({ void: a.void }) : a.json)
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
