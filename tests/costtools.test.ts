// The tools that say what a run cost and what it bought: where the tokens went, how well the
// cache did, the ledger's price per success, the runner's contract, escalation and routing,
// pictures folded before a judge pays for them, and batch requests. No model is called here.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { attribute, cacheReport, priceOf, requests } from '../scripts/agentcost.ts';
import { argv, classify, handOn, ladder, main as agentrun, route, stepEnv } from '../scripts/agentrun.ts';
import { packetText, sameFrames } from '../scripts/autojudge.ts';
import { batchUsd, clientOptions, firstJson, idOf, imageTokens, ledgerRun, main as judgebatch, request, worstUsd } from '../scripts/batch/judgebatch.ts';
import { summarize } from '../scripts/ledger.ts';
import type { Run } from '../scripts/ledger.ts';
import { encodePng } from '../src/png.ts';

const line = (o: unknown): string => JSON.stringify(o);
const png = (w: number, h: number, fill = 0): string => encodePng({ width: w, height: h, rgba: new Uint8Array(w * h * 4).fill(fill) }).toString('base64');

// A run of three requests: a guide read, a look with a picture, a test.
const LOG = [
  line({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5' }),
  line({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, cache_creation_input_tokens: 20000, cache_read_input_tokens: 0, output_tokens: 50 }, content: [{ type: 'tool_use', id: 't1', name: 'mcp__kiln__kiln', input: { cmd: 'guide' } }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'x'.repeat(6000) }] }] } }),
  line({ type: 'assistant', message: { id: 'm2', usage: { input_tokens: 5, cache_creation_input_tokens: 1600, cache_read_input_tokens: 20000, output_tokens: 80 }, content: [{ type: 'tool_use', id: 't2', name: 'mcp__kiln__kiln', input: { cmd: 'look' } }] } }),
  line({ type: 'assistant', message: { id: 'm2', usage: { input_tokens: 5, cache_creation_input_tokens: 1600, cache_read_input_tokens: 20000, output_tokens: 80 }, content: [{ type: 'text', text: 'same response, second line' }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: 'ok look' }, { type: 'image', source: { type: 'base64', data: png(960, 600) } }] }] } }),
  line({ type: 'assistant', message: { id: 'm3', usage: { input_tokens: 5, cache_creation_input_tokens: 21000, cache_read_input_tokens: 1000, output_tokens: 40 }, content: [{ type: 'tool_use', id: 't3', name: 'Read', input: { file_path: '/runs/x/game/level1.kiln' } }] } }),
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: 'entity a\n' }] } }),
  line({ type: 'result', subtype: 'success', num_turns: 3, duration_ms: 9000, total_cost_usd: 0.2, usage: {} }),
].join('\n');

test('agentcost: requests are counted once each, the cache is read against what was written, and a reset is seen', () => {
  const rs = requests(LOG);
  assert.equal(rs.length, 3, 'the two lines of response m2 are one request');
  const k = cacheReport(LOG);
  assert.equal(k.read, 21000);
  assert.equal(k.written, 42600);
  assert.equal(k.resets, 1, 'm3 read 1,000 of the 21,600 m2 had cached');
  assert.ok(Math.abs(k.hitRate - 21000 / (20 + 42600 + 21000)) < 1e-9);
  // Sonnet 5.5: $2 input, writes taken as 1-hour (2x), reads $0.10, output $10 per million.
  const want = (20 * 2 + 42600 * 4 + 21000 * 0.1 + 170 * 10) / 1e6;
  assert.ok(Math.abs(k.usd - want) < 1e-9, `${k.usd} against ${want}`);
  assert.ok(k.usdWithoutCache > 0 && priceOf('claude-opus-5-5-20990101')?.input === 4);
});

test('agentcost: a model has its own price, dated or not; an ID that is not in the list has none', () => {
  assert.deepEqual(priceOf('claude-opus-5-6'), { input: 4, output: 20, read: 0.2 });
  assert.deepEqual(priceOf('claude-sonnet-5-6-20261201'), { input: 2, output: 10, read: 0.1 });
  assert.deepEqual(priceOf('claude-opus-5'), { input: 5, output: 25, read: 0.5 });
  for (const m of ['claude-opus-5-7', 'claude-opus-5-6-fast', 'claude-sonnet-5-60', '']) assert.equal(priceOf(m), undefined, m);
});

