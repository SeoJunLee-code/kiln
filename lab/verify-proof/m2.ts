// M2: a model writes a game and its promise from one request, gets an answer from the engine, and fixes it, at
// most three times. Two arms: `prove` gets the answer of this folder (cli.ts prove), `test` gets what an agent
// gets today (kiln check, kiln test). Both go on from the same first draft, so what differs is the answer alone.
//   node lab/verify-proof/m2.ts --dry [--pilot]                     what it would send and the most it can cost
//   node lab/verify-proof/m2.ts --pilot --seal-to KEY [--out DIR]   SPENDS MONEY: five calls, on requests that are not measured
//   node lab/verify-proof/m2.ts --problems N --seal-to KEY [--models A] [--max-usd 4] [--spent X] [--out DIR]      SPENDS MONEY
// Before a call the worst it can cost is added to what is spent (--spent: what the pilot took): past the cap,
// or past $0.15 for the one call, it is not made. Whether a finished game is the one asked for is counted by
// somebody else from the answer key, on folders whose names do not tell the arm (out/finished). Which arm is
// which, the replies and the table are sealed to KEY (m2seal.ts), and the log gives only totals: both are open to all.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { context } from '../../scripts/agenteval.ts';
import { clientOptions } from '../../scripts/batch/judgebatch.ts';
import { PRICE, usd } from '../sentence-make/model/run.ts';
import { HOW } from './hand.ts';
import { publish, usable } from './m2seal.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), CLI = join(ROOT, 'src/cli.ts'), OURS = join(ROOT, 'lab/verify-proof/cli.ts');
export const CALL_USD = 0.15, TOTAL_USD = 4, FIXES = 3, PILOT = 5, MOST_TOKENS = 16000, LEAST_TOKENS = 3000;
export type Arm = 'prove' | 'test';
export const ARMS: Arm[] = ['prove', 'test'];

/** The same for every request and both arms, so it is cached. It does not say which answer will come. */
export const system = (): string => `${context()}

<guide topics>
${spawnSync(process.execPath, [CLI, 'guide', 'script,rules,ui'], { encoding: 'utf8' }).stdout}</guide topics>

<promise>
${HOW.replace(/^Two steps\.[^\n]*\n/, '').replace(/\n2\. Write the game: /, '\n2. Then the game: ').replace(/\nThen prove DIR\.[\s\S]*$/, '\n')}</promise>

You have no tools. Answer with files only, each one whole, after a line that is '=== NAME' and nothing else:

=== CHECKS.md
> request: ...
=== game.kiln
world hz=60 ...

CHECKS.md comes first. Names are small letters, digits, '.', '-' and '_', ending in .kiln, .ts or .input; no folders, no pictures. The engine then plays your cases and answers; you may change files three times. When you change something, send only the files you change. Keep it small: one scene, one script at most, and short cases.`;
export const ask = (s: string): string => `Request: ${JSON.stringify(s)}`;

/** The files of a reply. */
export function filesIn(text: string): { files: Record<string, string>; wrong: string[] } {
  const files: Record<string, string> = {}, wrong: string[] = [];
  const parts = text.split(/^===[ \t]+(.+?)[ \t]*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i].replace(/^`|`$/g, ''), body = parts[i + 1].replace(/^\s*```[^\n]*\n([\s\S]*?)\n```\s*$/, '$1').replace(/^\n/, '');
    if (name !== 'CHECKS.md' && !/^[a-z0-9_-][a-z0-9_.-]*\.(kiln|ts|input)$/.test(name)) wrong.push(`no such name here: ${name}`);
    else files[name] = body.trimEnd() + '\n';
  }
  if (parts.length < 3) wrong.push("no line '=== NAME' in the reply");
  return { files, wrong };
}

/** `broke`: it was the engine that failed, not the game. */
export interface Answer { text: string; ok: boolean; ms: number; broke?: boolean }
export type Judge = (arm: Arm, dir: string) => Answer;
/**
 * What the engine says. A model's script runs here: in a process that may read only the engine and the game, write
 * only where its record is kept and in a temporary folder of its own, start no program, and that was given no key.
 */
