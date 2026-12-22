// Where the money and the time of making a game went, counted from recorded build runs
// (build-N.jsonl of scripts/ttvg.ts series), and how much of it each way of saving could have
// touched. Prints numbers only, never the text of a game or a spec.
//   node scripts/makecost.ts [--json] [--runs]      the records and rules of docs/EXP-MAKECOST-2026-12-22.ko.md
//   node scripts/makecost.ts --log build-0.jsonl …  one series given by its logs, in round order
// The context is a row of pieces in the order they entered it. Each request is billed for that
// row: the first `cache read` tokens at the read price, the next `cache write` at the write
// price, the rest as fresh input, so the pieces add up to what the run was billed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { cost, kilnFailed, priceOf, requests } from './agentcost.ts';

type Block = { type: string; name?: string; id?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; text?: string; is_error?: boolean };
export type Piece = {
  cat: string; tokens: number; inUsd: number; outTokens: number; outUsd: number; req: number;
  /** Shares of the piece a way of saving could have removed: the whole-file rewrite that did not change (most, least), and lines already in this context, or in this series. */
  same?: [number, number]; dup?: number; dupSeries?: number;
};
export type Req = { usd: number; seconds: number; calls: string[]; failedAfter: boolean; syntaxAfter: boolean; shortAfter: boolean; lookups: boolean; reread: number;
  /** Which answer the request had just read (see `cause`). */ after: string };
export type Round = {
  file: string; usd: number; billed: number; seconds: number; pieces: Piece[]; reqs: Req[]; resets: number; rewrittenUsd: number; ttlUsd: number;
  time: { firstToken: number; thinking: number; writing: number; tools: number; harness: number };
  tokens: { fresh: number; write: number; read: number; output: number; thinking: number }; charsPerToken: number;
  repair: [number, number]; repairSeconds: [number, number]; merge: [number, number]; mergeSeconds: [number, number]; failures: number;
};
/** What a series has already seen and written, carried from round to round. */
export type Held = { files: Map<string, string | undefined>; lines: Set<string> };
export const newHeld = (): Held => ({ files: new Map(), lines: new Set() });

const key = (p: string): string => { const s = p.replace(/\\/g, '/'); const i = s.lastIndexOf('/game/'); return i >= 0 ? s.slice(i + 6) : s.replace(/^(\.\/)?game\//, ''); };
const textOf = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => (b as Block).text ?? '').join('\n') : '');
const pictures = (c: unknown): number => (Array.isArray(c) ? c.filter((b) => (b as Block).type === 'image').length : 0);

/** Characters of `now` in lines `before` does not have at that place (a line diff), and the hunks and old characters an edit would have to quote. */
export function changed(before: string, now: string): { added: number; removed: number; hunks: number } {
  const a = before.split('\n'), b = now.split('\n'), w = b.length + 1;
  const t = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out = { added: 0, removed: 0, hunks: 0 };
  let i = 0, j = 0, open = false;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; open = false; continue; }
    if (!open) { out.hunks++; open = true; }
    if (j >= b.length || (i < a.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) out.removed += a[i++].length + 1;
    else out.added += b[j++].length + 1;
  }
  return out;
}