test('agentcost: answers are put to the tool that gave them, with what reading them again costs', () => {
  const a = attribute(LOG);
  const by = Object.fromEntries(a.byTool.map((s) => [s.key, s]));
  assert.equal(by['kiln guide'].tokens, 1500, '6,000 characters at 4 a token');
  assert.equal(by['kiln guide'].rent, 1500 * 2, 'read again by the two requests after it');
  assert.equal(by['kiln look'].images, 1);
  assert.equal(by['kiln look'].tokens, 2 + 768, 'the text, and 960x600 / 750 for the picture');
  assert.equal(by.Read.rent, 0, 'nothing came after the last answer');
  assert.deepEqual(a.byFile.map((s) => s.key), ['game/level1.kiln']);
  assert.equal(a.largest[0].key, 'kiln guide');
});

test('ledger: the price of a success counts only runs whose success is known, and says when there is none', () => {
  const run = (usd: number, done: boolean | null, judge: Run['judge'] = null, model = 'claude-sonnet-5-5'): Run => ({ date: '', spec: 'H3', setup: 'kiln', engine: 'e', model, effort: 'medium', usd, turns: 1, output: null, seconds: null, failures: null, done, judge });
  const [g] = summarize([run(1, true, 'pass'), run(1, false, 'fail'), run(2, null)], ['spec']);
  assert.deepEqual([g.runs, g.done, g.doneKnown, g.judgedPass, g.judged], [3, 1, 2, 1, 2]);
  assert.equal(g.perDone, 2, 'two runs with a known done, $2, one passed');
  assert.equal(g.perJudged, 2);
  assert.equal(g.median, 1);
  assert.equal(summarize([run(1, false)], ['spec'])[0].perDone, Infinity);
  assert.equal(summarize([run(1, null)], ['spec'])[0].perDone, null);
});

test('ledger: judge runs of two protocols never share a group; builds do', () => {
  const run = (setup: string, source: string, usd: number): Run => ({ date: '', spec: 'S4', setup, engine: 'e', model: 'm', effort: 'medium', usd, turns: 1, output: null, seconds: null, failures: null, done: null, judge: null, source });
  const runs = [run('judge-kiln-trial', 'ttvg-v1.3', 1), run('judge-kiln-trial', 'ttvg-v1.4', 3), run('kiln', 'ttvg-v1.3', 5), run('kiln', 'ttvg-v1.4', 7)];
  assert.deepEqual(summarize(runs, ['spec', 'setup']).map((g) => [g.key, g.runs, g.median]), [['S4 judge-kiln-trial @v1.3', 1, 1], ['S4 judge-kiln-trial @v1.4', 1, 3], ['S4 kiln', 2, 6]]);
  assert.deepEqual(summarize(runs, ['source']).map((g) => g.key), ['ttvg-v1.3', 'ttvg-v1.4']);
});

test('agentrun: the ladder, the class of a spec, routing by price per done pass, and the hand-on words', () => {
  assert.deepEqual(ladder('sonnet:medium, opus'), [{ model: 'claude-sonnet-5-6', effort: 'medium' }, { model: 'claude-opus-5-6', effort: 'medium' }]);
  assert.deepEqual(ladder('sonnet55:medium,opus55:high,claude-opus-5-5').map((x) => x.model), ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5-5']);
  for (const m of ['fable', 'opus-5.6', 'sonet:low']) assert.throws(() => ladder(m), /^Error: E K002 unknown model/);
  assert.equal(classify('A small 3D game: a ball rolls down a ramp.'), '3d-physics');
  assert.equal(classify('Three lives and a timer; gravity flips.'), 'rules');
  assert.equal(classify('Walk to the exit.'), '2d');
  const rungs = ladder('haiku:medium,sonnet55:medium');
  const r = (model: string, usd: number, done: boolean): Run => ({ date: '', spec: 'X', class: '2d', setup: 'kiln', engine: 'e', model, effort: 'medium', usd, turns: 1, output: null, seconds: null, failures: null, done, judge: null });
  // Haiku is cheaper a run but passes one in four: $0.40 a pass. Sonnet passes both: $0.30 a pass.
  const runs = [r('claude-haiku-5-5', 0.1, true), r('claude-haiku-5-5', 0.1, false), r('claude-haiku-5-5', 0.1, false), r('claude-haiku-5-5', 0.1, false), r('claude-sonnet-5-5', 0.3, true), r('claude-sonnet-5-5', 0.3, true)];
  assert.equal(route(rungs, '2d', runs).at, 1);
  assert.equal(route(rungs, '3d-physics', runs).at, 0, 'no runs of that class: the first rung');
  assert.match(handOn('FAIL test: scenes=2\nfail done open=test', 'Build it.'), /^Build it\.\n\nAnother agent .*\nFAIL test: scenes=2\nfail done open=test\nFinish it/s);
  const a = argv(rungs[1], 'P', '{}', 8);
  for (const f of ['--setting-sources', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands']) assert.ok(a.includes(f), f);
  assert.equal(a[a.indexOf('--setting-sources') + 1], '', 'no user or project settings reach a run');
  assert.equal(a[a.indexOf('--allowedTools') + 1], 'mcp__kiln__kiln');
});

test('agentrun --dry: what would run, and nothing spent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-run-'));
  writeFileSync(join(dir, 'spec.md'), '# S\nA 3D ball rolls.\n');
  const said: string[] = [];
  assert.equal(await agentrun(['--spec', join(dir, 'spec.md'), '--out', join(dir, 'runs'), '--models', 'sonnet:medium,opus:high', '--repeat', '2', '--dry'], (s) => said.push(s)), 0);
  assert.match(said[0], /class 3d-physics; start claude-sonnet-5-6:medium .*2 run\(s\).*at most 2 step\(s\)/);
  assert.equal(said.filter((s) => /^ {2}step 2: .*--model claude-opus-5-6 --effort high/.test(s)).length, 2);
  assert.equal(await agentrun(['--out', dir, '--dry'], (s) => said.push(s)), 2);
});

