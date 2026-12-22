// Run an agent on a spec the way the comparison runs were made (proof/compare/README.md, "The
// command"), and hold it to a contract: what it is given, what "done" means, what it may spend,
// and how many times the work is handed on. Each run is one folder with the spec, the game, the
// logs and a summary; each ends as one line of the ledger (scripts/ledger.ts).
//
//   node scripts/agentrun.ts --contract C.json [--dry]
//   node scripts/agentrun.ts --spec SPEC.md --out RUNS [--models sonnet:medium,opus:medium]
//        [--route auto] [--repeat 3] [--parallel 2] [--budget 8] [--timeout 3600]
//        [--engine DIR] [--name NAME] [--claude PATH] [--tool-clock SECONDS] [--dry]
//
// Escalation: the models are tried in order on the same folder. A step that leaves the game
// failing `done` hands it to the next model with the done lines and nothing else of the
// conversation, so the next one pays for the work left, not for reading the first one's turns.
// The ladder's length is the retry limit.
// Routing (--route auto): the ledger says, for specs like this one, which model of the ladder
// has the lowest price per run that passed `done`; that one starts. With too few runs in the
// ledger the first rung starts. Specs are put in a class by what they ask for (classify()).
// --dry prints what would run and spends nothing. Runs that are not dry cost money: they are
// what the plan calls measurement budget, the owner's decision (PLAN-NEXT.ko.md).
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cost } from './agentcost.ts';
import { doneOf, LEDGER, readLedger, summarize } from './ledger.ts';
import type { Run } from './ledger.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Short names for a ladder. sonnet55 and opus55 are what every run before 2026-12-22 used: name them to compare with those. */
const ALIAS: Record<string, string> = { sonnet: 'claude-sonnet-5-6', opus: 'claude-opus-5-6', haiku: 'claude-haiku-5-5', sonnet55: 'claude-sonnet-5-5', opus55: 'claude-opus-5-5' };

export interface Rung { model: string; effort: string }
export interface Contract {
  /** The spec the agent reads, copied into the run folder as SPEC.md. */
  spec: string;
  /** More files to copy into the run folder, by their path there: { "game/sounds/a.wav": "src/a.wav" }. */
  files?: Record<string, string>;
  prompt?: string;
  name?: string;
  out: string;
  engine?: string;
  /** The escalation ladder, cheapest first. */
  models: Rung[];
  route?: 'first' | 'auto';
  repeat?: number;
  parallel?: number;
  /** Dollars and seconds per step, the ceilings of the comparison runs ($8, 3,600 s). */
  budget?: number;
  timeout?: number;
  claude?: string;
  /**
   * Seconds the agent's side waits for one tool call (MCP_TOOL_TIMEOUT). Left out: no clock of
   * our own, and none inherited from the shell, as in the comparison runs. A cloud container that
   * sets MCP_TOOL_TIMEOUT=60000 cut off a `kiln` call in the 2026-12-02 series that way.
   */
  toolClock?: number;
}

/** The environment of one step: the shell's, without its tool clock unless the contract gives one. */
export function stepEnv(c: Pick<Contract, 'toolClock'>, from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...from };
  delete env.MCP_TOOL_TIMEOUT;
  if (c.toolClock) env.MCP_TOOL_TIMEOUT = String(c.toolClock * 1000);
  return env;
}

export const PROMPT = 'Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under "What done means" holds.';

/** `sonnet:medium,opus:medium` as rungs. A name is one of ALIAS or a whole model ID; any other is an error, not passed on for the CLI to guess. */
export function ladder(text: string): Rung[] {
  return text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [m, effort = 'medium'] = s.split(':');
    if (!ALIAS[m] && !m.startsWith('claude-')) throw new Error(`E K002 unknown model '${m}' (hint: ${Object.keys(ALIAS).join(', ')}, or a whole ID such as claude-opus-5-6)`);
    return { model: ALIAS[m] ?? m, effort };
  });
}

/** What kind of game a spec asks for, from its words: the class routing looks up. */
export function classify(spec: string): '3d-physics' | 'rules' | '2d' {
  if (/\b(3D|three-dimensional|physics|rigid|roll(s|ing)?|ramp|tumble)\b/i.test(spec)) return '3d-physics';
  if (/\b(lives|timer|countdown|gravity|flip|score|menu|level 2|levels)\b/i.test(spec)) return 'rules';
  return '2d';
}