export function round(file: string, log: string, held: Held): Round {
  const c = cost(log), rs = requests(log), p = priceOf(c.model)!;
  const thinkingOf = new Map<string, number>(), firstOf = new Map<string, number>(), blocksOf = new Map<string, Block[]>();
  const answers = new Map<string, Block>(), after = new Map<string, Block[]>();
  let current = '', lastId = '';
  for (const raw of log.split('\n')) {
    if (!raw.trim()) continue;
    let m: { type: string; ttft_ms?: number; event?: { type: string; message?: { id: string }; usage?: { output_tokens_details?: { thinking_tokens?: number } } }; message?: { id?: string; content?: Block[] | string } };
    try { m = JSON.parse(raw); } catch { continue; }
    if (m.type === 'stream_event' && m.event?.type === 'message_start') { current = m.event.message!.id; if (m.ttft_ms !== undefined) firstOf.set(current, m.ttft_ms); }
    if (m.type === 'stream_event' && m.event?.type === 'message_delta') thinkingOf.set(current, m.event.usage?.output_tokens_details?.thinking_tokens ?? 0);
    const blocks = Array.isArray(m.message?.content) ? m.message.content : [];
    if (m.type === 'assistant' && m.message?.id) { lastId = m.message.id; blocksOf.set(lastId, [...(blocksOf.get(lastId) ?? []), ...blocks]); }
    if (m.type === 'user') for (const b of blocks) if (b.type === 'tool_result' && b.tool_use_id) { answers.set(b.tool_use_id, b); after.set(lastId, [...(after.get(lastId) ?? []), b]); }
  }
  let wrote = false, read = 'the task alone';
  const pieces: Piece[] = [], reqs: Req[] = [], context = new Set<string>();
  let resets = 0, rewrittenUsd = 0, ttlUsd = 0, chars = 0, answerTokens = 0, total = 0, pending: { made: Piece[]; got: { piece: Piece; chars: number }[] } | undefined;
  const apiMs = c.modelSeconds * 1000, firstMs = rs.reduce((n, r) => n + (firstOf.get(r.id) ?? 0), 0);
  const outAll = Math.max(1, rs.reduce((n, r) => n + r.output, 0)), msPerToken = Math.max(0, apiMs - firstMs) / outAll;
  rs.forEach((r, at) => {
    const write = r.write5m + r.write1h, all = r.input + write + r.read;
    if (!pending) pieces.push({ cat: 'start', tokens: all, inUsd: 0, outTokens: 0, outUsd: 0, req: at });
    else {
      // What entered since: the answer before this one as the model gave it, then the tools' answers.
      let grown = all - total;
      if (grown < 0) { resets++; grown = 0; }
      const own = pending.made.reduce((n, x) => n + x.outTokens, 0), keep = own ? Math.min(1, grown / own) : 0;
      for (const x of pending.made) x.tokens = x.outTokens * keep;
      const left = grown - own * keep, sum = pending.got.reduce((n, g) => n + g.chars, 0);
      for (const g of pending.got) g.piece.tokens = sum ? (left * g.chars) / sum : 0;
      chars += sum; answerTokens += left;
      pieces.push(...pending.made, ...pending.got.map((g) => g.piece));
    }
    const priorCached = at ? rs[at - 1].read + rs[at - 1].write5m + rs[at - 1].write1h : 0;
    if (at && r.read < priorCached) rewrittenUsd += ((Math.min(priorCached - r.read, write) * p.input) * (r.write1h ? 2 : 1.25)) / 1e6;
    ttlUsd += (r.write1h * p.input * 0.75) / 1e6;
    let from = 0;
    const priceAt = (a: number, b: number): number => {
      const part = (lo: number, hi: number): number => Math.max(0, Math.min(b, hi) - Math.max(a, lo));
      return (part(0, r.read) * p.read + part(r.read, r.read + write) * p.input * (write ? (r.write5m * 1.25 + r.write1h * 2) / write : 0) + part(r.read + write, all) * p.input) / 1e6;
    };
    for (const x of pieces) { x.inUsd += priceAt(from, from + x.tokens); from += x.tokens; }
    total = all;
    // The output of this request, by kind.
    const thinking = Math.min(thinkingOf.get(r.id) ?? 0, r.output), rest = r.output - thinking;
    const made: { piece: Piece; chars: number }[] = [];
    const put = (cat: string, n: number, same?: [number, number]): void => { made.push({ piece: { cat, tokens: 0, inUsd: 0, outTokens: 0, outUsd: 0, req: at, same }, chars: n }); };
    const file1 = (path: string, now: string): void => {
      const k = key(path), before = held.files.get(k);
      if (!held.files.has(k)) put('first write', now.length + path.length);
      else if (before === undefined) put('rewrite', now.length + path.length, [1, 0]);
      else {
        const d = changed(before, now), size = Math.max(1, now.length + path.length);
        put('rewrite', size, [Math.max(0, 1 - d.added / size), Math.max(0, 1 - (d.added + d.removed + d.hunks * 120) / size)]);
      }
      held.files.set(k, now);
    };
    const edit = (path: string, a: string, b: string, every = false): void => {
      put('edit', a.length + b.length + path.length);
      const k = key(path), before = held.files.get(k);
      if (before !== undefined) held.files.set(k, every ? before.split(a).join(b) : before.replace(a, () => b));
      else if (!held.files.has(k)) held.files.set(k, undefined);
    };
    const calls: string[] = [], catOf = new Map<string, string>(), pathOf = new Map<string, string>();
    for (const b of blocksOf.get(r.id) ?? []) {
      if (b.type === 'text') put('words', (b.text ?? '').length);
      if (b.type !== 'tool_use') continue;
      const i = b.input ?? {}, cmd = b.name === 'mcp__kiln__kiln' ? String(i.cmd ?? '?') : '', path = String(i.file_path ?? '');
      calls.push(cmd ? `kiln ${cmd}` : b.name ?? '?');
      let body = 0;
      if (b.name === 'Write') { file1(path, String(i.content ?? '')); body = String(i.content ?? '').length; }
      else if (b.name === 'Edit') { edit(path, String(i.old_string ?? ''), String(i.new_string ?? ''), !!i.replace_all); body = String(i.old_string ?? '').length + String(i.new_string ?? '').length; }
      for (const f of Array.isArray(i.files) ? i.files as Record<string, unknown>[] : []) { file1(String(f.path ?? ''), String(f.content ?? '')); body += String(f.content ?? '').length; }
      for (const f of Array.isArray(i.edits) ? i.edits as Record<string, unknown>[] : []) { edit(String(f.path ?? ''), String(f.old ?? ''), String(f.new ?? '')); body += String(f.old ?? '').length + String(f.new ?? '').length; }
      put('calls', Math.max(40, JSON.stringify(i).length - body));
      catOf.set(b.id!, cmd ? (cmd === 'guide' ? 'guide' : `answer ${cmd}`) : b.name === 'Read' ? (/SPEC\.md$/.test(path) ? 'spec' : /FEEDBACK\.md$/.test(path) ? 'feedback' : 'read back') : `answer ${b.name}`);
      pathOf.set(b.id!, path);
    }
    const madeChars = made.reduce((n, x) => n + x.chars, 0);
    for (const x of made) x.piece.outTokens = madeChars ? (rest * x.chars) / madeChars : 0;
    const own = made.map((x) => x.piece);
    if (thinking || !madeChars) own.unshift({ cat: 'thinking', tokens: 0, inUsd: 0, outTokens: madeChars ? thinking : r.output, outUsd: 0, req: at });
    for (const x of own) x.outUsd = (x.outTokens * p.output) / 1e6;
    // The answers to it.
    const got: { piece: Piece; chars: number }[] = [];
    let failedAfter = false, syntaxAfter = false, size = 0;
    for (const a of after.get(r.id) ?? []) {
      const say = textOf(a.content), cat = catOf.get(a.tool_use_id!) ?? 'answer ?', n = say.length + pictures(a.content) * 6000;
      const lines = say.split('\n').map((l) => l.replace(/^\s*\d+[\t→]/, '').trim()).filter((l) => l.length >= 20);
      const size1 = Math.max(1, say.length), seen = (s: Set<string>): number => Math.min(1, lines.filter((l) => s.has(l)).reduce((x, l) => x + l.length + 1, 0) / size1);
      got.push({ piece: { cat, tokens: 0, inUsd: 0, outTokens: 0, outUsd: 0, req: at, dup: seen(context), dupSeries: seen(held.lines) }, chars: n });
      for (const l of lines) { context.add(l); held.lines.add(l); }
      if (cat === 'read back' && !a.is_error) {
        const k = key(pathOf.get(a.tool_use_id!)!), whole = say.split('\n').map((l) => l.replace(/^\s*\d+[\t→]/, '')).join('\n');
        if (held.files.get(k) === undefined) held.files.set(k, /^\s*1[\t→]/.test(say) ? whole : undefined);
      }
      if (a.is_error || (/^(answer|guide)/.test(cat) && kilnFailed(say))) failedAfter = true;
      if (/^(?:(?:test |check )?\S+\.\w+ )?E K\d+ /m.test(say)) syntaxAfter = true;
      size += n;
    }
    reqs.push({ usd: (r.input * p.input + r.write5m * p.input * 1.25 + r.write1h * p.input * 2 + r.read * p.read + r.output * p.output) / 1e6, seconds: ((firstOf.get(r.id) ?? 0) + r.output * msPerToken) / 1000, calls, failedAfter, syntaxAfter, shortAfter: !failedAfter && size <= 160 && calls.length > 0, lookups: calls.length > 0 && calls.every((x) => x === 'Read' || x === 'Glob' || x === 'kiln guide'), reread: (r.read * p.read) / 1e6, after: read });
    // What the next request will have just read: the worst answer among this one's.
    if (calls.some((x) => /^(Write|Edit|kiln (apply|new))$/.test(x))) wrote = true;
    const says = (after.get(r.id) ?? []).map((a) => cause(catOf.get(a.tool_use_id!) ?? '', textOf(a.content), !!a.is_error));
    read = CAUSES.find((x) => says.includes(x)) ?? 'other';
    if (!wrote) read = 'before the first file';
    pending = { made: own, got };
  });
  if (pending) pieces.push(...pending.made); // the last answer is never read again
  // Repair: from a failed answer until the same call passes; at the least the one request after an E K error.
  const repair: [number, number] = [0, 0], repairSeconds: [number, number] = [0, 0], merge: [number, number] = [0, 0], mergeSeconds: [number, number] = [0, 0];
  const broken = new Set<string>();
  reqs.forEach((q, i) => {
    if (broken.size) { repair[0] += q.usd; repairSeconds[0] += q.seconds; }
    if (i && reqs[i - 1].syntaxAfter) { repair[1] += q.usd; repairSeconds[1] += q.seconds; }
    for (const k of q.calls) if (q.failedAfter) broken.add(k); else broken.delete(k);
    const wait = (firstOf.get(rs[i].id) ?? 0) / 1000;
    const joined = i > 0 && q.lookups && reqs[i - 1].lookups;
    if (i && (reqs[i - 1].shortAfter || joined)) { merge[0] += q.reread; mergeSeconds[0] += wait; }
    if (joined) { merge[1] += q.reread; mergeSeconds[1] += wait; }
  });
  const sum = (f: (r: typeof rs[number]) => number): number => rs.reduce((n, r) => n + f(r), 0);
  const thinkingAll = [...thinkingOf.values()].reduce((a, b) => a + b, 0);
  return {
    file, usd: pieces.reduce((n, x) => n + x.inUsd + x.outUsd, 0), billed: c.usd, seconds: c.seconds, pieces, reqs, resets, rewrittenUsd, ttlUsd,
    time: { firstToken: firstMs / 1000, thinking: (thinkingAll * msPerToken) / 1000, writing: ((outAll - thinkingAll) * msPerToken) / 1000, tools: c.toolSeconds, harness: Math.max(0, c.seconds - c.modelSeconds - c.toolSeconds) },
    tokens: { fresh: sum((r) => r.input), write: sum((r) => r.write5m + r.write1h), read: sum((r) => r.read), output: sum((r) => r.output), thinking: thinkingAll },
    charsPerToken: answerTokens ? chars / answerTokens : 0, repair, repairSeconds, merge, mergeSeconds, failures: c.failures,
  };
}

