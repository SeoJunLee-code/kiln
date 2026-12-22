// M2: a model reads what the reader could not, and writes it as `given` (../given.ts): cells of the
// table and, where no word fits, one short part. The engine checks and proves it; no model judges.
//   node lab/sentence-make/model/run.ts --dry                        what it would send and the most it can cost
//   node lab/sentence-make/model/run.ts --set 2 [--models A,B] [--max-usd 4] [--out DIR]    SPENDS MONEY
// Before every call the worst it can cost (the prompt uncached and every token of output used) is
// added to what is spent; past the cap, or past $0.05 for the one call, it is not made. After five
// calls it stops when they cost more than $0.05 on average or four of them broke the form.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { clientOptions } from '../../../scripts/batch/judgebatch.ts';
import { answerGiven } from '../answer.ts';
import { HOW, take } from '../given.ts';
import type { Given } from '../given.ts';
import { make, unreadLines } from '../make.ts';

/** Dollars a million tokens, from platform.claude.com/docs/en/about-claude/pricing, read 2026-12-22. */
export const PRICE: Record<string, { input: number; write: number; read: number; output: number }> = {
  'claude-opus-5-6': { input: 4, write: 5, read: 0.2, output: 20 },
  'claude-sonnet-5-6': { input: 2, write: 2.5, read: 0.1, output: 10 },
};
export const CALL_USD = 0.05, TOTAL_USD = 4, PILOT = 5, MOST_TOKENS = 1500;

/** The same for every sentence, so it is cached. Its one example is made for this file and is in no set. */
export const SYSTEM = `You turn one sentence about a small 2D game into rules for an engine. Another reader without a model has already read what it could; you are given its table and the words it did not understand. Answer with one JSON object and nothing else, as short as it can be: only what is missing or wrong.

${HOW}

The keys: arrows (left right up down) move whoever has who: 1; space shoots, when there is a rule with key shoot. The field is 24 x 14 cells, y grows down. Every rule must be able to happen, and the game must be able to be won and lost: where the sentence does not say how, choose. Do not explain. Use code only for what the words cannot say; positions and sizes in code are k.fx(cells), and State stays in components. With code that decides the end, give win and lose inputs.

Example. Sentence: "an owl drops pebbles on mice that run along the ground, 12 mice before dawn" (its table so far had: touch t1 t2 > lose)
{"drop":["touch t1 t2"],"read":["owl","drops pebbles on","mice","run along the ground","12 mice","dawn"],"things":[{"id":"owl","at":"owl","who":1,"move":"keys-x"},{"id":"shot","at":"pebbles","n":"many","move":"down"},{"id":"mice","at":"mice","n":"many","move":"across"}],"counts":[{"id":"score","start":0}],"rules":[{"when":["key","shoot"],"do":[["make","shot"]]},{"when":["touch","shot","mice"],"do":[["gone","mice"],["gone","shot"],["add","score",1]]},{"when":["count","score",">=",12],"do":[["win"]]},{"when":["after",60],"do":[["lose"]]}]}`;

export const ask = (sentence: string): string => {
  const m = make(sentence), t = m.table;
  return `Sentence: ${JSON.stringify(sentence)}\nTable so far: ${m.game ? JSON.stringify({ things: t.things.map(({ id, n, who, move }) => ({ id, n, who, move })), place: t.place.map(({ form, of, n }) => ({ form, of, n })), counts: t.counts, rules: t.rules.map((r) => ({ when: r.when, if: r.if, do: r.do })) }) : 'nothing (write the whole game)'}\nNot understood: ${t.unread.length ? unreadLines(t).map((l) => /"(.*)"/.exec(l)?.[1]).join(', ') : 'nothing'}`;
};
export const request = (model: string, sentence: string): Record<string, unknown> => {
  const system = [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], messages = [{ role: 'user', content: ask(sentence) }];
  return { model, max_tokens: most(model, SYSTEM.length + messages[0].content.length), system, output_config: { effort: 'low' }, messages };
};
/** Tokens at the most: half as many as characters for the English of the prompt, and never fewer than one a character of Korean would need. */
const tokens = (chars: number): number => Math.ceil(chars / 2);
/** As much output as the one call may have and still cost no more than CALL_USD with nothing of the prompt cached. */
export const most = (model: string, chars: number): number => Math.max(0, Math.min(MOST_TOKENS, Math.floor((CALL_USD - (tokens(chars) * PRICE[model].write) / 1e6) / (PRICE[model].output / 1e6))));
export const worst = (model: string, r: Record<string, unknown>): number => (tokens(SYSTEM.length + (r.messages as { content: string }[])[0].content.length) * PRICE[model].write + (r.max_tokens as number) * PRICE[model].output) / 1e6;

