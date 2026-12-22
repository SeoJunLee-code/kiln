// Screen judging through the Message Batches API: the same packets and the same blinding as
// scripts/judgewith.ts, sent all at once for half the price, answered within a day. For judging
// that nobody waits on (a whole archive of runs), not for a single game.
//
//   node scripts/batch/judgebatch.ts requests OUT [--model ID]   OUT/batch-requests.jsonl, nothing sent
//   node scripts/batch/judgebatch.ts submit OUT [--model ID] [--max-usd 8] [--max-packets 150] [--spec NAME]
//       send them; the batch id goes to OUT/batch.json. First prints the worst cost (every input
//       token written to the cache at 1.25x, every reply as long as max_tokens, at batch price)
//       and refuses, sending nothing, when it is over --max-usd or there are more packets than
//       --max-packets: the key's month is $100 (docs/APIKEY-2026-12-18.ko.md).
//   node scripts/batch/judgebatch.ts collect OUT [--wait] [--again [--max-usd 8]] [--ledger FILE | --no-ledger]
//       once it has ended: answer.json in each packet, the tokens and the price in OUT/usage.json,
//       and one line in bench/agent-runs.jsonl (scripts/ledger.ts). An answer without its JSON (cut at
//       max_tokens, refused, failed) is void: --again sends those packets once more as a second
//       batch (OUT/batch-again.json) when what was spent plus its worst cost is within --max-usd,
//       and collects it (use --wait). Never a third time: void again, there is no verdict.
//   node scripts/batch/judgebatch.ts answer PACKET_DIR           print that packet's JSON object
//
// OUT is a folder of packets (scripts/autojudge.ts --packets OUT). After collect,
//   node scripts/autojudge.ts ARCHIVE --judge OUT --with "node scripts/batch/judgebatch.ts answer"
// records the answers as any judge command would.
//
// The words the packets of one spec share (the instructions and the checks) go first, in the
// system prompt, marked for the prompt cache, and the pictures after them: every packet of a
// spec then starts with the same bytes, and the batch can read them from the cache instead of
// paying for them again. submit and collect need the SDK, installed once:
//   npm ci --prefix scripts/batch
// and a key (ANTHROPIC_API_KEY, or a profile from `ant auth login`). requests and answer need neither.
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blind, readPacket } from '../judgewith.ts';
import type { Block } from '../judgewith.ts';
import { priceOf } from '../agentcost.ts';
import { errorVoid, packetAnswer, stopVoid } from '../answers.ts';
import type { Void } from '../answers.ts';
import { LEDGER } from '../ledger.ts';
import type { Run } from '../ledger.ts';

/** Judging quality is the point, so Opus; Sonnet only after both answered the same packets. */
export const MODEL = 'claude-opus-5-5';
/** Opus 5.5 thinks always; effort is the one control (its default is medium too, said here so it is seen). */
export const EFFORT = 'medium';
/** Thinking counts against it, so a judge that thinks long needs the room: a reply cut here is a void answer. It also sets the worst cost. */
export const MAX_TOKENS = 8000;
export const MAX_USD = 8, MAX_PACKETS = 150;

/** A packet folder's name as a batch request id: letters, digits, _ and -, at most 64. */
export const idOf = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);

/** One packet as one request: what all packets of a spec share in the system prompt, its pictures in the message. */
export function request(dir: string, model = MODEL, read: (f: string) => Buffer = readFileSync): { custom_id: string; params: Record<string, unknown> } {
  const raw = readPacket(read(join(dir, 'PACKET.md')).toString('utf8')), p = blind(raw);
  const content: Block[] = [];
  p.pictures.forEach((x, i) => {
    content.push({ type: 'text', text: `${x.file}: ${x.what}` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: read(join(dir, raw.pictures[i].file)).toString('base64') } });
  });
  content.push({ type: 'text', text: 'Judge the checks in the instructions from these pictures.' });
  return {
    custom_id: idOf(dir.split(/[\\/]/).filter(Boolean).at(-1) ?? 'packet'),
    params: {
      model, max_tokens: MAX_TOKENS, output_config: { effort: EFFORT },
      system: [{ type: 'text', text: `${p.intro}\n\n${p.checks}`, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }],
    },
  };
}