const CAUSES = ['solve found nothing', 'an expect failed', 'an error (E K)', 'the harness refused', 'run: numbers over time', 'look: a picture or map', 'solve, solved', 'apply, check, test, done: passed', 'guide or a file read'];
/** The kind of answer a request thought about. */
export function cause(cat: string, say: string, error: boolean): string {
  const at = cat.replace(/^answer /, '');
  if (at === 'solve') return /^ok solved/m.test(say) ? 'solve, solved' : 'solve found nothing';
  if (/^\s*(?:\S+\.\w+ )?FAIL /m.test(say)) return 'an expect failed';
  if (/^(?:(?:test |check )?\S+\.\w+ )?E K\d+ /m.test(say)) return 'an error (E K)';
  if (error) return 'the harness refused';
  return at === 'run' ? 'run: numbers over time' : at === 'look' ? 'look: a picture or map' : /^(guide|spec|feedback|read back|schema|more|Glob|map)$/.test(at) ? 'guide or a file read' : 'apply, check, test, done: passed';
}

/** Thinking by the answer it came right after: requests, tokens, and dollars (said once, then read again). */
export function thinkingBy(rs: Round[]): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const r of rs) {
    for (const q of r.reqs) (out[q.after] ??= [0, 0, 0])[0]++;
    for (const x of r.pieces) if (x.cat === 'thinking') { const o = out[r.reqs[x.req].after]; o[1] += x.outTokens; o[2] += x.outUsd + x.inUsd; }
  }
  return out;
}