/**
 * The rung to start on. With route auto: of the ladder's models, the one whose runs on specs of
 * the same class have the lowest price per `done` pass, given at least `least` runs with a known
 * `done`; else the first. Returns the index in the ladder and why.
 */
export function route(rungs: Rung[], specClass: string, runs: Run[], least = 2): { at: number; why: string } {
  const same = runs.filter((r) => r.class === specClass && r.done !== null);
  let best: { at: number; per: number } | undefined;
  rungs.forEach((g, at) => {
    const mine = same.filter((r) => r.model === g.model && r.effort === g.effort);
    if (mine.length < least) return;
    const per = summarize(mine, ['model'])[0].perDone ?? Infinity;
    if (per < (best?.per ?? Infinity)) best = { at, per };
  });
  return best ? { at: best.at, why: `ledger: ${rungs[best.at].model}:${rungs[best.at].effort} has the lowest price per done pass on ${specClass} specs ($${best.per.toFixed(3)})` }
    : { at: 0, why: `ledger has fewer than ${least} runs with a known done for any rung on ${specClass} specs: first rung` };
}

/** The words a later rung starts with: the done lines, and what was asked. */
export function handOn(doneText: string, prompt: string): string {
  return `${prompt}\n\nAnother agent worked on ./game before you and stopped with the game not finished. The engine's \`done\` says:\n${doneText.trim()}\nFinish it: start from these lines, not from the beginning.`;
}

/** The command line of one step, as in proof/compare/README.md. */
export function argv(r: Rung, prompt: string, mcp: string, budget: number): string[] {
  return ['-p', prompt, '--model', r.model, '--effort', r.effort, '--setting-sources', '', '--strict-mcp-config', '--mcp-config', mcp,
    '--tools', 'Read,Write,Edit,Glob', '--allowedTools', 'mcp__kiln__kiln', '--permission-mode', 'acceptEdits',
    '--disable-slash-commands', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--max-budget-usd', String(budget)];
}

function step(claude: string, args: string[], cwd: string, log: string, timeoutS: number, env: NodeJS.ProcessEnv = process.env): Promise<number | null> {
  return new Promise((done) => {
    const child = spawn(claude, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => out.push(d));
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutS * 1000);
    child.on('close', (code) => { clearTimeout(timer); writeFileSync(log, Buffer.concat(out)); done(code); });
    child.on('error', () => { clearTimeout(timer); writeFileSync(log, Buffer.concat(out)); done(null); });
  });
}

/** One run: a folder, the steps of the ladder from `start`, a summary, a ledger line. */
export async function runOne(c: Contract, n: number, start: number, dry: boolean, log: (s: string) => void): Promise<Run | null> {
  const engine = resolve(c.engine ?? ROOT), dir = resolve(c.out, `${c.name ?? basename(c.spec, '.md')}-${n}`), game = join(dir, 'game');
  const mcp = JSON.stringify({ mcpServers: { kiln: { command: 'node', args: [join(engine, 'src', 'cli.ts'), 'mcp'] } } });
  const prompt = c.prompt ?? PROMPT, claude = c.claude ?? process.env.KILN_CLAUDE ?? 'claude';
  if (dry) {
    log(`run ${n}: folder ${dir}`);
    c.models.slice(start).forEach((r, i) => log(`  step ${i + 1}: ${claude} ${argv(r, i ? '<the prompt and the done lines>' : prompt, mcp, c.budget ?? 8).map((a) => (/\s|^$/.test(a) ? JSON.stringify(a) : a)).join(' ')}`));
    log(`  then: node ${join(engine, 'src', 'cli.ts')} done ${game}; if it fails, the next step; at the end a line in ${LEDGER}`);
    return null;
  }
  if (existsSync(dir)) throw new Error(`E K006 ${dir} exists: a run gets a new folder`);
  mkdirSync(game, { recursive: true });
  copyFileSync(c.spec, join(dir, 'SPEC.md'));
  for (const [to, from] of Object.entries(c.files ?? {})) { mkdirSync(dirname(join(dir, to)), { recursive: true }); copyFileSync(from, join(dir, to)); }
  const steps: NonNullable<Run['steps']> = [];
  let words = prompt, last: { ok: boolean | null; text: string } = { ok: null, text: '' }, usd = 0, turns = 0, output = 0, seconds = 0, failures = 0;
  for (const r of c.models.slice(start)) {
    const file = join(dir, `log-${steps.length + 1}.jsonl`);
    await step(claude, argv(r, words, mcp, c.budget ?? 8), dir, file, c.timeout ?? 3600, stepEnv(c));
    const k = cost(readFileSync(file, 'utf8'));
    last = doneOf(game, engine);
    steps.push({ model: r.model, effort: r.effort, usd: k.usd, done: last.ok });
    usd += k.usd; turns += k.turns; output += k.output; seconds += k.seconds; failures += k.failures;
    log(`run ${n} step ${steps.length} ${r.model}:${r.effort} $${k.usd.toFixed(3)} turns=${k.turns} done=${last.ok}`);
    if (last.ok) break;
    words = handOn(last.text, prompt);
  }
  writeFileSync(join(dir, 'done.txt'), last.text);
  const first = c.models[start];
  const run: Run = {
    date: new Date().toISOString().slice(0, 10), spec: c.name ?? basename(c.spec, '.md'), class: classify(readFileSync(c.spec, 'utf8')), setup: 'kiln', engine: basename(engine),
    model: steps.length > 1 ? steps.map((s) => s.model).join('>') : first.model, effort: first.effort,
    usd, turns, output, seconds, failures, done: last.ok, judge: null, steps, ...(c.toolClock ? { note: `tool clock ${c.toolClock} s` } : {}),
  };
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(run, null, 2) + '\n');
  return run;
}

