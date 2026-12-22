// Minimal MCP server over stdio (newline-delimited JSON-RPC 2.0), no dependencies.
// It exposes a single tool on purpose: every tool definition costs the agent context on every turn.
import { createInterface } from 'node:readline';
import { Worker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { BUDGET_S, COMMANDS, command } from './commands.ts';
import type { CmdArgs } from './commands.ts';
import { Session } from './session.ts';
import type { Answer } from './session.ts';
import type { Seen } from './look.ts';

// A client stops waiting for a call: Claude Code moves one to the background after 120 s, and the
// agent goes on without its answer (6 solves of the recorded S2 builds). So every call is answered
// before that, counted from when it came in: calls sent together wait for each other here.
const LIMIT_MS = Number(process.env.KILN_TIMEOUT_MS) || 110_000;
/** What a search leaves of that for the rest of its call: starting, playing the answer again, near misses. */
const SPARE_MS = 20_000;

type Reply = { text: string; code: number };

/** Run a command that loads the game's scripts in a new thread (see worker.ts). */
function fresh(cmd: string, args: CmdArgs, left: number): Promise<Reply> {
  return new Promise((ok) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { cmd, args }, stdout: true });
    worker.stdout.resume();
    let done = false;
    const end = (r: Reply): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ok(r);
      void worker.terminate();
    };
    const fail = (why: string, hint: string): void => end({ text: `E K005 ${cmd} ${why} (hint: ${hint})\nfail\n`, code: 2 });
    const timer = setTimeout(() => fail(`stopped after ${Math.round(left / 1000)} s`,
      cmd === 'solve' ? 'solve a smaller scene, or give a larger step' : 'run fewer ticks, or look for a loop that never ends in a script'), left);
    worker.once('message', end);
    worker.once('error', (e: Error) => fail(`crashed: ${e.message.split('\n')[0]}`, 'the server is still up'));
    worker.once('exit', (code) => fail(`stopped without a reply, exit ${code}`, 'a script must not end the process'));
  });
}