/** The rounds of one series, in order. */
export function series(files: string[]): Round[] { const held = newHeld(); return files.map((f) => round(f, readFileSync(f, 'utf8'), held)); }

/** Dollars of a round by kind: what the model wrote, and what it was given to read (first time and every time again). */
export function byKind(rs: Round[]): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string, v: number): void => { out[k] = (out[k] ?? 0) + v; };
  for (const r of rs) for (const x of r.pieces) {
    if (x.outUsd) add(`out: ${x.cat}`, x.outUsd);
    if (x.inUsd) add(x.outTokens ? (x.cat === 'thinking' ? 'in: its own thinking again' : 'in: its own writing again') : `in: ${x.cat.startsWith('answer') ? 'engine answers' : x.cat}`, x.inUsd);
  }
  return out;
}

/** Each way of saving: the most and the least the record holds, in dollars, output tokens left out where there are none. */
export function ways(rs: Round[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const add = (k: string, a: number, b: number): void => { out[k] = [(out[k]?.[0] ?? 0) + a, (out[k]?.[1] ?? 0) + b]; };
  rs.forEach((r, i) => {
    for (const x of r.pieces) {
      const usd = x.inUsd + x.outUsd;
      if (x.cat === 'rewrite') add('changed parts only', usd * x.same![0], usd * x.same![1]);
      if (x.cat === 'first write') add('template', usd, 0);
      if (x.cat === 'guide') add('guide', usd, usd * x.dup!);
      if (x.cat.startsWith('answer')) add('engine answers', usd, usd * x.dup!);
      if (i && /^(guide|spec|read back)$/.test(x.cat)) add('reading again in fix rounds', usd, usd * x.dupSeries!);
    }
    add('no failures', ...r.repair);
    add('calls joined', ...r.merge);
    add('cache', r.rewrittenUsd + r.ttlUsd, r.rewrittenUsd);
  });
  return out;
}

const mid = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), h = s.length >> 1; return s.length ? (s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2) : 0; };

