// Every property the kiln tool offers an agent reaches the engine: one that is described but not
// passed on is taken and dropped without a word, as from= was (cmd=new made the bare starter
// scene whatever template was asked for, 2026-12-21).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command, COMMANDS } from '../src/commands.ts';
import { argsSaid, engineArgs, noted, READS } from '../src/mcpargs.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
type Prop = { type?: string; enum?: string[] };
type Answer = { result: { tools: { inputSchema: { properties: Record<string, Prop> } }[]; content: { text: string }[]; isError: boolean } };

/** One server, asked each message in turn. */
async function ask(cwd: string, msgs: { method: string; params?: object }[]): Promise<Answer[]> {
  const p = spawn(process.execPath, [cli, 'mcp'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const out: Answer[] = [];
  let buf = '';
  await new Promise<void>((ok, no) => {
    p.once('error', no);
    p.once('exit', () => out.length < msgs.length && no(new Error(`the server ended after ${out.length} answers`)));
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) out.push(JSON.parse(buf.slice(0, i)));
      if (out.length >= msgs.length) ok();
    });
    msgs.forEach((m, id) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, ...m }) + '\n'));
  });
  p.kill();
  return out;
}

test('every property of the tool changes what the engine is given', async () => {
  const [list] = await ask(tmpdir(), [{ method: 'tools/list' }]);
  const { properties } = list.result.tools[0].inputSchema;
  // Read by the server itself, before the engine: which command, the call more unfolds, look's picture and window.
  const server = ['cmd', 'id', 'detail', 'size'];
  assert.ok(Object.keys(properties).length > 30);
  const lost = Object.entries(properties).filter(([name, p]) => {
    if (server.includes(name)) return false;
    const values: unknown[] = p.enum ?? { string: ['x'], integer: [7], number: [7], boolean: [true], array: [[{ path: 'x' }]] }[p.type!]!;
    return !values.every((v) => properties.cmd.enum!.some((cmd) => JSON.stringify(engineArgs({ cmd, [name]: v }, 240_000)) !== JSON.stringify(engineArgs({ cmd }, 240_000))));
  }).map(([name]) => name);
  assert.deepEqual(lost, [], 'described to the agent, never passed to the engine');
});

test('new from=race by the tool makes the files kiln new --from race makes; an unknown one is an error', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kiln-mcpargs-'));
  const call = (args: object): { method: string; params: object } => ({ method: 'tools/call', params: { name: 'kiln', arguments: args } });
  const [made, nope] = await ask(cwd, [call({ cmd: 'new', file: 'tool', from: 'race' }), call({ cmd: 'new', file: 'nope', from: 'nope' })]);
  assert.match(made.result.content[0].text, /^ok created tool from race: .*race\.kiln/);
  const sh = spawnSync(process.execPath, [cli, 'new', 'shell', '--from', 'race'], { cwd, encoding: 'utf8' });
  assert.equal(sh.status, 0, sh.stderr);
  const files = (d: string): Record<string, string> => Object.fromEntries(readdirSync(join(cwd, d)).sort().map((f) => [f, readFileSync(join(cwd, d, f), 'base64')]));
  assert.deepEqual(files('tool'), files('shell'));
  assert.equal(nope.result.isError, true);
  assert.match(nope.result.content[0].text, /no starter template 'nope'; there are: platformer, runner, race, editor/);
  assert.equal(existsSync(join(cwd, 'nope')), false);
});

test('an argument no cmd has is an error that names the near one, and nothing is run', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kiln-mcpargs-'));
  const call = (args: object): { method: string; params: object } => ({ method: 'tools/call', params: { name: 'kiln', arguments: args } });
  const [form, idle, plain] = await ask(cwd, [
    call({ cmd: 'new', file: 'a', form: 'race' }),
    call({ cmd: 'new', file: 'b', ticks: 5 }),
    call({ cmd: 'new', file: 'c', view: false }),
  ]);
  assert.equal(form.result.isError, true);
  assert.equal(form.result.content[0].text, "E K002 there is no argument 'form' (hint: did you mean 'from'? new takes file from)\ncall again: {\"cmd\":\"new\",\"file\":\"a\",\"from\":\"race\"}\nfail nothing was run\n");
  assert.equal(existsSync(join(cwd, 'a')), false);
  // One that this cmd does not read: the answer, and a line that says so.
  assert.equal(idle.result.isError, false);
  assert.match(idle.result.content[0].text, /^note: new does not read ticks: left out \(new takes file from\)\nok created b: /);
  assert.match(plain.result.content[0].text, /^ok created c: /);
});