/** Runs at most `n` at a time: the repeats are independent, so they may go side by side. */
async function pool<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, jobs.length)) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

export async function main(argvIn: string[], log: (s: string) => void = console.log): Promise<number> {
  const flag = (k: string): string | undefined => (argvIn.includes(k) ? argvIn[argvIn.indexOf(k) + 1] : undefined);
  const fromFile = flag('--contract') ? JSON.parse(readFileSync(flag('--contract')!, 'utf8')) as Partial<Contract> & { models?: Rung[] | string } : {};
  const c: Contract = {
    ...fromFile,
    spec: flag('--spec') ?? fromFile.spec ?? '',
    out: flag('--out') ?? fromFile.out ?? '',
    name: flag('--name') ?? fromFile.name,
    models: flag('--models') ? ladder(flag('--models')!) : typeof fromFile.models === 'string' ? ladder(fromFile.models) : fromFile.models ?? ladder('sonnet:medium'),
    route: (flag('--route') as Contract['route']) ?? fromFile.route ?? 'first',
    repeat: Number(flag('--repeat') ?? fromFile.repeat ?? 1),
    parallel: Number(flag('--parallel') ?? fromFile.parallel ?? 1),
    budget: Number(flag('--budget') ?? fromFile.budget ?? 8),
    timeout: Number(flag('--timeout') ?? fromFile.timeout ?? 3600),
    engine: flag('--engine') ?? fromFile.engine,
    claude: flag('--claude') ?? fromFile.claude,
    toolClock: flag('--tool-clock') ? Number(flag('--tool-clock')) : fromFile.toolClock,
  };
  if (!c.spec || !existsSync(c.spec) || !c.out) { log('E K002 agentrun needs --spec FILE (that exists) and --out DIR, or a --contract with both'); return 2; }
  const dry = argvIn.includes('--dry');
  const specClass = classify(readFileSync(c.spec, 'utf8'));
  const r = c.route === 'auto' ? route(c.models, specClass, readLedger()) : { at: 0, why: 'first rung' };
  log(`spec ${c.spec}: class ${specClass}; start ${c.models[r.at].model}:${c.models[r.at].effort} (${r.why}); ${c.repeat} run(s), ${c.parallel} at a time; at most ${c.models.length - r.at} step(s) of $${c.budget} and ${c.timeout} s each`);
  const runs = await pool(Array.from({ length: c.repeat! }, (_, i) => () => runOne(c, i + 1, r.at, dry, log)), c.parallel!);
  if (!dry) {
    const { appendFileSync } = await import('node:fs');
    for (const x of runs) if (x) appendFileSync(LEDGER, JSON.stringify(x) + '\n');
    log(`ledger: ${runs.filter(Boolean).length} line(s) added to ${LEDGER}`);
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