const MAIN: Record<string, RegExp> = { S1: /\/v12\/S1-/, S4: /\/v12\/S4-/, S2: /\/(v13-s2-2026-12-17|s2-templates-2026-12-21)\/S2-/ };
const OTHER: Record<string, RegExp> = { 'S1 v1': /\/v1\/S1-/, 'S4 v1': /\/v1\/S4-/, 'S2 v1': /\/v1\/S2-/, 'S2 v12': /\/v12\/S2-/, void: /\/(v1-void|v13-s2-2026-12-17-void)\/S/ };

function show(name: string, all: Round[][]): void {
  const usd = (v: number): string => `$${v.toFixed(3)}`, pc = (v: number, of: number): string => `${Math.round((100 * v) / Math.max(1e-9, of))}%`;
  for (const [unit, sets] of [['round 0', all.map((s) => s.filter((r) => /build-0/.test(r.file)))], ['series', all]] as const) {
    const cost1 = (s: Round[]): number => s.reduce((n, r) => n + r.usd, 0), worst = sets.reduce((a, b) => (cost1(b) > cost1(a) ? b : a));
    const m = mid(sets.map(cost1)), w = cost1(worst);
    const line = (k: string, f: (s: Round[]) => number, say: (v: number) => string, whole: (s: Round[]) => number): void => { const v = mid(sets.map(f)); console.log(`  ${k.padEnd(30)} ${say(v).padStart(10)} ${pc(v, mid(sets.map(whole))).padStart(5)}   worst ${say(f(worst)).padStart(10)} ${pc(f(worst), whole(worst)).padStart(5)}`); };
    console.log(`\n${name}, ${unit}: ${sets.length} runs, median ${usd(m)}, worst ${usd(w)} (shares of the median; medians do not add up)`);
    const kinds = [...new Set(sets.flatMap((s) => Object.keys(byKind(s))))].sort((a, b) => mid(sets.map((s) => byKind(s)[b] ?? 0)) - mid(sets.map((s) => byKind(s)[a] ?? 0)));
    for (const k of kinds) line(k, (s) => byKind(s)[k] ?? 0, usd, cost1);
    const tok = (k: keyof Round['tokens']) => (s: Round[]): number => s.reduce((n, r) => n + r.tokens[k], 0);
    const allIn = (s: Round[]): number => tok('fresh')(s) + tok('write')(s) + tok('read')(s), n = (v: number): string => Math.round(v).toLocaleString('en-US');
    for (const k of ['fresh', 'write', 'read'] as const) line(`tokens in, ${k}`, tok(k), n, allIn);
    for (const k of ['output', 'thinking'] as const) line(`tokens out${k === 'thinking' ? ', thinking' : ''}`, tok(k), n, tok('output'));
    const time = (s: Round[]): number => s.reduce((a, r) => a + r.seconds, 0), sec = (v: number): string => `${v.toFixed(1)}s`;
    line('time', time, sec, time);
    for (const k of ['firstToken', 'thinking', 'writing', 'tools', 'harness'] as const) line(`  ${k}`, (s) => s.reduce((a, r) => a + r.time[k], 0), sec, time);
    line('requests', (s) => s.reduce((a, r) => a + r.reqs.length, 0), n, (s) => s.reduce((a, r) => a + r.reqs.length, 0));
    line('failed calls', (s) => s.reduce((a, r) => a + r.failures, 0), n, (s) => s.reduce((a, r) => a + r.reqs.length, 0));
    console.log('  thinking by the answer just read: all runs of this row together');
    const t = thinkingBy(sets.flat()), whole = Object.values(t).reduce((x, v) => x + v[2], 0), spent = sets.reduce((x, r) => x + cost1(r), 0);
    for (const [k, [q, tk, d]] of Object.entries(t).sort((a, b) => b[1][2] - a[1][2])) console.log(`    ${k.padEnd(34)} ${String(q).padStart(4)} requests ${n(tk).padStart(8)} tokens, ${n(tk / q).padStart(6)} each, ${usd(d)} (${pc(d, whole)} of thinking, ${pc(d, spent)} of all)`);
    console.log('  ways of saving: the most and the least the records hold');
    const names = [...new Set(sets.flatMap((s) => Object.keys(ways(s))))].sort((a, b) => mid(sets.map((s) => ways(s)[b]?.[1] ?? 0)) - mid(sets.map((s) => ways(s)[a]?.[1] ?? 0)));
    for (const k of names) {
      const hi = sets.map((s) => ways(s)[k]?.[0] ?? 0), lo = sets.map((s) => ways(s)[k]?.[1] ?? 0);
      console.log(`    ${k.padEnd(28)} in ${hi.filter((v) => v > 0).length}/${sets.length} (least > 0 in ${lo.filter((v) => v > 0).length}), median ${usd(mid(lo))} to ${usd(mid(hi))} (${pc(mid(lo), m)} to ${pc(mid(hi), m)})`);
    }
    for (const [k, f] of [['no failures', (r: Round) => r.repairSeconds], ['calls joined', (r: Round) => r.mergeSeconds]] as const) console.log(`    ${k}, seconds: median ${mid(sets.map((s) => s.reduce((a, r) => a + f(r)[1], 0))).toFixed(1)} to ${mid(sets.map((s) => s.reduce((a, r) => a + f(r)[0], 0))).toFixed(1)}`);
  }
}