const TOOL = {
  name: 'kiln',
  description:
    'Kiln game engine. Call cmd=guide first (the manual). cmd: new (file=DIR from=NAME: a game to start from, first), check (validate), run (headless; state hash), ' +
    'test (judge the expect lines), solve (find an input meeting the expects), ' +
    'tune (a value of what=ball.vel.y in min..max passing the expects; save=true keeps it), ' +
    'vary (table of outcomes, set="foe.pace.speed=2,3; gravity=20,30"), ' +
    'schema (component reference), look (picture at tick=ticks), ' +
    'apply (write files, exact edits, then check and test: use it for every change), ' +
    'diff (first tick two runs differ), done (is the game finished), ' +
    'map (what uses what), fuzz (random keys; runs, seed, case), profile (time per tick stage; out=trace), synctest (rollback check), try (run code=JS in tick at=), more (all of a folded answer).',
  inputSchema: {
    type: 'object',
    properties: {
      cmd: { type: 'string', enum: [...COMMANDS, 'look', 'more'] },
      file: { type: 'string', description: 'scene file (look: or .glb; new: folder)' },
      from: { type: 'string', description: 'new: platformer|runner|race|editor' },
      scene: { type: 'string', description: 'scene text, instead of file' },
      input: { type: 'string', description: '"TICK ACTION down|up" lines' },
      input_file: { type: 'string' },
      topic: { type: 'string', description: 'guide: parts it lists; several: script,ui' },
      edition: { type: 'string', description: 'check: lite|standard' },
      ticks: { type: 'integer', minimum: 0 },
      step: { type: 'number', description: 'solve: ticks per key choice (5); tune: grain' },
      what: { type: 'string' },
      min: { type: 'number' },
      max: { type: 'number' },
      view: { type: 'boolean', description: 'ASCII picture of the end' },
      top: { type: 'boolean', description: 'ASCII floor plan (x/z) for 3D' },
      observe: { type: 'boolean', description: 'one line per entity' },
      events: { type: 'boolean', description: 'emitted events' },
      before: { type: 'string', description: 'test, run: older file or git revision: first tick that differs' },
      follow: { type: 'boolean', description: 'test, run: go on into a scene it loads, with its NAME.input' },
      files: { type: 'array', description: 'apply: whole files, paths in the game folder', items: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
      edits: { type: 'array', description: 'apply: exact replacements; old must match once', items: { type: 'object', properties: { path: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } }, required: ['path', 'old', 'new'] } },
      test: { type: 'boolean', description: 'apply: false = write and check only' },
      mode: { enum: ['preview', 'keep', 'undo'], description: 'apply: preview (diff+verdict, no write), keep (undone if it fails), undo (last apply)' },
      watch: { type: 'string', description: 'run, test, apply: values to print, e.g. "ball.pos,lives.tally.n"; a name alone: all of it' },
      at: { type: 'string', description: 'with watch: ticks, e.g. "0,60,120" (default: each second); try: one tick' },
      code: { type: 'string', description: 'try: script code, with w and k' },
      against: { type: 'string', description: 'diff: other input, scene or git revision' },
      set: { type: 'string', description: 'run, test: "120 ball vel y=-3" lines; save=true keeps them' },
      budget: { type: 'integer', minimum: 1, description: 'solve, fuzz: seconds (45)' },
      out: { type: 'string', description: 'solve: write the input found; run, test: final state' },
      solve: { type: 'boolean', description: 'apply: write NAME.input by solve where missing; vary: too' },
      detail: { type: 'string', description: 'look: low (default), full, x,y,w,h or text' },
      focus: { type: 'string', description: 'map: where a name is used; schema: COMP[.a,b]' },
      id: { type: 'integer', description: 'more: call number' },
    },
    required: ['cmd'],
  },
  // MCP tool hints; some directories refuse a tool unless all four are booleans. One tool serves every cmd,
  // so it carries the widest: apply, tune save=true and out= write or overwrite files in the game folder.
  // Nothing reaches outside the machine (look opens a local browser), so the world is closed.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
};

type Msg = { id?: unknown; method?: string; params?: Record<string, unknown> };

const session = new Session();
const seen = new Map<string, Seen>();

const reply = (r: Answer): unknown => ({
  content: [{ type: 'text', text: r.text }, ...(r.image ? [{ type: 'image', data: r.image, mimeType: 'image/png' }] : [])],
  isError: r.code === 2,
});

/** The scene a call names, as text, for a quick look at what it uses ('' when unreadable). */
function sceneText(a: Record<string, unknown>): string {
  if (typeof a.scene === 'string') return a.scene;
  try { return typeof a.file === 'string' ? readFileSync(a.file, 'utf8') : ''; } catch { return ''; }
}

