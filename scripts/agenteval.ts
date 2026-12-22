// How well can a model make a Kiln game from the words alone? A model gets what an agent gets
// before it opens any file -- the `guide` and the AGENTS.md that `kiln new` writes -- and no tools.
// For each of ten small tasks (one or two sentences, after examples/ and the demos, whose files it
// never sees) it answers with a scene file. The engine judges it: `check`, then `test` with the
// task's own expects added after the model's (input from the reply, or else from `solve`). On a
// failure the model gets the engine's words back and may fix it twice. Per task: passed, fixes,
// tokens and dollars; a table per model; one line per model in the ledger (scripts/ledger.ts).
//
//   node scripts/agenteval.ts [--models claude-opus-5-6,claude-sonnet-5-6] [--tasks coin,maze]
//        [--max-usd 10] [--effort medium] [--fixes 2] [--out DIR] [--ledger FILE|none] [--dry]
// A reply that was cut at max_tokens or refused, or a call that failed, says nothing about the game:
// the same request goes once more, and void again the task has no verdict (not a failure, no fix
// round). The provider's limit or a failed call, twice, stops the run.
//
// --max-usd: before every call the run adds that call's worst case (its prompt, and max_tokens all
// spent as output) to what it has spent; past the cap it stops there and says so. --dry prints the
// first request of each task and the worst case of the whole run, and sends nothing.
// The SDK lives beside scripts/batch (npm ci --prefix scripts/batch); the engine depends on nothing.
// The key: ANTHROPIC_API_KEY (or an `ant auth login` profile).
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { clientOptions } from './batch/judgebatch.ts';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { priceOf } from './agentcost.ts';
import { errorVoid, stopVoid } from './answers.ts';
import type { Void } from './answers.ts';
import { LEDGER } from './ledger.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'src', 'cli.ts');
export const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6'];
/** Thinking counts against it. */
export const MAX_TOKENS = 16000;

export interface Task { id: string; after: string; text: string; expects: string[] }

/** Ten tasks after examples/ (named in `after`). The expects are added to the model's scene; the text says what they need. */
export const TASKS: Task[] = [
  { id: 'coin', after: 'examples/garden.kiln', text: 'A top-down room with walls. The player `hero` walks in four directions; touching the coin `coin` takes it (the coin despawns).', expects: ['expect gone coin by 900'] },
  { id: 'bell', after: 'examples/bounce.kiln', text: 'No player. A ball `ball` falls under gravity, bounces off the floor, and on its way touches a bell `bell` that emits the event `ring`.', expects: ['expect event ring by 300'] },
  { id: 'count', after: 'examples/bounce.kiln (puck)', text: 'No gravity. A puck `puck` flies back and forth between two walls for ever; each time it touches the bell `bell` beside one wall the bell emits `ring`.', expects: ['expect count ring >= 3 at 900'] },
  { id: 'ledge', after: 'examples/level1.kiln', text: 'A side-on platformer with gravity. The player `hero` must jump up onto a raised ledge to touch the flag `goal`, which emits `win`.', expects: ['expect event win by 1200'] },
  { id: 'patrol', after: 'examples/patrol.kiln', text: 'A top-down level. A guard `guard` walks to and fro across the middle on its own; the player `hero` must get to the exit `exit` on the far side without ever touching the guard.', expects: ['expect reach hero exit by 1200', 'expect never hero guard'] },
  { id: 'key', after: 'examples/dungeon.kiln', text: 'A top-down room. A solid door `door` blocks the way to the exit `exit`. Touching the key `key` takes the key and removes the door; then the player `hero` can reach the exit.', expects: ['expect gone key by 1200', 'expect gone door by 1200', 'expect reach hero exit by 1800'] },
  { id: 'maze', after: 'examples/maze.kiln', text: 'A maze drawn as a tile map with walls. The player `hero` starts in it, and three coins tagged `coin` lie in its corridors; each despawns when the hero touches it.', expects: ['expect gone #coin by 2400'] },
  { id: 'lift', after: 'examples/lift.kiln', text: 'A platform `lift` starts at y=8 and moves up and down on its own between y=3 and y=8, for ever. No player is needed.', expects: ['expect at 60 lift.pos.y < 8', 'expect at 600 lift.pos.y >= 3', 'expect at 600 lift.pos.y <= 8'] },
  { id: 'crate', after: 'examples/sokoban.kiln', text: 'A top-down room. The player `hero` pushes a crate `crate` onto a pad `pad`; when the crate touches the pad, the pad emits `done`.', expects: ['expect event done by 1500'] },
  { id: 'walk3d', after: 'examples/arena3d.kiln', text: 'A 3D scene: a floor, and the player `hero` walking on it (left/right along x, up/down along z) to a goal `goal` a few cells away.', expects: ['expect reach hero goal by 1200'] },
];

