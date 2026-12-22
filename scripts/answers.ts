// What a judging model's answer is worth: the JSON in its reply however it was laid out, and why
// there is no verdict when there is none. A void answer is not a pass, not a fail and not
// "unsure": it is the same judging asked once more, and after a second void there is no verdict.
// Used by scripts/ttvg.ts, scripts/autojudge.ts, scripts/judgewith.ts, scripts/batch/judgebatch.ts
// and scripts/agenteval.ts.

/** Why an answer is void. cut: a time, token, turn or dollar cap; refused: the model declined; limit: the provider's usage or rate limit; error: the call failed or left no result; no json: it ended by itself without an answer. */
export type Void = 'cut' | 'refused' | 'limit' | 'error' | 'no json'
export const VOIDS: readonly Void[] = ['cut', 'refused', 'limit', 'error', 'no json']

/** Every JSON object in a text, in the order they begin, the ones inside others too: spaces, line breaks, key order and braces in the prose around them do not matter. */
export function* jsonObjects(text: string): Generator<Record<string, unknown>> {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    let depth = 0, quoted = false
    for (let j = i; j < text.length; j++) {
      const c = text[j]
      if (quoted) { if (c === '\\') j++; else if (c === '"') quoted = false; continue }
      if (c === '"') quoted = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) {
        try { yield JSON.parse(text.slice(i, j + 1)) } catch { /* braces, not JSON */ }
        break
      }
    }
  }
}

export type Answer = 'pass' | 'fail' | 'unsure'
const isAnswer = (v: unknown): v is Answer => v === 'pass' || v === 'fail' || v === 'unsure'

/** A picture judge's answers: the first object with a check number answered, {"1":"pass"} or {"1":{"v":"pass",...}}. Undefined when the reply has none. */
export function packetAnswer(reply: string): Record<string, Answer> | undefined {
  for (const o of jsonObjects(reply)) {
    const out: Record<string, Answer> = {}
    for (const [n, raw] of Object.entries(o)) {
      const v = raw && typeof raw === 'object' ? (raw as { v?: unknown }).v : raw
      if (/^\d+$/.test(n) && isAnswer(v)) out[n] = v
    }
    if (Object.keys(out).length) return out
  }
  return undefined
}

/** What a Messages API stop_reason says against the reply, if anything. */
export function stopVoid(stop: string | null | undefined): Void | undefined {
  if (stop === 'max_tokens' || stop === 'model_context_window_exceeded') return 'cut'
  return stop === 'refusal' ? 'refused' : undefined
}

/** A failed API call as a void: the SDK's errors carry the HTTP status. */
export const errorVoid = (status: number | undefined, message = ''): Void =>
  status === 429 || /hit your .*limit|rate.?limit|credit balance/i.test(message) ? 'limit' : 'error'

/** How a headless Claude Code run ended, from its stream-json log: undefined when it ended by itself. `cut`: the caller stopped it at its time cap. */
export function logVoid(log: string, cut = false): Void | undefined {
  if (cut) return 'cut'
  let end: { subtype?: string, is_error?: boolean, stop_reason?: string, api_error_status?: number, result?: unknown } | undefined
  for (const l of log.split('\n')) if (l.includes('"type":"result"')) try { const j = JSON.parse(l); if (j.type === 'result') end = j } catch { /* half a line */ }
  if (!end) return 'error'
  if (/^error_max_/.test(end.subtype ?? '')) return 'cut'
  const stop = stopVoid(end.stop_reason)
  if (stop) return stop
  return end.is_error || (end.subtype ?? 'success') !== 'success' ? errorVoid(end.api_error_status, String(end.result ?? '')) : undefined
}