export const judge = (kept: string): Judge => (arm, dir) => {
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-m2-tmp-'));
  const node = (args: string[]): { code: number; out: string } => {
    const r = spawnSync(process.execPath, ['--no-warnings', '--permission', `--allow-fs-read=${ROOT}`, `--allow-fs-read=${dir}`, `--allow-fs-read=${kept}`, `--allow-fs-write=${kept}`, `--allow-fs-read=${tmp}`, `--allow-fs-write=${tmp}`, '--allow-worker', ...args], { encoding: 'utf8', timeout: 60_000, env: { PATH: process.env.PATH, KILN_PROMISES: kept, TMPDIR: tmp } });
    return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.replaceAll(`${dir}/`, '').replaceAll(dir, '.') + (r.error ? `\n${r.error.message}` : '') };
  };
  const t0 = performance.now(), say = (r: { code: number; out: string }): Answer => ({ text: cut(r.out), ok: r.code === 0, ms: performance.now() - t0 });
  if (arm === 'prove') { const a = say(node([OURS, 'prove', dir])); return /^(right|wrong|unproved)\b/.test(a.text.trim().split('\n').at(-1)!) ? a : { ...a, broke: true }; }
  const check = node([CLI, 'check', dir]);
  return say(check.code ? check : node([CLI, 'test', dir]));
};
const cut = (s: string, n = 6000): string => (s.length > n ? `${s.slice(0, n / 2)}\n... (${s.length - n} characters left out)\n${s.slice(-n / 2)}` : s);

interface Usage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
export interface Reply { content: unknown[]; text: string; usage: Usage; stop: string | null; ms: number }
export type Send = (r: Record<string, unknown>) => Promise<Reply>;
export async function sdk(): Promise<Send> {
  const req = createRequire(join(ROOT, 'scripts/batch/package.json')), mod = await import(pathToFileURL(req.resolve('@anthropic-ai/sdk')).href), client = new mod.default({ ...clientOptions(), maxRetries: 0 });
  return async (r) => {
    const t0 = performance.now(), m = await client.messages.stream(r).finalMessage();
    return { content: m.content, text: m.content.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join(''), usage: m.usage, stop: m.stop_reason, ms: performance.now() - t0 };
  };
}

interface Turn { role: 'user' | 'assistant'; content: unknown }
/** A conversation so far, and the most tokens its next request can have before the new text. */
interface Talk { turns: Turn[]; tokens: number }
/** Never fewer than a token for two characters: half as many again as English text has. */
const tokensOf = (s: string): number => Math.ceil(s.length / 2);
export function request(model: string, sys: string, talk: Talk, text: string, effort: string): { r: Record<string, unknown>; worst: number } {
  const p = PRICE[model], input = (talk.tokens || tokensOf(sys)) + tokensOf(text) + 50, room = Math.floor((CALL_USD - (input * p.write) / 1e6) / (p.output / 1e6)), max = Math.max(0, Math.min(MOST_TOKENS, room));
  return {
    r: { model, max_tokens: max, cache_control: { type: 'ephemeral' }, system: [{ type: 'text', text: sys, cache_control: { type: 'ephemeral' } }], output_config: { effort }, messages: [...talk.turns, { role: 'user', content: text }] },
    worst: (input * p.write + max * p.output) / 1e6,
  };
}