/** What every request starts with: the guide and AGENTS.md, the same bytes for every task (cached). */
export function context(): string {
  const guide = spawnSync(process.execPath, [CLI, 'guide'], { encoding: 'utf8' }).stdout;
  const dir = mkdtempSync(join(tmpdir(), 'kiln-agenteval-'));
  try {
    spawnSync(process.execPath, [CLI, 'new', join(dir, 'g')], { encoding: 'utf8' });
    const agents = readFileSync(join(dir, 'g', 'AGENTS.md'), 'utf8').replaceAll(CLI.replace(/\\/g, '/'), 'src/cli.ts');
    return `You make games with the Kiln engine. You have no tools: you answer with files.\n\n<AGENTS.md>\n${agents}</AGENTS.md>\n\n<guide>\n${guide}</guide>`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export const ask = (t: Task): string =>
  `Task: ${t.text}\n\nUse exactly the entity names given. Answer with the whole scene in one \`\`\`kiln block (it is saved as game.kiln). ` +
  `Add expects that say what working means. If the player must act, you may add an \`\`\`input block (game.input); without one the grader runs \`solve\` to find the input.`;

/** The scene and the input of a reply: the first ```kiln block and the first ```input block. */
export function files(reply: string): { scene?: string; input?: string } {
  const block = (lang: string): string | undefined => new RegExp('```' + lang + '[^\\n]*\\n([\\s\\S]*?)```').exec(reply)?.[1];
  return { scene: block('kiln'), input: block('input') };
}

export interface Graded { pass: boolean; diag: string }
type Run = (args: string[]) => { code: number; out: string };
const runCli: Run = (args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 120_000 });
  return { code: r.status ?? 1, out: (r.stdout ?? '') + (r.stderr ?? '') };
};
const tail = (s: string, n = 60): string => s.trim().split('\n').slice(-n).join('\n');

/** The engine's verdict on a reply: check, then (solve if no input) test with the task's expects. */
export function grade(dir: string, t: Task, reply: string, run: Run = runCli): Graded {
  const f = files(reply);
  if (!f.scene) return { pass: false, diag: 'Your reply has no ```kiln block.' };
  mkdirSync(dir, { recursive: true });
  const scene = join(dir, 'game.kiln'), input = join(dir, 'game.input');
  writeFileSync(scene, `${f.scene.trimEnd()}\n\n# the grader's expects\n${t.expects.join('\n')}\n`);
  rmSync(input, { force: true });
  const check = run(['check', scene]);
  if (check.code !== 0) return { pass: false, diag: `$ kiln check game.kiln\n${tail(check.out)}` };
  if (f.input !== undefined) writeFileSync(input, f.input);
  else {
    const solve = run(['solve', scene, '--out', input, '--budget', '20']);
    // No goal for solve to reach (expects on values or counts only): the scene runs without keys.
    if (/nothing to solve/.test(solve.out)) writeFileSync(input, '');
    else if (solve.code !== 0) return { pass: false, diag: `$ kiln solve game.kiln\n${tail(solve.out)}` };
  }
  const test = run(['test', scene, '--input', input]);
  return { pass: test.code === 0, diag: `$ kiln test game.kiln --input game.input\n${tail(test.out)}` };
}

export interface Usage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
/** List price of one response (not batch). */
export function usdOf(model: string, u: Usage): number {
  const p = priceOf(model);
  if (!p) return 0;
  return ((u.input_tokens ?? 0) * p.input + (u.cache_creation_input_tokens ?? 0) * p.input * 1.25 + (u.cache_read_input_tokens ?? 0) * p.read + (u.output_tokens ?? 0) * p.output) / 1e6;
}
/** The most one call can cost: its prompt uncached (about 3 characters a token) and max_tokens of output. */
export function worstUsd(model: string, promptChars: number, maxTokens = MAX_TOKENS): number {
  const p = priceOf(model);
  return p ? (Math.ceil(promptChars / 3) * p.input * 1.25 + maxTokens * p.output) / 1e6 : Infinity;
}

export interface Result { model: string; task: string; pass: boolean; fixes: number; calls: number; input: number; cacheWrite: number; cacheRead: number; output: number; usd: number; stop?: string; diag?: string; /** No verdict: why the last answer was void. */ void?: Void; /** Void answers, the one asked again too. */ voids?: number }
export interface Client { messages: { create(params: Record<string, unknown>): Promise<{ content: { type: string; text?: string }[]; usage: Usage; stop_reason?: string | null }> } }

