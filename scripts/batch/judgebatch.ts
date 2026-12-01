// Screen judging through the Message Batches API: the same packets and the same blinding as
// scripts/judgewith.ts, sent all at once for half the price, answered within a day. For judging
// that nobody waits on (a whole archive of runs), not for a single game.
//
//   node scripts/batch/judgebatch.ts requests OUT [--model ID]   OUT/batch-requests.jsonl, nothing sent
//   node scripts/batch/judgebatch.ts submit OUT [--model ID]     send them; the batch id goes to OUT/batch.json
//   node scripts/batch/judgebatch.ts collect OUT [--wait]        once it has ended: answer.json in each packet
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
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blind, readPacket } from '../judgewith.ts';
import type { Block } from '../judgewith.ts';
import { priceOf } from '../agentcost.ts';

export const MODEL = 'claude-sonnet-5-5';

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
      model, max_tokens: 4000,
      system: [{ type: 'text', text: `${p.intro}\n\n${p.checks}`, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content }],
    },
  };
}

/** The packet folders under OUT. */
export const packets = (out: string): string[] => readdirSync(out).map((d) => join(out, d)).filter((d) => existsSync(join(d, 'PACKET.md'))).sort();

/** The first JSON object of a reply, or `{}`. */
export function firstJson(reply: string): string {
  const m = /\{[^{}]*\}/.exec(reply);
  try { return m ? JSON.stringify(JSON.parse(m[0])) : '{}'; } catch { return '{}'; }
}

/** What a request cost at batch price (half of the list price), from its usage. */
export function batchUsd(model: string, u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }): number {
  const p = priceOf(model);
  if (!p) return 0;
  return 0.5 * ((u.input_tokens ?? 0) * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * 1.25 + (u.cache_read_input_tokens ?? 0) * p.read + (u.output_tokens ?? 0) * p.output) / 1e6;
}

async function client(): Promise<any> {
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic();
  } catch (e) {
    throw new Error(`E K001 the SDK is not installed here (hint: npm ci --prefix scripts/batch): ${(e as Error).message.split('\n')[0]}`);
  }
}

export async function main(argv: string[], log: (s: string) => void = console.log): Promise<number> {
  const flag = (k: string): string | undefined => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const [what, target] = argv;
  if (!target) { log('E K002 usage: judgebatch.ts requests|submit|collect OUT, or answer PACKET_DIR'); return 2; }
  const out = resolve(target), model = flag('--model') ?? MODEL;
  if (what === 'answer') {
    const f = join(out, 'answer.json');
    log(existsSync(f) ? firstJson(JSON.parse(readFileSync(f, 'utf8')).reply ?? '') : '{}');
    return 0;
  }
  if (what === 'requests' || what === 'submit') {
    const reqs = packets(out).map((d) => request(d, model));
    if (!reqs.length) { log(`E K001 no packets (folders with PACKET.md) in ${out}`); return 2; }
    if (new Set(reqs.map((r) => r.custom_id)).size !== reqs.length) { log('E K002 two packet folders give the same request id'); return 2; }
    writeFileSync(join(out, 'batch-requests.jsonl'), reqs.map((r) => JSON.stringify(r)).join('\n') + '\n');
    if (what === 'requests') { log(`wrote ${reqs.length} requests to ${join(out, 'batch-requests.jsonl')} (nothing sent)`); return 0; }
    const batch = await (await client()).messages.batches.create({ requests: reqs });
    writeFileSync(join(out, 'batch.json'), JSON.stringify({ id: batch.id, model, packets: reqs.map((r) => r.custom_id), created: batch.created_at }, null, 2) + '\n');
    log(`submitted ${reqs.length} requests as ${batch.id}; collect with: node scripts/batch/judgebatch.ts collect ${target}`);
    return 0;
  }
  if (what === 'collect') {
    const meta = JSON.parse(readFileSync(join(out, 'batch.json'), 'utf8')) as { id: string; model: string };
    const api = await client();
    let batch = await api.messages.batches.retrieve(meta.id);
    while (batch.processing_status !== 'ended' && argv.includes('--wait')) {
      await new Promise((r) => setTimeout(r, 60_000));
      batch = await api.messages.batches.retrieve(meta.id);
    }
    if (batch.processing_status !== 'ended') { log(`${meta.id} is ${batch.processing_status}: ${JSON.stringify(batch.request_counts)} (--wait to wait for it)`); return 1; }
    const dirs = new Map(packets(out).map((d) => [idOf(d.split(/[\\/]/).filter(Boolean).at(-1)!), d]));
    let usd = 0, n = 0;
    for await (const r of await api.messages.batches.results(meta.id)) {
      const dir = dirs.get(r.custom_id);
      if (!dir) continue;
      const ok = r.result.type === 'succeeded';
      const reply = ok ? r.result.message.content.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('') : '';
      const cost = ok ? batchUsd(meta.model, r.result.message.usage) : 0;
      usd += cost; n++;
      writeFileSync(join(dir, 'answer.json'), JSON.stringify({ model: meta.model, usd: cost, batch: meta.id, reply, ...(ok ? {} : { error: r.result.type }) }, null, 2) + '\n');
    }
    log(`collected ${n} answers from ${meta.id}, $${usd.toFixed(4)} at batch price`);
    return 0;
  }
  log(`E K003 unknown '${what}' (hint: requests, submit, collect, answer)`);
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.log((e as Error).message); return 2; });