interface Usage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
export const usd = (model: string, u: Usage): number => { const p = PRICE[model]; return ((u.input_tokens ?? 0) * p.input + (u.cache_creation_input_tokens ?? 0) * p.write + (u.cache_read_input_tokens ?? 0) * p.read + (u.output_tokens ?? 0) * p.output) / 1e6; };
/** What a stream comes to: its text, when the first and the last of it came (ms from the request), what it used. */
export interface Reply { text: string; first: number; last: number; usage: Usage; stop: string | null }
export type Send = (r: Record<string, unknown>) => Promise<Reply>;

export async function sdk(): Promise<Send> {
  const req = createRequire(new URL('../../../scripts/batch/package.json', import.meta.url)), mod = await import(pathToFileURL(req.resolve('@anthropic-ai/sdk')).href), client = new mod.default({ ...clientOptions(), maxRetries: 0 });
  return async (r) => {
    const t0 = performance.now(), stream = client.messages.stream(r);
    let first = 0;
    for await (const e of stream) if (!first && e.type === 'content_block_delta' && e.delta.type === 'text_delta') first = performance.now() - t0;
    const m = await stream.finalMessage();
    return { text: m.content.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join(''), first, last: performance.now() - t0, usage: m.usage, stop: m.stop_reason };
  };
}
/** The object in a reply, with or without a fence around it. */
export function givenOf(text: string): Given | undefined { const a = text.indexOf('{'), b = text.lastIndexOf('}'); if (a < 0 || b < a) return undefined; try { return JSON.parse(text.slice(a, b + 1)) as Given; } catch { return undefined; } }

