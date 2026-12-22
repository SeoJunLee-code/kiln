// Agent cost from a recorded agent run: tokens, time, tool calls, and the failures the agent
// met on the way. Input is the stream-json log of a headless Claude Code run
// (`claude -p ... --output-format stream-json --verbose`).
//   node scripts/agentcost.ts LOG.jsonl [--calls] [--tune] [--attribute] [--cache]
// Lines of the log carry the time they were written, so a call's time is the gap between the
// line that asked for it and the line that answered.
import { readFileSync } from 'node:fs';

type Block = { type: string; name?: string; id?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; is_error?: boolean; text?: string };
type Usage = { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } };
type Line = {
  type: string; subtype?: string; model?: string; timestamp?: string; duration_api_ms?: number; isMeta?: boolean; isSynthetic?: boolean;
  message?: { id?: string; model?: string; content?: Block[] | string; usage?: Usage };
  usage?: Record<string, unknown>; duration_ms?: number; num_turns?: number; total_cost_usd?: number; result?: string;
  event?: { type?: string; message?: { id?: string }; usage?: { output_tokens?: number } };
};

// ms: from the line that asked for the call to the line that answered it; -1 when the log has no times.
export type Call = { tool: string; cmd: string; failed: boolean; first: string; ms: number };
export type Cost = {
  model: string; finished: boolean; ended: string; turns: number; seconds: number; stretches: number;
  // The run's time in two parts: waiting for the model (the provider's own figure) and inside
  // tool calls (calls that ran side by side are counted once). The rest is the harness.
  modelSeconds: number; toolSeconds: number; secondsBy: Record<string, number>;
  // `thinking` is the part of `output` the model spent thinking (the log's own figure; 0 when the log has none).
  input: number; cacheWrite: number; cacheRead: number; output: number; thinking: number; usd: number;
  calls: Call[]; failures: number; byTool: Record<string, number>; failedBy: Record<string, number>;
  // Times a person stepped into the run after it began: a message of theirs that is not a tool's
  // answer (the first one, before the agent has said anything, is the prompt), or an interruption.
  interventions: number;
};

const text = (c: unknown): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b as Block).text ?? '').join('') : '';

// A Kiln reply failed when it carries an error line, a failed expect, or ends in `fail`.
export function kilnFailed(reply: string): boolean {
  const lines = reply.trimEnd().split('\n');
  return lines.some((l) => /^E K\d+/.test(l) || /^FAIL /.test(l)) || /^fail\b/.test(lines[lines.length - 1] ?? '');
}

// A Godot run failed when the engine printed an error (it often still exits 0) or a check said so.
export function godotFailed(reply: string): boolean {
  return reply.split('\n').some((l) => /^\s*(SCRIPT ERROR|ERROR|Parse Error|FAIL(ED)?\b)/.test(l) || /^Exit code [1-9]/.test(l));
}