test('agentrun: a step does not inherit the shell\'s tool clock; a contract can set one', () => {
  const shell = { PATH: '/bin', MCP_TOOL_TIMEOUT: '60000' };
  assert.deepEqual(stepEnv({}, shell), { PATH: '/bin' });
  assert.deepEqual(stepEnv({ toolClock: 120 }, shell), { PATH: '/bin', MCP_TOOL_TIMEOUT: '120000' });
});

test('autojudge: a frame that shows what an earlier one shows is folded into it, and a blank frame is marked', () => {
  const flat = { width: 4, height: 4, rgba: new Uint8Array(64).fill(0) };
  const drawn = { width: 4, height: 4, rgba: new Uint8Array(64).fill(0) };
  drawn.rgba.set([255, 0, 0, 255], 20);
  const pics: Record<string, typeof flat> = { 'a@0.png': drawn, 'a@60.png': { ...drawn, rgba: drawn.rgba.slice() }, 'b@0.png': flat };
  const r = sameFrames([
    { file: 'a@0.png', what: 'scene `a.kiln` at tick 0, untouched' },
    { file: 'a@60.png', what: 'scene `a.kiln` at tick 60, replaying the input its agent saved' },
    { file: 'b@0.png', what: 'scene `b.kiln` at tick 0, untouched' },
    { file: '(none)', what: 'scene `c.kiln` could not be drawn' },
  ], (f) => pics[f] ?? null);
  assert.deepEqual(r.dropped, ['a@60.png']);
  assert.deepEqual(r.frames.map((f) => f.file), ['a@0.png', 'b@0.png', '(none)']);
  assert.match(r.frames[0].what, /; the same picture as at tick 60, replaying/);
  assert.match(r.frames[1].what, /\(one flat color: nothing is drawn\)$/);
});