export async function sdkClient(): Promise<Client> {
  try {
    const req = createRequire(join(ROOT, 'scripts', 'batch', 'package.json'));
    const mod = await import(pathToFileURL(req.resolve('@anthropic-ai/sdk')).href);
    const Anthropic = mod.default?.default ?? mod.default ?? mod.Anthropic;
    return new Anthropic(clientOptions());
  } catch (e) {
    throw new Error(`E K001 the SDK is not installed (hint: npm ci --prefix scripts/batch): ${(e as Error).message.split('\n')[0]}`);
  }
}

export const request = (model: string, system: string, messages: unknown[], effort: string): Record<string, unknown> => ({
  model, max_tokens: MAX_TOKENS,
  system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
  output_config: { effort },
  messages,
});

export interface Options { models: string[]; tasks: Task[]; maxUsd: number; effort: string; fixes: number; out: string; system: string }

/** Every task for every model (interleaved, so a stop at the cap leaves both measured), within the cap. */
export async function evaluate(o: Options, api: Client, run: Run = runCli, log: (s: string) => void = console.log): Promise<{ results: Result[]; spent: number; stopped: boolean }> {
  const results: Result[] = [];
  let spent = 0, stopped = false;
  for (const t of o.tasks) for (const model of o.models) {
    if (stopped) break;
    const r: Result = { model, task: t.id, pass: false, fixes: 0, calls: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0 };
    const messages: { role: string; content: unknown }[] = [{ role: 'user', content: ask(t) }];
    for (let attempt = 0; attempt <= o.fixes; attempt++) {
      const params = request(model, o.system, messages, o.effort);
      const worst = worstUsd(model, JSON.stringify(params).length);
      let res: Awaited<ReturnType<Client['messages']['create']>> | undefined, none: Void | undefined, said = '';
      for (let ask = 0; ask < 2; ask++) {
        if (spent + worst > o.maxUsd) { stopped = true; r.stop = `cap: spent $${spent.toFixed(4)} + worst $${worst.toFixed(4)} > $${o.maxUsd}`; log(`stop: ${r.stop}`); break; }
        res = undefined; none = undefined;
        try { res = await api.messages.create(params); } catch (e) {
          const status = (e as { status?: number }).status;
          said = (e as Error).message.split('\n')[0];
          none = errorVoid(status, said);
        }
        if (res) {
          const u = res.usage, usd = usdOf(model, u);
          spent += usd; r.usd += usd; r.calls++;
          r.input += u.input_tokens ?? 0; r.output += u.output_tokens ?? 0;
          r.cacheRead += u.cache_read_input_tokens ?? 0; r.cacheWrite += u.cache_creation_input_tokens ?? 0;
          none = stopVoid(res.stop_reason);
        }
        if (!none) break;
        r.voids = (r.voids ?? 0) + 1;
        log(`${model} ${t.id}: ${ask ? 'no verdict' : 'no answer, asked once more'} (${none}${res ? '' : `: ${said}`})`);
      }
      if (none) {
        r.void = none; r.stop ??= none;
        if (none === 'limit' || none === 'error') { stopped = true; r.stop = `${none}: ${said}`; log(`stop: ${r.stop}`); }
      }
      if (none || !res || stopped) break;
      const reply = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const dir = join(o.out, model, t.id, String(attempt));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'reply.md'), reply);
      const g = grade(dir, t, reply, run);
      r.diag = g.diag;
      if (g.pass) { r.pass = true; r.fixes = attempt; break; }
      r.fixes = attempt;
      messages.push({ role: 'assistant', content: res.content });
      messages.push({ role: 'user', content: `The engine says:\n\n${g.diag}\n\nAnswer with the whole corrected scene again (and the input, if you give one).` });
    }
    results.push(r);
    log(`${model} ${t.id}: ${r.pass ? 'pass' : r.void ? 'no verdict' : 'FAIL'} fixes=${r.fixes} calls=${r.calls} $${r.usd.toFixed(4)}`);
  }
  return { results, spent, stopped };
}

