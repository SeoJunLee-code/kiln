// The one agent run whose whole log is kept (proof/standard-agent/run1, 2026-12-17), held two ways.
// No model is called: this is a stored record replayed, not a new measurement.
// - What it cost: the log is read again, and must give the ledger's line; and the price worked out from
//   each request's tokens must be what the provider billed.
// The rows it stands beside stay at works in docs/PARITY.md: only new runs measure them.
// - What it did: every call the agent made to Kiln is sent again, in order, to today's MCP server in a
//   folder that starts as the agent's did. The engine must refuse what it refused then, let each repair
//   through, and end with `done` passing on the same game. An engine change that would have stopped this
//   agent on its way fails here even when the finished game still plays.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { cacheReport, cost, kilnFailed } from '../scripts/agentcost.ts';
import { readLedger } from '../scripts/ledger.ts';
import { command } from '../src/commands.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const RUN = root('proof/standard-agent/run1');
const LOG = gunzipSync(readFileSync(join(RUN, 'log-1.jsonl.gz'))).toString('utf8');

test('agent cost: the kept log gives the numbers the ledger and the run summary say', () => {
  const c = cost(LOG);
  const summary = JSON.parse(readFileSync(join(RUN, 'summary.json'), 'utf8'));
  const line = readLedger(root('bench/agent-runs.jsonl')).find((r) => r.spec === 'standard-agent' && r.date === summary.date);
  assert.ok(line, 'the run has no line in bench/agent-runs.jsonl');
  for (const [name, said] of [['summary.json', summary], ['the ledger', line]] as const) {
    for (const k of ['model', 'usd', 'turns', 'output', 'seconds', 'failures'] as const) assert.equal(c[k], said[k], `${k}: the log against ${name}`);
  }
  assert.ok(c.finished);
  assert.equal(c.interventions, 0, 'a person stepped in');
});

test('agent cost: the price worked out from each request is what the provider billed', () => {
  const c = cost(LOG), k = cacheReport(LOG);
  assert.equal(k.read, c.cacheRead);
  assert.equal(k.written, c.cacheWrite);
  assert.equal(k.input, c.input);
  assert.ok(k.priced && Math.abs(k.usd - c.usd) < 0.001, `$${k.usd} from the requests, $${c.usd} billed`);
});

interface Call { n: number; name: string; args: Record<string, any>; reply: string }
/** The agent's calls in the order made, each with the answer it got. */
function calls(log: string): Call[] {
  const out: Call[] = [], byId = new Map<string, Call>();
  for (const l of log.split('\n').filter(Boolean)) {
    const blocks = JSON.parse(l).message?.content;
    for (const b of Array.isArray(blocks) ? blocks : []) {
      if (b.type === 'tool_use') { const c = { n: out.length + 1, name: b.name, args: b.input, reply: '' }; out.push(c); byId.set(b.id, c); }
      if (b.type === 'tool_result') byId.get(b.tool_use_id)!.reply = typeof b.content === 'string' ? b.content : b.content.map((x: { text?: string }) => x.text ?? '').join('');
    }
  }
  return out;
}

/** Today's MCP server in `cwd`; ask() sends one call of its tool and gives the text of the answer. */
function server(cwd: string): { ask: (args: unknown) => Promise<string>; stop: () => void } {
  const p = spawn(process.execPath, [root('src/mcp.ts')], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, { ok: (s: string) => void; no: (e: Error) => void }>();
  createInterface({ input: p.stdout }).on('line', (l) => {
    const m = JSON.parse(l), w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w?.no(new Error(m.error.message));
    else w?.ok(m.result.content.map((x: { text?: string }) => x.text ?? '').join(''));
  });
  p.on('exit', () => { for (const w of waiting.values()) w.no(new Error('the server stopped')); });
  let id = 0;
  return {
    ask: (args) => new Promise((ok, no) => {
      waiting.set(++id, { ok, no });
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'kiln', arguments: args } }) + '\n');
    }),
    stop: () => { p.kill(); },
  };
}

// The solve that gave up after 60 s of searching: how far a search gets is the machine's speed, and the
// agent wrote its own input over the one it left, so it is not sent.
const GAVE_UP = 22;
// Refused then for a trap of the engine and answered now: a test of one scene left out the NAME.input beside it (2026-12-23).
const MENDED = [59];
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

test('agent run replayed: Kiln refuses what it refused, takes every repair, and the same game is done at the end', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-replay-')), game = join(dir, 'game');
  mkdirSync(game);
  copyFileSync(join(RUN, 'SPEC.md'), join(dir, 'SPEC.md'));
  assert.equal((await command('new', { file: game })).code, 0);
  // What `new` has made since then: the agent's folder had one scene and no input.
  for (const f of ['won.kiln', 'won.input']) rmSync(join(game, f));
  copyFileSync(join(RUN, 'game/hero.glb'), join(game, 'hero.glb'));
  const kiln = server(dir);
  try {
    const recorded = calls(LOG), refused: number[] = [], then: number[] = [];
    let last = '';
    for (const c of recorded) {
      if (c.name === 'Write') writeFileSync(join(game, c.args.file_path.split('/').at(-1)), c.args.content);
      if (c.name !== 'mcp__kiln__kiln' || c.args.cmd === 'guide' || c.n === GAVE_UP) continue;
      const now = await kiln.ask(c.args);
      if (kilnFailed(c.reply)) then.push(c.n);
      if (kilnFailed(now)) refused.push(c.n);
      assert.equal(kilnFailed(now), kilnFailed(c.reply) && !MENDED.includes(c.n), `call ${c.n} (${c.args.cmd}): it ${kilnFailed(c.reply) ? 'failed' : 'passed'} on 2026-12-17; today:\n${now}`);
      if (c.args.cmd === 'done') last = now;
    }
    assert.ok(then.length >= 5, `failures in the record: ${then}`);
    assert.deepEqual(refused, then.filter((n) => !MENDED.includes(n)));
    // Six then. The first title.kiln went beside the game that time, and was written again into it as game.kiln; now both are in it.
    assert.match(last, /^ok done scenes=7 first=game\.kiln/m);
    // What the replay leaves is the game the repository keeps. level3.input is solve's answer, which a better
    // search may change (`done` has just won the level with it); the .md and .json files are `kiln new`'s.
    for (const f of readdirSync(join(RUN, 'game'))) {
      if (!/\.(kiln|input)$/.test(f) || f === 'level3.input') continue;
      const text = (d: string): string => readFileSync(join(d, f), 'utf8').replace(/\r\n/g, '\n');
      assert.equal(text(game), text(join(RUN, 'game')), f);
    }
  } finally {
    kiln.stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