export function cost(log: string): Cost {
  const out: Cost = {
    model: '', finished: false, ended: 'cut off', turns: 0, seconds: 0, stretches: 0, modelSeconds: 0, toolSeconds: 0, secondsBy: {}, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, thinking: 0, usd: 0,
    calls: [], failures: 0, byTool: {}, failedBy: {}, interventions: 0,
  };
  let spoke = false, prompted = false;
  const open = new Map<string, Call>();
  const began = new Map<string, number>();
  const spans: [number, number][] = [];
  let runMs = 0;
  for (const raw of log.split('\n')) {
    if (!raw.trim()) continue;
    let m: Line;
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.type === 'system' && m.subtype === 'init') out.model = m.model ?? '';
    const at = m.timestamp ? Date.parse(m.timestamp) : NaN;
    const blocks = Array.isArray(m.message?.content) ? m.message.content : [];
    if (m.type === 'assistant') spoke = true;
    if (m.type === 'user' && !m.isMeta && !m.isSynthetic) {
      const said = typeof m.message?.content === 'string' ? m.message.content : blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      if (said.trim() && !said.trimStart().startsWith('<system-reminder>')) {
        if (!spoke && !prompted) prompted = true;
        else out.interventions++;
      }
    }
    for (const b of blocks) {
      if (b.type === 'tool_use' && b.id) {
        const kiln = b.name === 'mcp__kiln__kiln';
        // A shell call is named by the program it runs (`cd game && godot ...` is a godot call).
        const shell = b.name === 'Bash' || b.name === 'PowerShell' ? (/(?:^|&&|;|\|)\s*(?!cd\b)([\w.-]+)/.exec(String(b.input?.command ?? ''))?.[1] ?? '?') : '';
        const call: Call = { tool: kiln ? 'kiln' : shell ? 'shell' : b.name ?? '?', cmd: kiln ? String(b.input?.cmd ?? '?') : shell, failed: false, first: '', ms: -1 };
        open.set(b.id, call);
        began.set(b.id, at);
        out.calls.push(call);
      } else if (b.type === 'tool_result' && b.tool_use_id) {
        const call = open.get(b.tool_use_id);
        if (!call) continue;
        const from = began.get(b.tool_use_id) ?? NaN;
        if (at >= from) { call.ms = at - from; spans.push([from, at]); }
        const reply = text(b.content);
        call.failed = !!b.is_error || (call.tool === 'kiln' ? kilnFailed(reply) : call.cmd === 'godot' && godotFailed(reply));
        call.first = (reply.split('\n').find((l) => /^(E K\d+|FAIL |fail\b|\s*(SCRIPT ERROR|ERROR|Parse Error))/.test(l)) ?? reply.split('\n')[0] ?? '').slice(0, 110);
      }
    }
    // A run that is woken again after its last turn (a background command finishing) writes one
    // result line per stretch. Turns, tokens and time are each stretch's own and are added up;
    // the price and the model time are totals so far, so the last line holds them.
    if (m.type === 'result') {
      const u = m.usage ?? {};
      out.finished = m.subtype === 'success';
      out.ended = m.subtype ?? '?';
      out.stretches++;
      out.modelSeconds = Math.round((m.duration_api_ms ?? 0) / 1000);
      out.turns += m.num_turns ?? 0;
      runMs += m.duration_ms ?? 0;
      out.input += Number(u.input_tokens ?? 0);
      out.cacheWrite += Number(u.cache_creation_input_tokens ?? 0);
      out.cacheRead += Number(u.cache_read_input_tokens ?? 0);
      out.output += Number(u.output_tokens ?? 0);
      out.thinking += Number((u.output_tokens_details as { thinking_tokens?: number } | undefined)?.thinking_tokens ?? 0);
      out.usd = m.total_cost_usd ?? 0;
    }
  }
  out.seconds = Math.round(runMs / 1000);
  let ms = 0, end = -Infinity;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (b > end) { ms += b - Math.max(a, end); end = b; } }
  out.toolSeconds = Math.round(ms / 1000);
  const msBy: Record<string, number> = {};
  for (const c of out.calls) {
    const key = c.cmd ? `${c.tool} ${c.cmd}` : c.tool;
    if (c.ms > 0) msBy[key] = (msBy[key] ?? 0) + c.ms;
    out.byTool[key] = (out.byTool[key] ?? 0) + 1;
    if (c.failed) { out.failures++; out.failedBy[key] = (out.failedBy[key] ?? 0) + 1; }
  }
  for (const [k, v] of Object.entries(msBy).sort((x, y) => y[1] - x[1])) if (v >= 500) out.secondsBy[k] = Math.round(v / 1000);
  return out;
}

export function report(c: Cost): string {
  const n = (v: number): string => v.toLocaleString('en-US');
  const list = (r: Record<string, number>): string => Object.entries(r).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
  const t = (v: number): string => `${Math.floor(v / 60)}m ${v % 60}s`;
  return [
    `model            ${c.model}`,
    `ended by itself  ${c.finished ? 'yes' : `no (${c.ended})`}`,
    `time             ${t(c.seconds)}${c.stretches > 1 ? ` in ${c.stretches} stretches, waits between them not counted` : ''}`,
    `  for the model  ${t(c.modelSeconds)}`,
    `  inside tools   ${t(c.toolSeconds)}${Object.keys(c.secondsBy).length ? ': ' + Object.entries(c.secondsBy).map(([k, v]) => `${k} ${t(v)}`).join(', ') : ''}`,
    `turns            ${c.turns}`,
    `tokens out       ${n(c.output)}${c.thinking ? `, of which thinking ${n(c.thinking)} (${Math.round((100 * c.thinking) / Math.max(1, c.output))}%)` : ''}`,
    `tokens in        ${n(c.input + c.cacheWrite + c.cacheRead)} (new ${n(c.input + c.cacheWrite)}, reread from cache ${n(c.cacheRead)})`,
    `cost at API price  $${c.usd.toFixed(2)}`,
    `tool calls       ${c.calls.length}: ${list(c.byTool)}`,
    `failed calls     ${c.failures}: ${list(c.failedBy)}`,
    `person stepped in  ${c.interventions}`,
  ].join('\n') + '\n';
}