export interface Row { n: number; s: string; model: string; arm: Arm; /** Its folder in out/finished. */ id: string; fixes: number; ended: 'ok' | 'fixes used' | 'no form' | 'cut off' | 'refused' | 'error' | 'cap'; /** What this folder's answer says of the last game, told to the model or not. */ proof: string; proofMs: number; /** The promise was changed after it was first told. */ changed: boolean; usd: number; output: number }
export interface Options { problems: { n: number; s: string }[]; models: string[]; effort: string; max: number; spent?: number; calls?: number; /** Fixes an arm may make: three, one in the pilot, so that its five calls see both models. */ fixes?: number; out: string; sys: string; log?: (s: string) => void }
export async function run(o: Options, send: Send, by?: Judge): Promise<{ rows: Row[]; spent: number; calls: number; stopped?: string }> {
  const log = o.log ?? console.log, rows: Row[] = [], arms: Record<string, { n: number; model: string; arm: Arm }> = {};
  const most = o.fixes ?? FIXES;
  let spent = o.spent ?? 0, calls = 0, stopped: string | undefined, cuts = 0;
  mkdirSync(join(o.out, 'finished'), { recursive: true });
  const kept = mkdtempSync(join(tmpdir(), 'kiln-m2-kept-')), says = by ?? judge(kept);
  const call = async (model: string, talk: Talk, text: string, at: string): Promise<{ reply?: Reply; why?: Row['ended']; usd: number }> => {
    const { r, worst } = request(model, o.sys, talk, text, o.effort);
    if ((r.max_tokens as number) < LEAST_TOKENS) return { why: 'cap', usd: 0 };
    if (spent + worst > o.max || calls >= (o.calls ?? Infinity)) { stopped = calls >= (o.calls ?? Infinity) ? `${calls} calls made` : `$${spent.toFixed(3)} spent and $${worst.toFixed(3)} at the most for the next, of $${o.max}`; return { why: 'cap', usd: 0 }; }
    calls++;
    let a: Reply;
    // A call that failed may have been billed: it counts as the most it could have cost.
    try { a = await send(r); } catch (e) { spent += worst; log(`${at}: ${(e as Error).message.split('\n')[0]}`); return { why: 'error', usd: worst }; }
    const cost = usd(model, a.usage);
    spent += cost;
    mkdirSync(join(o.out, 'replies'), { recursive: true });
    writeFileSync(join(o.out, 'replies', `${at}.txt`), a.text);
    appendFileSync(join(o.out, 'calls.jsonl'), `${JSON.stringify({ at, model, usd: +cost.toFixed(5), stop: a.stop, ms: Math.round(a.ms), usage: a.usage })}\n`);
    log(`${at}: ${a.usage.output_tokens} tokens out, $${cost.toFixed(4)}, ${(a.ms / 1000).toFixed(0)} s, ${a.stop}; $${spent.toFixed(3)} in all`);
    if (a.stop === 'max_tokens') cuts++;
    talk.turns.push({ role: 'user', content: text }, { role: 'assistant', content: a.content });
    const u = a.usage;
    talk.tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
    return { reply: a, usd: cost, why: a.stop === 'refusal' ? 'refused' : a.stop === 'max_tokens' ? 'cut off' : undefined };
  };
  for (const { n, s } of o.problems) for (const model of o.models) {
    if (stopped) break;
    const draft: Talk = { turns: [], tokens: 0 }, name = `${n}-${model}`, d = await call(model, draft, ask(s), `${name}-0`);
    if (!d.reply) { if (d.why === 'error') continue; break; }
    // Which arm goes first turns with the request, so that a stop does not always cost the same one.
    for (const arm of n % 2 ? ARMS : [...ARMS].reverse()) {
      const talk: Talk = { turns: [...draft.turns], tokens: draft.tokens }, dir = mkdtempSync(join(tmpdir(), 'kiln-m2-')), id = createHash('sha256').update(`${dir}${Math.random()}`).digest('hex').slice(0, 8);
      const row: Row = { n, s, model, arm, id, fixes: 0, ended: 'fixes used', proof: '', proofMs: 0, changed: false, usd: 0, output: d.reply.usage.output_tokens ?? 0 };
      let reply = d.reply, why = d.why;
      for (;;) {
        // A reply that was cut off is no answer: the game is void, not wrong (table).
        if (why === 'refused' || why === 'cut off') { row.ended = why; break; }
        const { files, wrong } = filesIn(reply.text);
        // The promise is told first, then the game is there.
        const put = (f: string): void => writeFileSync(join(dir, f), files[f]);
        if (files['CHECKS.md'] && row.fixes === 0 && !by) { put('CHECKS.md'); spawnSync(process.execPath, ['--no-warnings', OURS, 'promise', dir], { env: { PATH: process.env.PATH, KILN_PROMISES: kept } }); }
        for (const f of Object.keys(files)) put(f);
        const a: Answer = wrong.length ? { text: wrong.join('\n'), ok: false, ms: 0 } : says(arm, dir);
        if (a.broke) { row.ended = 'error'; log(`${name} ${arm}: the engine failed: ${a.text.slice(-300)}`); break; }
        if (a.ok) { row.ended = 'ok'; break; }
        if (row.fixes === most) { row.ended = wrong.length ? 'no form' : 'fixes used'; break; }
        const next = await call(model, talk, `The engine says:\n\n${a.text}`, `${name}-${arm}-${row.fixes + 1}`);
        row.usd += next.usd;
        if (!next.reply) { row.ended = next.why!; break; }
        row.fixes++; row.output += next.reply.usage.output_tokens ?? 0;
        reply = next.reply; why = next.why;
      }
      const last = says('prove', dir);
      row.proof = last.broke ? 'none' : last.text.trim().split('\n').at(-1)!.split(':')[0]; row.proofMs = Math.round(last.ms); row.changed = /^promise changed since then/m.test(last.text);
      cpSync(dir, join(o.out, 'finished', id), { recursive: true }); rmSync(dir, { recursive: true, force: true });
      arms[id] = { n, model, arm };
      writeFileSync(join(o.out, 'arms.json'), `${JSON.stringify(arms, null, 1)}\n`); writeFileSync(join(o.out, 'finished', id, 'REQUEST.txt'), `${s}\n`);
      rows.push(row); appendFileSync(join(o.out, 'rows.jsonl'), `${JSON.stringify(row)}\n`);
      log(`${name} ${arm}: ${row.ended} after ${row.fixes} fixes; the proof says ${row.proof} in ${(row.proofMs / 1000).toFixed(1)} s${row.changed ? '; promise changed' : ''}`);
      if (stopped) break;
    }
    if (calls <= PILOT && cuts >= 4) stopped = `${cuts} of the first ${calls} replies were cut off`;
  }
  return { rows, spent, calls, stopped };
}