/** A PNG's width and height from its header, or undefined. */
export function pngSize(b: Buffer): { w: number; h: number } | undefined {
  return b.length >= 24 && b.readUInt32BE(12) === 0x49484452 ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : undefined;
}

/**
 * Image tokens, from above: about w*h/750 after the API shrinks the picture so its long side is
 * at most 2576 (the high-resolution limit of the newer models), at most 4784. A picture whose
 * size cannot be read counts as the most.
 */
export function imageTokens(b: Buffer): number {
  const s = pngSize(b);
  if (!s) return 4784;
  const k = Math.min(1, 2576 / Math.max(s.w, s.h, 1));
  return Math.min(4784, Math.ceil((s.w * k) * (s.h * k) / 750));
}

/** The most one request can cost at batch price: text at a token per 3 characters, everything written to the cache, the reply at max_tokens. */
export function worstUsd(req: { params: Record<string, unknown> }): number {
  const p = priceOf(String(req.params.model));
  if (!p) return Infinity;
  let input = 0;
  const walk = (b: any): void => {
    if (b?.type === 'text') input += Math.ceil(b.text.length / 3);
    else if (b?.type === 'image') input += imageTokens(Buffer.from(b.source.data, 'base64'));
  };
  (req.params.system as unknown[]).forEach(walk);
  for (const m of req.params.messages as { content: unknown[] }[]) m.content.forEach(walk);
  return 0.5 * (input * p.input * 1.25 + Number(req.params.max_tokens) * p.output) / 1e6;
}

/** One ledger line for a collected batch: what it cost, so the month's total can be kept. */
export function ledgerRun(meta: { id: string; model: string; spec?: string }, u: { usd: number; requests: number; errored: number; void?: number; input: number; output: number; read: number; written: number }, date = new Date().toISOString().slice(0, 10)): Run {
  return {
    date, spec: meta.spec ?? '?', setup: 'judge-batch', engine: '?', model: meta.model, effort: EFFORT,
    usd: u.usd, turns: u.requests, output: u.output, seconds: null, failures: u.void ?? u.errored, done: null, judge: null,
    source: 'judgebatch', note: `${meta.id}: input ${u.input}, cache read ${u.read}, cache written ${u.written}, output ${u.output}`,
  };
}

/** The packet folders under OUT. */
export const packets = (out: string): string[] => readdirSync(out).map((d) => join(out, d)).filter((d) => existsSync(join(d, 'PACKET.md'))).sort();

/** The answers of a reply as one JSON object, or `{}`. */
export const firstJson = (reply: string): string => JSON.stringify(packetAnswer(reply) ?? {});

/** Why one batch result is no answer, or undefined. A reply cut after its JSON (which comes first) has answered. */
export function resultVoid(r: { type: string; error?: any; message?: { stop_reason?: string | null } }, reply: string): Void | undefined {
  if (r.type !== 'succeeded') return errorVoid(undefined, JSON.stringify(r.error ?? ''));
  const stop = stopVoid(r.message?.stop_reason);
  return stop !== 'refused' && packetAnswer(reply) ? undefined : stop ?? 'no json';
}

/** What a request cost at batch price (half of the list price), from its usage. */
export function batchUsd(model: string, u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }): number {
  const p = priceOf(model);
  if (!p) return 0;
  return 0.5 * ((u.input_tokens ?? 0) * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * 1.25 + (u.cache_read_input_tokens ?? 0) * p.read + (u.output_tokens ?? 0) * p.output) / 1e6;
}

/**
 * The client's options: a key that is not scoped to a workspace needs the workspace named on
 * every request (the API answers 400 otherwise), so ANTHROPIC_WORKSPACE_ID, when set, goes in
 * the anthropic-workspace-id header. scripts/agenteval.ts uses the same.
 */