if (process.argv[1] && basename(process.argv[1]) === 'makecost.ts') {
  const args = process.argv.slice(2), given = args.includes('--log') ? args.slice(args.indexOf('--log') + 1).filter((a) => !a.startsWith('--')) : [];
  const files = given.length ? given : execFileSync('git', ['ls-files', 'proof/ttvg/**/build-*.jsonl'], { encoding: 'utf8' }).split('\n').filter((f) => /-kiln-\d+\//.test(f) && !f.includes('ratelimit')).sort();
  const groups = new Map<string, string[]>();
  for (const f of files) groups.set(dirname(f), [...(groups.get(dirname(f)) ?? []), f]);
  const done = [...groups.values()].map((g) => series(g));
  if (args.includes('--json')) console.log(JSON.stringify(done.map((s) => s.map((r) => ({ ...r, pieces: undefined, reqs: undefined, kinds: byKind([r]), ways: ways([r]) }))), null, 1));
  else {
    if (args.includes('--runs') || given.length) for (const s of done) for (const r of s) console.log(`${r.file}: $${r.usd.toFixed(4)} counted, $${r.billed.toFixed(4)} billed${Math.abs(r.usd - r.billed) > 0.01 * r.billed ? '  OFF BY MORE THAN 1%' : ''}, start ${Math.round(r.pieces[0]?.tokens ?? 0)}, ${r.charsPerToken.toFixed(2)} chars a token in answers, ${r.resets} shrinks`);
    if (given.length) show('given', done);
    else for (const [k, re] of Object.entries({ ...MAIN, ...(args.includes('--runs') ? OTHER : {}) })) { const s = done.filter((g) => re.test(`/${g[0].file}`)); if (s.length) show(k, s); }
  }
}