export function table(rows: Row[]): string {
  const L = ['| model | answer given | games | void (cut off, refused, error, cap) | ended ok | fixes (mean) | the proof says right / wrong / unproved | promise changed | proof s (slowest) |', '|---|---|---:|---:|---:|---:|---|---:|---:|'];
  for (const m of [...new Set(rows.map((r) => r.model))]) for (const arm of ARMS) {
    const mine = rows.filter((q) => q.model === m && q.arm === arm), r = mine.filter((q) => ['ok', 'fixes used', 'no form'].includes(q.ended)), of = (w: string): number => r.filter((q) => q.proof === w).length;
    if (mine.length) L.push(`| ${m} | ${arm} | ${r.length} | ${mine.length - r.length} | ${r.filter((q) => q.ended === 'ok').length} | ${(r.reduce((a, q) => a + q.fixes, 0) / Math.max(1, r.length)).toFixed(1)} | ${of('right')} / ${of('wrong')} / ${of('unproved')} | ${r.filter((q) => q.changed).length} | ${(Math.max(0, ...r.map((q) => q.proofMs)) / 1000).toFixed(1)} |`);
  }
  return `${L.join('\n')}\n\n"Ended ok" and "right" say that a game does what its own promise says. Whether it is the game asked for is counted from the answer key, on out/finished, without out/arms.json.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
  const pilot = args.includes('--pilot'), list = (JSON.parse(readFileSync(new URL(`../sentence-make/blind/${pilot ? 1 : 2}.json`, import.meta.url), 'utf8')) as { s: string }[]).map((x, i) => ({ n: i + 1, s: x.s }));
  // The first ten of the second set, in their order; the pilot uses the first set, which was open before this was written.
  const problems = list.slice(0, pilot ? 5 : Math.min(10, Number(opt('--problems') ?? 10))), models = (opt('--models') ?? Object.keys(PRICE).join(',')).split(','), effort = opt('--effort') ?? 'medium';
  const spent = Number(opt('--spent') ?? 0), max = Math.min(TOTAL_USD, Number(opt('--max-usd') ?? TOTAL_USD)), out = resolve(opt('--out') ?? 'out'), sys = system();
  if (models.some((m) => !PRICE[m]) || !(max > 0) || !(spent >= 0) || !problems.length) { console.log(`fail models: ${Object.keys(PRICE).join(' ')}; --max-usd above 0; --problems 1 to 10`); process.exit(2); }
  if (args.includes('--dry')) {
    console.log(`${sys.length} characters of system prompt, ending:\n${sys.slice(-900)}\n\n${ask(problems[0].s)}\n`);
    for (const m of models) { const { r, worst } = request(m, sys, { turns: [], tokens: 0 }, ask(problems[0].s), effort); console.log(`${m}: first call max_tokens ${r.max_tokens}, at the most $${worst.toFixed(4)}`); }
    console.log(`dry: ${problems.length} requests, ${models.length} models, at most ${pilot ? PILOT : problems.length * models.length * (1 + 2 * FIXES)} calls; stops before $${max}; nothing was sent`);
  } else {
    const pub = opt('--seal-to') ?? '';
    try { usable(pub); } catch { console.log('fail --seal-to: the line that m2seal.ts keys DIR gives'); process.exit(2); }
    const work = mkdtempSync(join(tmpdir(), 'kiln-m2-work-')), api = await sdk();
    let made = 0, totals = 'stopped by an error before the end';
    // Which request and arm a call is for stays out of the log.
    const send: Send = async (r) => { console.log(`call ${++made}`); return api(r); };
    try {
      const { rows, spent: all, calls, stopped } = await run({ problems, models, effort, max, spent, calls: pilot ? PILOT : undefined, fixes: pilot ? 1 : FIXES, out: work, sys, log: () => {} }, send), text = `${table(rows)}\n\n${calls} calls, $${(all - spent).toFixed(4)} spent${spent ? ` ($${all.toFixed(4)} with the pilot)` : ''} of $${max}${stopped ? `; stopped: ${stopped}` : ''}`;
      writeFileSync(join(work, 'summary.md'), `${text}\n`);
      // What was spent goes on into --spent; replies cut off decide the caps of the next run.
      totals = `${calls} calls, $${(all - spent).toFixed(4)} spent, $${all.toFixed(4)} in all of $${max}; ${rows.length} games, ${rows.filter((r) => r.ended === 'cut off').length} void by a reply cut off${stopped ? `; stopped: ${stopped}` : ''}`;
    } finally { publish(work, out, pub, totals); console.log(totals); }
  }
}
