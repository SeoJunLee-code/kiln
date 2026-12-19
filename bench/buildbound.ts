// Upper bounds for question 2 (docs/EXP-JUDGEBATCH-2026-12-19.ko.md, 3): in recorded build logs, the share of
// tokens in requests made only of run/look/test/done/check right after an apply (what folding them into the
// apply would remove), in requests after one kiln-only request, and ~750 tokens a request for the tool definition.
//   node bench/buildbound.ts LOG.jsonl...
import { readFileSync } from 'node:fs'
import { requests } from '../scripts/agentcost.ts'

const FOLLOW = new Set(['run', 'look', 'test', 'done', 'check'])
for (const f of process.argv.slice(2)) {
  const log = readFileSync(f, 'utf8')
  const reqs = requests(log)
  const byId = new Map<string, string[]>()
  for (const raw of log.split('\n')) {
    if (!raw.includes('"tool_use"')) continue
    let m: any; try { m = JSON.parse(raw) } catch { continue }
    if (m.type !== 'assistant') continue
    const id = m.message?.id; const calls = byId.get(id) ?? []
    for (const c of m.message?.content ?? []) if (c.type === 'tool_use') calls.push(c.name === 'mcp__kiln__kiln' ? 'kiln ' + c.input?.cmd : c.name)
    byId.set(id, calls)
  }
  const tot = (r: any) => r.input + r.write5m + r.write1h + r.read
  const all = reqs.reduce((s, r) => s + tot(r), 0)
  let afterApply = 0, kilnChain = 0, n = 0, prev: string[] = []
  for (const r of reqs) {
    const calls = byId.get(r.id) ?? []
    const kilnOnly = calls.length > 0 && calls.every((c) => c.startsWith('kiln ') && FOLLOW.has(c.slice(5)))
    if (kilnOnly && prev.some((c) => c === 'kiln apply')) { afterApply += tot(r); n++ }
    if (calls.length > 0 && calls.every((c) => c.startsWith('kiln ')) && prev.length > 0 && prev.every((c) => c.startsWith('kiln '))) kilnChain += tot(r)
    prev = calls
  }
  const toolDef = 750 * reqs.length
  console.log([f.replace(/.*ttvg\//, ''), reqs.length, all, (afterApply / all * 100).toFixed(1) + '%(' + n + ')', (kilnChain / all * 100).toFixed(1) + '%', (toolDef / all * 100).toFixed(1) + '%'].join('\t'))
}