export interface Row { n: number; s: string; model: string; form: boolean; proved: boolean; first: number; last: number; proof: number; total: number; in5: boolean; usd: number; output: number; stop: string | null; says: string }
export async function run(list: string[], models: string[], send: Send, o: { max: number; out: string; log?: (s: string) => void }): Promise<{ rows: Row[]; spent: number; stopped?: string }> {
  const rows: Row[] = [], log = o.log ?? console.log; let spent = 0, stopped: string | undefined;
  mkdirSync(o.out, { recursive: true });
  for (let i = 0; i < list.length && !stopped; i++) for (const model of models) {
    const r = request(model, list[i]), w = worst(model, r);
    if (w > CALL_USD + 1e-9 || (r.max_tokens as number) < 300) { stopped = `one call could cost $${w.toFixed(3)}, or has only ${r.max_tokens} tokens to answer in`; break; }
    if (spent + w > o.max) { stopped = `cap: $${spent.toFixed(3)} spent and $${w.toFixed(3)} at the most for the next, of $${o.max}`; break; }
    let a: Reply;
    // A call that failed may still have been billed: it counts as the most it could have cost.
    try { a = await send(r); } catch (e) { spent += w; rows.push({ n: i + 1, s: list[i], model, form: false, proved: false, first: 0, last: 0, proof: 0, total: 0, in5: false, usd: w, output: 0, stop: 'error', says: (e as Error).message.split('\n')[0] }); log(`${i + 1} ${model}: ${rows.at(-1)!.says}`); if (rows.length >= 3 && rows.slice(-3).every((q) => q.stop === 'error')) { stopped = 'three calls failed in a row'; break; } continue; }
    const cost = usd(model, a.usage), given = givenOf(a.text), dir = join(o.out, 'games', model, String(i + 1)); spent += cost;
    mkdirSync(join(o.out, 'replies', model), { recursive: true }); writeFileSync(join(o.out, 'replies', model, `${i + 1}.txt`), a.text);
    const wrong = given ? take(make(list[i]).table, given).errors : ['no JSON object in the reply'], t0 = performance.now(), p = wrong.length ? undefined : await answerGiven(list[i], given!, dir), proof = performance.now() - t0;
    if (p) writeFileSync(join(o.out, 'replies', model, `${i + 1}.answer.txt`), p.text);
    const row: Row = { n: i + 1, s: list[i], model, form: !wrong.length, proved: !!p?.dir && /^rules ok/m.test(p.text), first: a.first, last: a.last, proof, total: a.last + proof, in5: a.last + proof <= 5000, usd: cost, output: a.usage.output_tokens ?? 0, stop: a.stop, says: wrong.length ? wrong.slice(0, 3).join('; ') : p!.text.trim().split('\n').at(-1)! };
    rows.push(row); appendFileSync(join(o.out, 'rows.jsonl'), `${JSON.stringify(row)}\n`);
    log(`${row.n} ${model}: form ${row.form ? 'ok' : 'NO'}, ${row.proved ? 'proved' : 'not proved'}, first ${(row.first / 1000).toFixed(2)} s, last ${(row.last / 1000).toFixed(2)} s, proof ${(proof / 1000).toFixed(2)} s, ${row.output} tokens, $${cost.toFixed(4)}`);
    if (rows.length === PILOT) { const mean = spent / PILOT, broke = rows.filter((q) => !q.form).length; if (mean > CALL_USD || broke >= 4) { stopped = `after the first ${PILOT}: $${mean.toFixed(3)} a call, ${broke} broke the form`; break; } }
  }
  return { rows, spent, stopped };
}
export function table(rows: Row[]): string {
  const mid = (a: number[]): number => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0), f = (a: number[]): string => (a.length ? `${(mid(a) / 1000).toFixed(2)} / ${(Math.max(...a) / 1000).toFixed(2)}` : '-');
  const L = ['| model | calls | form ok | proved | proved within 5 s | first token s (middle / slowest) | last token s | proof s | all s | $ a call |', '|---|---:|---:|---:|---:|---|---|---|---|---:|'];
  for (const m of [...new Set(rows.map((r) => r.model))]) { const r = rows.filter((q) => q.model === m), ok = r.filter((q) => q.stop !== 'error'); L.push(`| ${m} | ${r.length} | ${r.filter((q) => q.form).length} | ${r.filter((q) => q.proved).length} | ${r.filter((q) => q.proved && q.in5).length} | ${f(ok.map((q) => q.first))} | ${f(ok.map((q) => q.last))} | ${f(ok.filter((q) => q.form).map((q) => q.proof))} | ${f(ok.map((q) => q.total))} | ${(r.reduce((a, q) => a + q.usd, 0) / r.length).toFixed(4)} |`); }
  return `${L.join('\n')}\n\nProved says the game does what its rules say. Whether they are the sentence's is counted by someone else, from the answer key.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
  const set = opt('--set') ?? '2', list = (JSON.parse(readFileSync(new URL(`../blind/${set}.json`, import.meta.url), 'utf8')) as { s: string }[]).map((x) => x.s), models = (opt('--models') ?? Object.keys(PRICE).join(',')).split(','), max = Math.min(TOTAL_USD, Number(opt('--max-usd') ?? TOTAL_USD)), out = resolve(opt('--out') ?? 'out');
  if (models.some((m) => !PRICE[m]) || !(max > 0)) { console.log(`fail models: ${Object.keys(PRICE).join(' ')}; --max-usd above 0`); process.exit(2); }
  const all = list.flatMap((s) => models.map((m) => ({ m, r: request(m, s) })));
  if (args.includes('--dry')) {
    const sum = all.reduce((a, x) => a + worst(x.m, x.r), 0);
    console.log(`${SYSTEM.length} characters of system prompt; first message:\n${(all[0].r.messages as { content: string }[])[0].content}\n`);
    for (const m of models) { const r = all.filter((x) => x.m === m).map((x) => x.r); console.log(`${m}: ${r.length} calls, max_tokens ${Math.min(...r.map((x) => x.max_tokens as number))} to ${Math.max(...r.map((x) => x.max_tokens as number))}, at the most $${Math.max(...r.map((x) => worst(m, x))).toFixed(4)} a call`); }
    console.log(`dry: at the most $${sum.toFixed(2)} for ${all.length} calls, stops before $${max}; nothing was sent`);
  } else {
    const { rows, spent, stopped } = await run(list, models, await sdk(), { max, out }), text = `${table(rows)}\n\nspent $${spent.toFixed(4)} of $${max}${stopped ? `; stopped: ${stopped}` : ''}`;
    writeFileSync(join(out, 'summary.md'), `${text}\n`); console.log(`\n${text}`);
    for (const m of models) { const r = rows.filter((q) => q.model === m); if (r.length) appendFileSync(join(out, 'ledger.jsonl'), `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), spec: `sentence-blind-${set}`, class: 'text-only', setup: 'sentence-given', model: m, effort: 'low', usd: +r.reduce((a, q) => a + q.usd, 0).toFixed(4), turns: r.length, output: r.reduce((a, q) => a + q.output, 0), seconds: Math.round(r.reduce((a, q) => a + q.total, 0) / 1000), failures: r.filter((q) => !q.proved).length, done: null, judge: null, note: `proved ${r.filter((q) => q.proved).length}/${r.length}${stopped ? `, stopped: ${stopped}` : ''}` })}\n`); }
  }
}