/** One engine command. guide reads no game; every other command may import scripts, so it runs in a thread of its own. */
async function engine(cmd: string, a: Record<string, unknown>, since: number): Promise<Reply> {
  const left = Math.max(1000, LIMIT_MS - (performance.now() - since));
  // A search must end, with its furthest attempt, before the server stops waiting for it.
  const most = Math.max(1, Math.floor((left - SPARE_MS) / 1000));
  const asked = typeof a.budget === 'number' ? a.budget : /^(solve|fuzz|vary)$/.test(cmd) ? BUDGET_S : undefined;
  const args: CmdArgs = {
    file: a.file as string | undefined,
    scene: a.scene as string | undefined,
    input: a.input as string | undefined,
    inputFile: a.input_file as string | undefined,
    ticks: a.ticks as number | undefined,
    before: a.before as string | undefined,
    topic: a.topic as string | undefined,
    edition: a.edition as string | undefined,
    // tune: step is the grain of the value, a number as a scene writes it; save=true writes it.
    stepTicks: a.cmd === 'tune' ? undefined : a.step as number | undefined,
    grain: a.cmd === 'tune' && a.step !== undefined ? String(a.step) : undefined,
    what: a.what as string | undefined, min: a.min as number | undefined, max: a.max as number | undefined, cuts: a.cuts as number | undefined,
    write: a.cmd === 'tune' ? !!(a.write ?? a.save) : undefined,
    files: a.files as CmdArgs['files'], edits: a.edits as CmdArgs['edits'], test: a.test as boolean | undefined,
    // apply mode: one property, not three, for the bytes of the tool definition sent every turn.
    preview: a.mode === 'preview' || undefined, keep: a.mode === 'keep' ? 'pass' : undefined, undo: a.mode === 'undo' || undefined,
    watch: a.watch as string | undefined, at: a.at as string | undefined, against: a.against as string | undefined,
    budget: asked === undefined ? undefined : Math.min(asked, most),
    maxStates: a.max_states as number | undefined, out: a.out as string | undefined,
    solve: a.solve as boolean | undefined, focus: a.focus as string | undefined,
    code: a.code as string | undefined, set: a.set as string | undefined, save: a.cmd === 'tune' ? undefined : a.save as boolean | undefined,
    runs: a.runs as number | undefined, seed: a.seed as number | undefined, case: a.case as number | undefined, rewind: a.rewind as number | undefined, json: a.json as boolean | undefined,
    view: !!a.view, top: !!a.top, observe: !!a.observe, events: !!a.events, follow: !!a.follow,
  };
  if (cmd === 'guide') return command(cmd, args);
  const r = await fresh(cmd, args, left);
  if (cmd !== 'solve' || asked! <= most || !/^fail gave up after \d+ s\b/m.test(r.text)) return r;
  // Before the last line: the verdict stays the last.
  const lines = r.text.trimEnd().split('\n');
  lines.splice(-1, 0, `note: searched ${most} s of the ${asked} asked, so that this call is answered before the client stops waiting; to go on from here: out=FILE, then input_file=FILE`);
  return { ...r, text: lines.join('\n') + '\n' };
}
const send = (m: unknown): void => void process.stdout.write(JSON.stringify(m) + '\n');

/** `since`: when the message came in. */
async function handle(msg: Msg, since: number): Promise<unknown> {
  switch (msg.method) {
    case 'initialize':
      return {
        protocolVersion: (msg.params?.protocolVersion as string) ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'kiln', version: '0.1.0' },
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: [TOOL] };
    case 'tools/call': {
      if (msg.params?.name !== 'kiln') throw { code: -32602, message: `unknown tool '${msg.params?.name}'` };
      const a = (msg.params.arguments ?? {}) as Record<string, unknown>;
      const call = ++session.calls;
      if (a.cmd === 'more') return reply(session.more(a.id));
      // detail=text is a picture in characters: a run, with no browser.
      const cmd = a.cmd === 'look' && a.detail === 'text' ? 'run' : String(a.cmd);
      const args = cmd === 'run' && a.cmd === 'look' ? { ...a, cmd: 'run', view: true, observe: true, top: /^\s+eye\b/m.test(sceneText(a)), detail: undefined } : a;
      const key = session.key(String(a.cmd), a);
      const again = session.recall(key);
      if (again) return reply(again);
      // look answers with the picture itself, so the agent sees the frame without a second call.
      const fresh = cmd === 'look' ? await (await import('./look.ts')).lookAnswer(a, call, seen) : await engine(cmd, args, since);
      return reply(session.answer(call, key, fresh, a));
    }
    default:
      throw { code: -32601, message: `method not found: ${msg.method}` };
  }
}

// Requests are answered in arrival order.
let queue = Promise.resolve();
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg: Msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  if (msg.id === undefined) return; // notification
  const since = performance.now();
  queue = queue.then(async () => {
    try { send({ jsonrpc: '2.0', id: msg.id, result: await handle(msg, since) }); }
    catch (e) {
      const err = e as { code?: number; message?: string };
      send({ jsonrpc: '2.0', id: msg.id, error: { code: err.code ?? -32603, message: err.message ?? String(e) } });
    }
  });
});