test('what a call is told of its arguments: look as text is a run, a folder is tested with its own inputs', () => {
  assert.deepEqual(argsSaid({ cmd: 'run', file: 'x', ticks: 1, watch: 'a.pos', at: '1' }), {});
  assert.match(argsSaid({ cmd: 'look', file: 'x', set: '1 a pos x=1' }).note!, /^note: look does not read set: /);
  assert.deepEqual(argsSaid({ cmd: 'look', file: 'x', detail: 'text', set: '1 a pos x=1' }), {});
  assert.match(argsSaid({ cmd: 'test', file: tmpdir(), input_file: 'x' }).note!, /^note: test of a folder does not read input_file: /);
  assert.deepEqual(argsSaid({ cmd: 'nope', form: 1 }), {}, 'the engine says what the cmds are');
  assert.equal(noted('run', 'a\nok\n', 'note: n'), 'a\nnote: n\nok\n');
  assert.equal(noted('guide', 'a\nb\n', 'note: n'), 'note: n\na\nb\n');
});

// The list is right where it matters: what it says a cmd does not read changes nothing in its answer.
test('an argument said to be left out changes no answer', async () => {
  const [list] = await ask(tmpdir(), [{ method: 'tools/list' }]);
  const names = Object.keys(list.result.tools[0].inputSchema.properties).filter((k) => k !== 'cmd');
  const all = new Set(Object.values(READS).join(' ').split(' '));
  assert.deepEqual(names.filter((k) => !all.has(k)), [], 'described, but in no list');
  assert.deepEqual(COMMANDS.filter((c) => !Object.hasOwn(READS, c)), []);
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mcpargs-'));
  for (const f of ['maze.kiln', 'maze.input']) copyFileSync(fileURLToPath(new URL(`../examples/${f}`, import.meta.url)), join(dir, f));
  const file = join(dir, 'maze.kiln'), input_file = join(dir, 'maze.input');
  const base: Record<string, object> = {
    check: { file }, run: { file, ticks: 9 }, test: { file, input_file }, solve: { file }, tune: { file, input_file, what: 'player.ctrl.speed', min: 3, max: 5 },
    vary: { file, input_file, set: 'player.ctrl.speed=3,4' }, schema: { focus: 'box' }, guide: { topic: 'ui' }, diff: { file, against: input_file }, done: { file: dir }, map: { file: dir },
    fuzz: { file, runs: 2, ticks: 30 }, synctest: { file, ticks: 30 }, try: { file, code: 'w.tick', at: '3', ticks: 9 },
  };
  const value: Record<string, unknown> = {
    from: 'race', input: '3 right down', input_file, topic: 'physics', edition: 'lite', ticks: 7, step: 9, what: 'player.pos.x', min: 1, max: 2, view: true, top: true, observe: true, events: true,
    before: input_file, follow: true, files: [{ path: 'maze.input', content: '' }], edits: [], mode: 'keep', watch: 'player.pos', at: '2', code: 'w', against: file, budget: 30, out: join(dir, 'out'), solve: true, focus: 'pos', test: true,
  };
  // Times and thread counts differ from run to run.
  const plain = (t: string): string => t.replace(/\b[\d.]+ ?(ms|s)\b/g, 'T').replace(/threads=\d+/g, '');
  for (const [cmd, args] of Object.entries(base)) {
    const reads = READS[cmd].split(' '), r = await command(cmd, engineArgs({ cmd, ...args }, 240_000)), want = plain(r.text);
    assert.notEqual(r.code, 2, `${cmd}: ${r.text}`);
    for (const k of Object.keys(value).filter((k) => !reads.includes(k))) {
      const got = plain((await command(cmd, engineArgs({ cmd, ...args, [k]: value[k] }, 240_000))).text);
      // Or the cmd refuses it itself, in words.
      if (!got.startsWith(`E K002 ${cmd} does not take ${k}`)) assert.equal(got, want, `${cmd} ${k}=`);
    }
  }
  assert.equal(existsSync(join(dir, 'out')), false);
});
