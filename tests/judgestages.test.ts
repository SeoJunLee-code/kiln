// The judging stage measurement (bench/judgestages.ts, card ③): a judge log's game runs are found with
// their plans as written at the time, kiln trial reports its stages without changing what it plays,
// and the table adds up to the round.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GROUPS, protocolOf, runsOf, table } from '../bench/judgestages.ts';
import type { Round } from '../bench/judgestages.ts';
import { trial } from '../src/trial.ts';
import type { Stages } from '../src/trial.ts';

const GAME = fileURLToPath(new URL('../proof/ttvg/v12/S1-kiln-3/run/game', import.meta.url));

test('judgestages: each run takes the plan as the judge last wrote it before the run (Write, then a heredoc), and its hashes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'judgestages-')), judge = join(dir, 'judge');
  mkdirSync(judge);
  const at = (s: number): string => new Date(Date.UTC(2026, 11, 17, 11, 0, s)).toISOString();
  const use = (id: string, name: string, input: object, s: number): string => JSON.stringify({ type: 'assistant', timestamp: at(s), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const answer = (id: string, text: string, s: number, err = false): string => JSON.stringify({ type: 'user', timestamp: at(s), message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: err }] } });
  const log = [
    use('a', 'Write', { file_path: join(judge, 'p1.json'), content: '{"end": 1000, "shots": [0], "events": []}' }, 0),
    use('b', 'Bash', { command: 'node trial.mjs --plan p1.json --out o1 | tail' }, 1),
    answer('b', 'shot t=0 tick=1 hash=aaaa1111 "Title"  shot-000000.png\nline t=500 (900) tick=54 hash=bbbb2222 "x"', 9),
    use('c', 'Bash', { command: "cat > p1.json <<'E'\n{\"end\": 2000, \"shots\": [0], \"events\": []}\nE\nnode trial.mjs --plan p1.json --out o2" }, 10),
    answer('c', 'ok', 14),
    use('d', 'Bash', { command: 'node play.mjs --plan p9.json --out o9' }, 15),
    answer('d', 'This command requires approval', 15, true),
  ].join('\n');
  const file = join(dir, 'judge-0.jsonl');
  writeFileSync(file, log + '\n');
  const runs = runsOf(file);
  assert.equal(runs.length, 2, 'a call that never ran is not a run');
  assert.equal(runs[0].kind, 'trial');
  assert.equal(JSON.parse(runs[0].planText!).end, 1000);
  assert.equal(runs[0].recordedMs, 8000);
  assert.deepEqual([...runs[0].recordedShots], [[0, 'aaaa1111'], [500, 'bbbb2222']]);
  assert.equal(JSON.parse(runs[1].planText!).end, 2000);
  assert.equal(runs[1].from, 'log');
});

test('judgestages: logs judged by two protocols are not averaged together', () => {
  const dir = mkdtempSync(join(tmpdir(), 'judgestages-mix-')), log = (name: string, file: string, protocol: string): string => {
    mkdirSync(join(dir, name)); writeFileSync(join(dir, name, file), JSON.stringify({ protocol })); writeFileSync(join(dir, name, 'judge.jsonl'), '');
    return join(dir, name, 'judge.jsonl');
  };
  const a = log('a', 'series.json', 'v1.3'), b = log('b', 'run.json', 'v1.4');
  assert.deepEqual([protocolOf(a), protocolOf(b), protocolOf(join(dir, 'none', 'judge.jsonl'))], ['v1.3', 'v1.4', undefined]);
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../bench/judgestages.ts', import.meta.url)), a, b], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /more than one protocol \(v1\.3, v1\.4\)/);
});

test('judgestages: kiln trial reports where its time went and plays the same play with the stages on', async () => {
  const plan = { end: 3000, shots: [0, 2900], every: 1000, events: [{ t: 1000, press: 'Enter' }] };
  const st: Stages = {};
  const a = await trial(GAME, plan, mkdtempSync(join(tmpdir(), 'kiln-trial-')), { pictures: false, stages: st });
  const b = await trial(GAME, plan, mkdtempSync(join(tmpdir(), 'kiln-trial-')), { pictures: false });
  assert.equal(a.evidence.end.hash, b.evidence.end.hash);
  assert.deepEqual(a.lines, b.lines);
  for (const k of ['game.open', 'player.open', 'sim', 'screen', 'evidence', 'write']) assert.ok(st[k] >= 0, k);
  const inside = Object.values(st).reduce((x, y) => x + y, 0);
  assert.ok(inside <= a.ms + 1, `${inside} ms of stages in ${a.ms} ms`);
});

test('judgestages: the table splits a round into model, harness and tool stages that add up', () => {
  const r: Round = {
    log: 'S/judge-0', engine: 'abc', seconds: 100, model: 40, tools: 50, recorded: { trial: 40, play: 10, otherShell: 0, otherTools: 0 },
    runs: 2, fromLog: 2, missing: 0, matched: 3, compared: 3, localWall: 20, spread: 0.05, reps: [20, 20, 21],
    local: { seek: 5, 'page.shot': 3, 'node.exit': 2, 'play.realtime': 4, 'play.build+browser': 1 },
  };
  const t = table([r]);
  assert.match(t, /\| 모델 대기 \(판정 로그\) \| 40\.0 \| 40\.0% \|/);
  assert.match(t, /\| — seek \(엔진이 장면을 찾는 탐색\) \| 20\.0 \| 20\.0% \|/); // 5 of 10 local trial seconds -> half of the 40 recorded
  assert.match(t, /\| — play box: 실시간 재생 .* \| 8\.0 \| 8\.0% \|/);
  assert.ok(GROUPS.every(([, keys]) => keys.length));
});