// How much of a run went into trying numbers: changes to a .kiln or .input file that altered
// nothing but numbers, and the test or run that came straight after. A streak is one or more
// such changes in a row ending in a `kiln test` or `kiln run`; its turns are the changes plus
// that one call. A Write counts when the log shows what the file held before it.
export type Tune = { changes: number; numeric: number; pairs: number; streaks: number; streakTurns: number };
export function tune(log: string): Tune {
  const mask = (s: string): string => s.replace(/-?\d+(\.\d+)?/g, '0');
  const onlyNumbers = (a: string, b: string): boolean => a !== b && mask(a) === mask(b);
  const held = new Map<string, string>();
  const steps: ('numeric' | 'check' | 'other')[] = [];
  const out: Tune = { changes: 0, numeric: 0, pairs: 0, streaks: 0, streakTurns: 0 };
  for (const raw of log.split('\n')) {
    if (!raw.trim()) continue;
    let m: Line;
    try { m = JSON.parse(raw); } catch { continue; }
    for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (b.type !== 'tool_use') continue;
      const path = String(b.input?.file_path ?? '').replace(/\\/g, '/');
      const scene = /\.(kiln|input)$/.test(path);
      let step: 'numeric' | 'check' | 'other' = 'other';
      if (b.name === 'mcp__kiln__kiln' && /^(test|run)$/.test(String(b.input?.cmd))) step = 'check';
      else if (b.name === 'Edit' && scene) {
        const from = String(b.input?.old_string ?? ''), to = String(b.input?.new_string ?? '');
        out.changes++;
        if (onlyNumbers(from, to)) step = 'numeric';
        const before = held.get(path);
        if (before !== undefined) held.set(path, b.input?.replace_all ? before.split(from).join(to) : before.replace(from, () => to));
      } else if (b.name === 'Write' && scene) {
        const before = held.get(path), now = String(b.input?.content ?? '');
        if (before !== undefined) { out.changes++; if (onlyNumbers(before, now)) step = 'numeric'; }
        held.set(path, now);
      }
      steps.push(step);
    }
  }
  let run = 0;
  steps.forEach((s, i) => {
    if (s === 'numeric') { out.numeric++; run++; if (steps[i + 1] === 'check') out.pairs++; return; }
    if (s === 'check' && run > 0) { out.streaks++; out.streakTurns += run + 1; }
    run = 0;
  });
  return out;
}

// Prices per million tokens, Anthropic's first-party list
// (https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-21): input, output, cache read. A cache write is 1.25x input for a 5-minute entry,
// 2x for a 1-hour one. Check the price page before quoting these as today's.
export const PRICES: Record<string, { input: number; output: number; read: number }> = {
  'claude-sonnet-5-6': { input: 2, output: 10, read: 0.1 },
  'claude-opus-5-6': { input: 4, output: 20, read: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, read: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, read: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, read: 0.01 },
  'claude-fable-5-2': { input: 8, output: 40, read: 0.2 },
  'claude-sonnet-5': { input: 2, output: 10, read: 0.2 },
  'claude-opus-5': { input: 5, output: 25, read: 0.5 },
};
/** The price of a model ID, with or without its date (claude-opus-5-5-20990101). Any other ID has none: a new model must not be priced as an older one whose name it begins with. */
export const priceOf = (model: string): { input: number; output: number; read: number } | undefined => PRICES[model.replace(/-\d{8}$/, '')];

/** One request to the model, as the log's assistant lines report it (lines of one response share an id). */
export type Request = { id: string; input: number; write5m: number; write1h: number; read: number; output: number };

/**
 * The requests of a run in order, each once. An assistant line's output_tokens is the count when
 * the response began (a few tokens), not its end. A log made with --include-partial-messages also
 * has each response's message_start and message_delta; the delta's output_tokens is the final one
 * and replaces it. Without them the output is undercounted (S4 v1.3 judge: 1,093 of 18,649).
 */