export function clientOptions(env: Record<string, string | undefined> = process.env): { defaultHeaders?: Record<string, string> } {
  const id = env.ANTHROPIC_WORKSPACE_ID?.trim();
  return id ? { defaultHeaders: { 'anthropic-workspace-id': id } } : {};
}

async function sdk(): Promise<any> {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic(clientOptions());
  } catch (e) {
    throw new Error(`E K001 the SDK is not installed here (hint: npm ci --prefix scripts/batch): ${(e as Error).message.split('\n')[0]}`);
  }
}

export async function main(argv: string[], log: (s: string) => void = console.log, client: () => Promise<any> = sdk): Promise<number> {
  const flag = (k: string): string | undefined => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const [what, target] = argv;
  if (!target) { log('E K002 usage: judgebatch.ts requests|submit|collect OUT, or answer PACKET_DIR'); return 2; }
  const out = resolve(target), model = flag('--model') ?? MODEL;
  if (what === 'answer') {
    const f = join(out, 'answer.json');
    const a = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as { reply?: string; void?: Void } : {};
    log(a.void ? JSON.stringify({ void: a.void }) : firstJson(a.reply ?? ''));
    return 0;
  }
  if (what === 'requests' || what === 'submit') {
    const reqs = packets(out).map((d) => request(d, model));
    if (!reqs.length) { log(`E K001 no packets (folders with PACKET.md) in ${out}`); return 2; }
    if (new Set(reqs.map((r) => r.custom_id)).size !== reqs.length) { log('E K002 two packet folders give the same request id'); return 2; }
    writeFileSync(join(out, 'batch-requests.jsonl'), reqs.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const worst = reqs.reduce((n, r) => n + worstUsd(r), 0);
    const maxUsd = Number(flag('--max-usd') ?? MAX_USD), maxPackets = Number(flag('--max-packets') ?? MAX_PACKETS);
    log(`${reqs.length} packets, ${model}: at most $${worst.toFixed(2)} at batch price (limit $${maxUsd}, ${maxPackets} packets)`);
    if (what === 'requests') { log(`wrote ${reqs.length} requests to ${join(out, 'batch-requests.jsonl')} (nothing sent)`); return 0; }
    if (reqs.length > maxPackets) { log(`E K004 ${reqs.length} packets is more than --max-packets ${maxPackets}: nothing sent`); return 2; }
    if (!(worst <= maxUsd)) { log(`E K004 at most $${worst.toFixed(2)} is over --max-usd ${maxUsd}: nothing sent (hint: fewer packets, or a higher --max-usd if the month has room)`); return 2; }
    const batch = await (await client()).messages.batches.create({ requests: reqs });
    writeFileSync(join(out, 'batch.json'), JSON.stringify({ id: batch.id, model, ...(flag('--spec') ? { spec: flag('--spec') } : {}), worstUsd: worst, packets: reqs.map((r) => r.custom_id), created: batch.created_at }, null, 2) + '\n');
    log(`submitted ${reqs.length} requests as ${batch.id}; collect with: node scripts/batch/judgebatch.ts collect ${target}`);
    return 0;
  }
  if (what === 'collect') {
    type Meta = { id: string; model: string; spec?: string };
    const api = await client(), again = join(out, 'batch-again.json'), dirs = new Map(packets(out).map((d) => [idOf(d.split(/[\\/]/).filter(Boolean).at(-1)!), d]));
    const all = { usd: 0, requests: 0, errored: 0, void: 0, input: 0, output: 0, read: 0, written: 0 };
    /** One batch's answers into the packets; the packets without an answer, or undefined while it runs. */
    const receive = async (meta: Meta, attempt: 1 | 2): Promise<string[] | undefined> => {
      let batch = await api.messages.batches.retrieve(meta.id);
      while (batch.processing_status !== 'ended' && argv.includes('--wait')) {
        await new Promise((r) => setTimeout(r, 60_000));
        batch = await api.messages.batches.retrieve(meta.id);
      }
      if (batch.processing_status !== 'ended') { log(`${meta.id} is ${batch.processing_status}: ${JSON.stringify(batch.request_counts)} (--wait to wait for it)`); return undefined; }
      const u = { usd: 0, requests: 0, errored: 0, void: 0, input: 0, output: 0, read: 0, written: 0 }, voids: string[] = [];
      for await (const r of await api.messages.batches.results(meta.id)) {
        const dir = dirs.get(r.custom_id);
        if (!dir) continue;
        const ok = r.result.type === 'succeeded';
        const reply = ok ? r.result.message.content.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('') : '';
        const cost = ok ? batchUsd(meta.model, r.result.message.usage) : 0, none = resultVoid(r.result, reply);
        u.usd += cost; u.requests++;
        if (ok) {
          const m = r.result.message.usage;
          u.input += m.input_tokens ?? 0; u.output += m.output_tokens ?? 0; u.read += m.cache_read_input_tokens ?? 0; u.written += m.cache_creation_input_tokens ?? 0;
        } else u.errored++;
        if (none) { u.void++; voids.push(dir); log(`${r.custom_id}: ${attempt === 2 ? 'no verdict' : 'no answer'} (${none})`); }
        writeFileSync(join(dir, 'answer.json'), JSON.stringify({ model: meta.model, usd: cost, batch: meta.id, attempt, valid: !none, ...(none ? { void: none } : {}), ...(ok ? { stop_reason: r.result.message.stop_reason ?? null } : { error: r.result.type }), reply }, null, 2) + '\n');
      }
      for (const k of Object.keys(all) as (keyof typeof all)[]) all[k] += u[k];
      if (!argv.includes('--no-ledger')) appendFileSync(flag('--ledger') ?? LEDGER, JSON.stringify(ledgerRun(meta, u)) + '\n');
      log(`collected ${u.requests} answers (${u.errored} failed, ${u.void} void) from ${meta.id}, $${u.usd.toFixed(4)} at batch price; tokens in ${u.input}, cache read ${u.read}, cache written ${u.written}, out ${u.output}`);
      return voids;
    };
    const meta = JSON.parse(readFileSync(join(out, 'batch.json'), 'utf8')) as Meta, voids = await receive(meta, 1);
    if (!voids) return 1;
    const usage = (left: number): void => writeFileSync(join(out, 'usage.json'), JSON.stringify({ batch: meta.id, model: meta.model, ...all, noVerdict: left }, null, 2) + '\n');
    usage(voids.length);
    if (voids.length && argv.includes('--again') && !existsSync(again)) {
      const reqs = voids.map((d) => request(d, meta.model)), worst = reqs.reduce((n, r) => n + worstUsd(r), 0), maxUsd = Number(flag('--max-usd') ?? MAX_USD);
      if (!(all.usd + worst <= maxUsd)) { log(`E K004 ${voids.length} void answers not asked again: $${all.usd.toFixed(2)} spent and at most $${worst.toFixed(2)} more is over --max-usd ${maxUsd}`); return 2; }
      const batch = await api.messages.batches.create({ requests: reqs });
      writeFileSync(again, JSON.stringify({ id: batch.id, model: meta.model, ...(meta.spec ? { spec: meta.spec } : {}), worstUsd: worst, packets: reqs.map((r) => r.custom_id), created: batch.created_at }, null, 2) + '\n');
      log(`${voids.length} void answers asked once more as ${batch.id}`);
    }
    if (!existsSync(again)) { if (voids.length) log(`${voids.length} packets have no answer (hint: collect ${target} --again --wait asks them once more)`); return 0; }
    const left = await receive(JSON.parse(readFileSync(again, 'utf8')) as Meta, 2);
    if (!left) return 1;
    usage(left.length);
    return 0;
  }
  log(`E K003 unknown '${what}' (hint: requests, submit, collect, answer)`);
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.log((e as Error).message); return 2; });