/** One markdown table, a row per model. */
export function table(results: Result[]): string {
  const rows = ['| model | passed | no verdict | first try | fixes (passed) | calls | input | cache read | output | usd |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const m of [...new Set(results.map((r) => r.model))]) {
    const rs = results.filter((r) => r.model === m), ok = rs.filter((r) => r.pass);
    const sum = (f: (r: Result) => number): number => rs.reduce((n, r) => n + f(r), 0);
    rows.push(`| ${m} | ${ok.length}/${rs.filter((r) => !r.void).length} | ${rs.filter((r) => r.void).length} | ${ok.filter((r) => r.fixes === 0).length} | ${ok.reduce((n, r) => n + r.fixes, 0)} | ${sum((r) => r.calls)} | ${sum((r) => r.input + r.cacheWrite)} | ${sum((r) => r.cacheRead)} | ${sum((r) => r.output)} | $${sum((r) => r.usd).toFixed(4)} |`);
  }
  rows.push('', '| task | ' + [...new Set(results.map((r) => r.model))].join(' | ') + ' |', '|---|' + [...new Set(results.map((r) => r.model))].map(() => '---|').join(''));
  for (const t of [...new Set(results.map((r) => r.task))]) {
    rows.push(`| ${t} | ` + [...new Set(results.map((r) => r.model))].map((m) => {
      const r = results.find((x) => x.task === t && x.model === m);
      return r ? `${r.pass ? 'pass' : r.void ? 'no verdict' : 'fail'} (${r.fixes} fix${r.stop ? `, ${r.stop.split(':')[0]}` : ''})` : '-';
    }).join(' | ') + ' |');
  }
  return rows.join('\n');
}

export async function main(argv: string[], deps: { client?: () => Promise<Client>; run?: Run; log?: (s: string) => void; system?: string } = {}): Promise<number> {
  const log = deps.log ?? console.log;
  const flag = (k: string): string | undefined => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const models = (flag('--models') ?? MODELS.join(',')).split(',').filter(Boolean);
  const want = flag('--tasks')?.split(',');
  const tasks = want ? TASKS.filter((t) => want.includes(t.id)) : TASKS;
  if (!tasks.length) { log(`E K002 no such task (hint: ${TASKS.map((t) => t.id).join(', ')})`); return 2; }
  const unpriced = models.filter((m) => !priceOf(m));
  if (unpriced.length) { log(`E K002 no price for ${unpriced.join(', ')} (hint: scripts/agentcost.ts PRICES)`); return 2; }
  const maxUsd = Number(flag('--max-usd') ?? 10), fixes = Number(flag('--fixes') ?? 2), effort = flag('--effort') ?? 'medium';
  const out = resolve(flag('--out') ?? join(ROOT, 'bench', 'agenteval'));
  const system = deps.system ?? context();
  if (argv.includes('--dry')) {
    let worst = 0;
    for (const t of tasks) for (const m of models) {
      const p = request(m, system, [{ role: 'user', content: ask(t) }], effort);
      worst += (fixes + 1) * worstUsd(m, JSON.stringify(p).length + fixes * 4000);
      log(JSON.stringify({ ...p, system: [{ type: 'text', text: `(${system.length} characters: guide + AGENTS.md)`, cache_control: { type: 'ephemeral' } }] }));
    }
    log(`dry: ${tasks.length} tasks x ${models.length} models, at most ${fixes + 1} calls each; worst case $${worst.toFixed(2)}, cap $${maxUsd} (nothing sent)`);
    return 0;
  }
  mkdirSync(out, { recursive: true });
  const t0 = Date.now();
  const { results, spent, stopped } = await evaluate({ models, tasks, maxUsd, effort, fixes, out, system }, await (deps.client ?? sdkClient)(), deps.run, log);
  const engine = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() || 'unknown';
  writeFileSync(join(out, 'results.json'), JSON.stringify({ date: new Date().toISOString(), engine, effort, maxUsd, spent, stopped, results }, null, 2) + '\n');
  const summary = `${table(results)}\n\nspent $${spent.toFixed(4)} of $${maxUsd}${stopped ? ` (stopped: ${results.at(-1)?.stop ?? '?'})` : ''}`;
  writeFileSync(join(out, 'summary.md'), summary + '\n');
  log(summary);
  const ledger = flag('--ledger') ?? LEDGER;
  if (ledger !== 'none') for (const m of models) {
    const rs = results.filter((r) => r.model === m);
    if (!rs.length) continue;
    const pass = rs.filter((r) => r.pass).length, none = rs.filter((r) => r.void).length, judged = rs.length - none;
    appendFileSync(ledger, JSON.stringify({
      date: new Date().toISOString().slice(0, 10), spec: 'agenteval', class: 'text-only', setup: 'guide+agents-md', engine, model: m, effort,
      usd: +rs.reduce((n, r) => n + r.usd, 0).toFixed(4), turns: rs.reduce((n, r) => n + r.calls, 0), output: rs.reduce((n, r) => n + r.output, 0),
      seconds: Math.round((Date.now() - t0) / 1000), failures: judged - pass, done: null, judge: null,
      note: `passed ${pass}/${judged} tasks${none ? `, no verdict on ${none}` : ''}${stopped ? `, stopped (${rs.at(-1)?.stop?.split(':')[0] ?? 'cap'})` : ''}`,
    }) + '\n');
  }
  return stopped ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.log((e as Error).message); return 2; });