test('judgebatch: a packet becomes one request, the shared words first and cacheable, the pictures after', async () => {
  const out = mkdtempSync(join(tmpdir(), 'kiln-batch-')), dir = join(out, 'H3-kiln-1');
  mkdirSync(dir);
  writeFileSync(join(dir, 'menu@0.png'), Buffer.from(png(8, 8), 'base64'));
  writeFileSync(join(dir, 'PACKET.md'), packetText({ id: 'H3/kiln-1', spec: 'H3' }, [{ n: 1, do: 'Start.', see: 'A menu.' }], [{ file: 'menu@0.png', what: 'scene `menu.kiln` at tick 0, untouched' }]));
  const r = request(dir) as { custom_id: string; params: any };
  assert.equal(r.custom_id, 'H3-kiln-1');
  assert.equal(r.params.model, 'claude-opus-5-5');
  assert.deepEqual(r.params.output_config, { effort: 'medium' });
  assert.deepEqual(r.params.system[0].cache_control, { type: 'ephemeral' });
  assert.match(r.params.system[0].text, /^# Judge this game from its pictures/);
  assert.match(r.params.system[0].text, /\| 1 \| Start\. \| A menu\. \|/);
  assert.doesNotMatch(r.params.system[0].text, /kiln-1|\.kiln`/, 'blinded as judgewith blinds');
  const content = r.params.messages[0].content;
  assert.deepEqual(content.map((b: any) => b.type), ['text', 'image', 'text']);
  assert.equal(content[0].text, 'picture 1: scene `menu` at tick 0, untouched');
  assert.equal(idOf('H3/kiln 1'), 'H3_kiln_1');
  assert.equal(firstJson('Sure: {"1":"pass"} because'), '{"1":"pass"}');
  assert.equal(firstJson('no idea'), '{}');
  assert.ok(Math.abs(batchUsd('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6 }) - 6) < 1e-9, 'half of $2 + $10');
  const said: string[] = [];
  assert.equal(await judgebatch(['requests', out], (s) => said.push(s)), 0);
  assert.equal(readFileSync(join(out, 'batch-requests.jsonl'), 'utf8').trim().split('\n').length, 1);
  writeFileSync(join(dir, 'answer.json'), JSON.stringify({ reply: 'x {"1":"fail"} y' }));
  assert.equal(await judgebatch(['answer', dir], (s) => said.push(s)), 0);
  assert.equal(said.at(-1), '{"1":"fail"}');
});

test('judgebatch submit: the worst cost is said first, and over a limit nothing is sent (no key, no SDK)', async () => {
  const out = mkdtempSync(join(tmpdir(), 'kiln-batch-'));
  for (const n of [1, 2]) {
    const dir = join(out, `H3-kiln-${n}`);
    mkdirSync(dir);
    writeFileSync(join(dir, 'menu@0.png'), Buffer.from(png(8, 8), 'base64'));
    writeFileSync(join(dir, 'PACKET.md'), packetText({ id: `H3/kiln-${n}`, spec: 'H3' }, [{ n: 1, do: 'Start.', see: 'A menu.' }], [{ file: 'menu@0.png', what: 'scene `menu.kiln` at tick 0, untouched' }]));
  }
  assert.equal(imageTokens(Buffer.from(png(8, 8), 'base64')), 1);
  assert.equal(imageTokens(Buffer.from('not a png')), 4784, 'unreadable counts as the most');
  const one = worstUsd(request(join(out, 'H3-kiln-1')));
  assert.ok(one > 0.08 && one < 0.09, `8000 tokens out at $10 is $0.08, the words a little more: ${one}`);
  const said: string[] = [];
  assert.equal(await judgebatch(['submit', out, '--max-packets', '1'], (s) => said.push(s)), 2);
  assert.match(said[0], /^2 packets, claude-opus-5-5: at most \$0\.1\d at batch price \(limit \$8, 1 packets\)$/);
  assert.match(said.at(-1)!, /^E K004 2 packets is more than --max-packets 1/);
  assert.equal(await judgebatch(['submit', out, '--max-usd', '0.05'], (s) => said.push(s)), 2);
  assert.match(said.at(-1)!, /^E K004 at most \$0\.\d+ is over --max-usd 0\.05: nothing sent/);
  assert.ok(!existsSync(join(out, 'batch.json')), 'nothing was sent');
  const run = ledgerRun({ id: 'msgbatch_1', model: 'claude-opus-5-5', spec: 'H3' }, { usd: 0.5, requests: 2, errored: 1, input: 10, output: 20, read: 30, written: 40 }, '2026-12-18');
  assert.deepEqual([run.spec, run.setup, run.model, run.effort, run.usd, run.turns, run.failures, run.source], ['H3', 'judge-batch', 'claude-opus-5-5', 'medium', 0.5, 2, 1, 'judgebatch']);
  assert.match(run.note!, /msgbatch_1: input 10, cache read 30, cache written 40, output 20/);
});

test('judgebatch: a key not scoped to a workspace names it in a header, only when ANTHROPIC_WORKSPACE_ID is set', () => {
  assert.deepEqual(clientOptions({ ANTHROPIC_WORKSPACE_ID: ' wrkspc_01 ' }), { defaultHeaders: { 'anthropic-workspace-id': 'wrkspc_01' } });
  assert.deepEqual(clientOptions({}), {});
  assert.deepEqual(clientOptions({ ANTHROPIC_WORKSPACE_ID: '' }), {});
});
