// scripts/wastereplay.ts and scripts/requestkinds.ts on a made-up record: what counts as a request with nothing left to do, and what a request is for.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { kinds } from '../scripts/requestkinds.ts';
import { Engine, gone, replay } from '../scripts/wastereplay.ts';
import type { Call } from '../scripts/wastereplay.ts';

const kiln = 'mcp__kiln__kiln', SCENE = 'world hz=60\nentity a\n  pos 0 0\nexpect at 5 a.pos.x == 0\n';
/** A stream-json log: one request a row, each call with the answer it got. */
function log(...rows: [name: string, input: object, answer: string][][]): string {
  let n = 0;
  const out: object[] = [{ type: 'system', subtype: 'init', cwd: '/was/run', model: 'claude-sonnet-5-5' }];
  rows.forEach((calls, r) => {
    const ids = calls.map(() => `t${n++}`), usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100, cache_creation_input_tokens: 5 };
    out.push({ type: 'assistant', message: { id: `m${r}`, model: 'claude-sonnet-5-5', usage, content: calls.map(([name, input], i) => ({ type: 'tool_use', id: ids[i], name, input })) } });
    out.push({ type: 'user', message: { content: calls.map(([, , a], i) => ({ type: 'tool_result', tool_use_id: ids[i], content: a })) } });
  });
  return out.map((x) => JSON.stringify(x)).join('\n');
}

test('requestkinds: a request is for the first thing it does; an edit of expects alone is a check, and what follows a failure is mending', () => {
  const its = kinds(log(
    [['Read', { file_path: 'a.kiln' }, 'x']],
    [['Edit', { file_path: 'a.kiln', old_string: '# x\n', new_string: 'expect at 5 a.pos.x == 0\n' }, 'x'], [kiln, { cmd: 'test' }, 'fail tick=5']],
    [['Edit', { file_path: 'a.kiln', old_string: 'pos 0', new_string: 'pos 1' }, 'x']],
    [[kiln, { cmd: 'test' }, 'ok tick=5']],
    [[kiln, { cmd: 'run', watch: 'a.pos' }, 'ok tick=5']]));
  assert.deepEqual(its.map((x) => [x.kind, x.first, x.mending]), [['only reads files', true, false], ['writes only checks', true, false], ['writes the game', false, true], ['asks only for a verdict', false, true], ['plays to see values', false, false]]);
});

test('wastereplay: two engines are asked each recorded call in the folder as it was, and the first one goes on with it', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url)), dir = mkdtempSync(join(tmpdir(), 'kiln-replaytest-')), at = join(dir, 'one');
  mkdirSync(join(at, 'run'), { recursive: true }); writeFileSync(join(at, 'run/SPEC.md'), '# A game\n');
  writeFileSync(join(at, 'log.jsonl'), log(
    [['Write', { file_path: '/was/run/game/a.kiln', content: SCENE }, 'x']],
    [[kiln, { cmd: 'test', file: 'game/a.kiln' }, 'ok tick=5 hash=1 passed=1 failed=0']],
    [['Edit', { file_path: '/was/run/game/a.kiln', old_string: 'pos 0 0', new_string: 'pos 1 0' }, 'x'], [kiln, { cmd: 'test', file: 'game/a.kiln' }, 'fail tick=5']]));
  const calls = await replay(join(at, 'log.jsonl'), root, root, join(dir, 'none'));
  assert.deepEqual(calls.filter((c) => c.kiln).map((c) => [c.req, c.was.bad, c.alike, c.was.text === c.now.text]), [[1, false, true, true], [2, true, true, true]]);
});

test('wastereplay: an engine that is ended is gone, so that its folder can be taken away (Windows keeps the folder a process runs in)', async () => {
  const engine = new Engine(fileURLToPath(new URL('..', import.meta.url)), mkdtempSync(join(tmpdir(), 'kiln-replaytest-')), {});
  assert.match((await engine.ask({ cmd: 'guide', topic: 'input' })).text, /INPUT/);
  await engine.end();
  assert.throws(() => process.kill(engine.pid, 0), { code: 'ESRCH' });
});

test('wastereplay: a request is spared only when every call of it asks for what was told, or mends what no longer fails', () => {
  const call = (req: number, cmd: string, args: object, was: string, now = was): Call => ({ req, cmd, args: { cmd, ...args }, kiln: !/^[A-Z]/.test(cmd), was: { text: was, bad: /^(E|fail)/.test(was) }, now: { text: now, bad: /^(E|fail)/.test(now) }, alike: true });
  const told = [call(0, 'guide', { topic: 'test' }, 'E K003 no', 'EXPECT\nrows'), call(1, 'Read', { file_path: 'a.ts' }, 'x'), call(2, 'guide', { topic: 'checks' }, 'rows')];
  assert.deepEqual(gone(told, 0), [2]);
  const mended = [call(0, 'test', { file: 'a.kiln' }, 'fail', 'ok tick=5'), call(1, 'Edit', { file_path: 'a.input' }, 'x'), call(2, 'test', { file: 'a.kiln' }, 'ok tick=5 hash=2')];
  assert.deepEqual(gone(mended, 0), [1, 2]);
  assert.deepEqual(gone([mended[0], call(1, 'Edit', { file_path: 'a.ts' }, 'x'), mended[2]], 0), [], 'a change of the game is work');
  assert.deepEqual(gone([call(0, 'test', {}, 'fail', 'fail'), mended[1], mended[2]], 0), [], 'and what still fails has to be mended');
});