export function requests(log: string): Request[] {
  const out: Request[] = [], seen = new Set<string>(), final = new Map<string, number>();
  let current = '';
  for (const raw of log.split('\n')) {
    if (!raw.includes('"usage"')) continue;
    let m: Line;
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.type === 'stream_event') {
      if (m.event?.type === 'message_start') current = m.event.message?.id ?? '';
      else if (m.event?.type === 'message_delta' && current && m.event.usage?.output_tokens !== undefined) final.set(current, Number(m.event.usage.output_tokens));
      continue;
    }
    const u = m.type === 'assistant' ? m.message?.usage : undefined;
    if (!u) continue;
    const id = m.message?.id ?? `line${out.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const write = Number(u.cache_creation_input_tokens ?? 0);
    const w5 = Number(u.cache_creation?.ephemeral_5m_input_tokens ?? NaN), w1 = Number(u.cache_creation?.ephemeral_1h_input_tokens ?? NaN);
    // Without the split the write is taken as a 1-hour entry, which is what fits the measured runs ("new" tokens at 2x input, PLAN-NEXT.ko.md).
    const split = Number.isFinite(w5) && Number.isFinite(w1);
    out.push({ id, input: Number(u.input_tokens ?? 0), write5m: split ? w5 : 0, write1h: split ? w1 : write, read: Number(u.cache_read_input_tokens ?? 0), output: Number(u.output_tokens ?? 0) });
  }
  for (const r of out) if (final.has(r.id)) r.output = final.get(r.id)!;
  return out;
}

export type CacheReport = {
  requests: number; input: number; written: number; read: number; output: number; hitRate: number;
  resets: number; usd: number; usdWithoutCache: number; priced: boolean;
};

/**
 * How well the prompt cache did: the share of input read from it, the requests where most of
 * what had been cached was written again (a changed prefix, an expired entry), and the price
 * with the cache against the same tokens all billed as fresh input.
 */
export function cacheReport(log: string, model = cost(log).model): CacheReport {
  const rs = requests(log), p = priceOf(model);
  const sum = (f: (r: Request) => number): number => rs.reduce((n, r) => n + f(r), 0);
  const input = sum((r) => r.input), written = sum((r) => r.write5m + r.write1h), read = sum((r) => r.read), output = sum((r) => r.output);
  let resets = 0;
  for (let i = 1; i < rs.length; i++) {
    const before = rs[i - 1].read + rs[i - 1].write5m + rs[i - 1].write1h;
    if (before > 2000 && rs[i].read < before / 2) resets++;
  }
  const usd = p ? (sum((r) => r.input) * p.input + sum((r) => r.write5m) * p.input * 1.25 + sum((r) => r.write1h) * p.input * 2 + read * p.read + output * p.output) / 1e6 : 0;
  const usdWithoutCache = p ? ((input + written + read) * p.input + output * p.output) / 1e6 : 0;
  const all = input + written + read;
  return { requests: rs.length, input, written, read, output, hitRate: all ? read / all : 0, resets, usd, usdWithoutCache, priced: !!p };
}

/** Image tokens of a base64 PNG, roughly: width x height / 750. 1,600 when it is not a PNG. */
function imageTokens(b64: string): number {
  try {
    const b = Buffer.from(b64.slice(0, 64), 'base64');
    if (b.readUInt32BE(0) !== 0x89504e47) return 1600;
    return Math.round((b.readUInt32BE(16) * b.readUInt32BE(20)) / 750);
  } catch { return 1600; }
}

export type Share = { key: string; calls: number; tokens: number; images: number; rent: number };
export type Attribution = { byTool: Share[]; byFile: Share[]; largest: { key: string; tokens: number }[]; requests: number };

/**
 * Where the input tokens of a run came from. Each tool answer enters the context once and is
 * then read again by every later request: its rent is its tokens times the requests left after
 * it, which is what it costs in cache reads. Text is counted at 4 characters a token, a picture
 * by its size. By tool and command, and for Read, by file.
 */
export function attribute(log: string): Attribution {
  const total = Math.max(1, requests(log).length);
  const names = new Map<string, { key: string; file?: string }>();
  const tools = new Map<string, Share>(), files = new Map<string, Share>();
  const largest: { key: string; tokens: number }[] = [];
  let made = 0;
  const add = (map: Map<string, Share>, key: string, tokens: number, images: number, rent: number): void => {
    const s = map.get(key) ?? { key, calls: 0, tokens: 0, images: 0, rent: 0 };
    s.calls++; s.tokens += tokens; s.images += images; s.rent += rent;
    map.set(key, s);
  };
  const seenIds = new Set<string>();
  for (const raw of log.split('\n')) {
    if (!raw.trim()) continue;
    let m: Line;
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.type === 'assistant' && m.message?.usage && m.message.id && !seenIds.has(m.message.id)) { seenIds.add(m.message.id); made++; }
    for (const b of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (b.type === 'tool_use' && b.id) {
        const kiln = b.name === 'mcp__kiln__kiln';
        const key = kiln ? `kiln ${String(b.input?.cmd ?? '?')}` : b.name ?? '?';
        names.set(b.id, { key, file: b.name === 'Read' ? String(b.input?.file_path ?? '').replace(/\\/g, '/').split('/').slice(-2).join('/') : undefined });
      } else if (b.type === 'tool_result' && b.tool_use_id) {
        const who = names.get(b.tool_use_id) ?? { key: '?' };
        const parts = Array.isArray(b.content) ? b.content as Block[] : [{ type: 'text', text: String(b.content ?? '') } as Block];
        let tokens = 0, images = 0;
        for (const part of parts) {
          if (part.type === 'image') { images++; tokens += imageTokens(String((part as unknown as { source?: { data?: string }; data?: string }).source?.data ?? (part as unknown as { data?: string }).data ?? '')); }
          else tokens += Math.ceil((part.text ?? '').length / 4);
        }
        const rent = tokens * Math.max(0, total - made);
        add(tools, who.key, tokens, images, rent);
        if (who.file) add(files, who.file, tokens, images, rent);
        largest.push({ key: `${who.key}${who.file ? ` ${who.file}` : ''}`, tokens });
      }
    }
  }
  const order = (m: Map<string, Share>): Share[] => [...m.values()].sort((a, b) => b.tokens + b.rent / 10 - (a.tokens + a.rent / 10));
  return { byTool: order(tools), byFile: order(files), largest: largest.sort((a, b) => b.tokens - a.tokens).slice(0, 8), requests: made };
}

export function attributionReport(a: Attribution, model = ''): string {
  const p = priceOf(model);
  const n = (v: number): string => Math.round(v).toLocaleString('en-US');
  const usd = (s: Share): string => (p ? ` ~$${((s.tokens * p.input * 2 + s.rent * p.read) / 1e6).toFixed(3)}` : '');
  const row = (s: Share): string => `  ${s.key.padEnd(18)} ${String(s.calls).padStart(4)} calls ${n(s.tokens).padStart(8)} tokens${s.images ? ` (${s.images} pictures)` : ''}, read again ${n(s.rent)}${usd(s)}`;
  return [
    `answers by tool (tokens entering the context; "read again": those tokens times the requests after them${p ? '; $: written once at 2x input, then cache reads' : ''})`,
    ...a.byTool.map(row),
    ...(a.byFile.length ? ['Read by file', ...a.byFile.slice(0, 10).map(row)] : []),
    `largest answers: ${a.largest.map((l) => `${l.key} ${n(l.tokens)}`).join(', ') || 'none'}`,
  ].join('\n') + '\n';
}

if (process.argv[1]?.endsWith('agentcost.ts')) {
  const file = process.argv[2];
  if (!file) { console.error('usage: node scripts/agentcost.ts LOG.jsonl [--calls] [--tune] [--attribute] [--cache]'); process.exit(2); }
  const c = cost(readFileSync(file, 'utf8'));
  process.stdout.write(report(c));
  if (process.argv.includes('--tune')) {
    const u = tune(readFileSync(file, 'utf8'));
    const share = (v: number): string => (c.turns ? ((100 * v) / c.turns).toFixed(1) : '0.0') + '% of turns';
    console.log(`scene changes    ${u.changes} to .kiln/.input files that existed, ${u.numeric} of them numbers only`);
    console.log(`  then test/run  ${u.pairs} at once; ${u.streaks} streaks taking ${u.streakTurns} turns (${share(u.streakTurns)})`);
  }
  if (process.argv.includes('--attribute')) process.stdout.write(attributionReport(attribute(readFileSync(file, 'utf8')), c.model));
  if (process.argv.includes('--cache')) {
    const k = cacheReport(readFileSync(file, 'utf8'), c.model), n = (v: number): string => v.toLocaleString('en-US');
    console.log(`cache            ${k.requests} requests; read ${n(k.read)}, written ${n(k.written)}, fresh ${n(k.input)}: ${(k.hitRate * 100).toFixed(1)}% of input from the cache`);
    console.log(`  resets         ${k.resets} requests read less than half of what the one before had cached`);
    if (k.priced) console.log(`  price          $${k.usd.toFixed(3)} at list price, $${k.usdWithoutCache.toFixed(3)} if every input token were fresh (log says $${c.usd.toFixed(3)})`);
    else console.log(`  price          no list price for '${c.model}' in PRICES`);
  }
  if (process.argv.includes('--calls')) {
    c.calls.forEach((k, i) => console.log(`${String(i + 1).padStart(3)} ${k.failed ? 'x' : ' '} ${k.cmd ? k.tool + ' ' + k.cmd : k.tool}${k.ms >= 0 ? ` ${(k.ms / 1000).toFixed(1)}s` : ''}${k.failed ? '  ' + k.first : ''}`));
  }
}
