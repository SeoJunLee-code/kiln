// Every property the kiln tool offers an agent reaches the engine: one that is described but not
// passed on is taken and dropped without a word, as from= was (cmd=new made the bare starter
// scene whatever template was asked for, 2026-12-21).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { engineArgs } from '../src/mcpargs.ts';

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
  // Read by the server itself, before the engine: which command, the call more unfolds, look's picture.
  const server = ['cmd', 'id', 'detail'];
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
