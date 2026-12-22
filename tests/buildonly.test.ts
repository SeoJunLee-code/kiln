import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));

test('ttvg --build-only: one build at the level and cap asked, then done and test, and no judge', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-buildonly-')), claude = join(dir, 'claude'), out = join(dir, 'out'), ledger = join(dir, 'ledger.jsonl');
  // A stand-in for the model: it notes how it was called, writes a scene and says what it cost.
  writeFileSync(claude, `#!${process.execPath}
const fs = require('node:fs'), a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, a[a.indexOf('--effort') + 1] + ' ' + a[a.indexOf('--max-budget-usd') + 1] + '\\n');
fs.writeFileSync('game/a.kiln', 'entity a\\n  pos 0 0\\nexpect at 1 a.pos.x == 0\\n');
console.log(JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5', claude_code_version: '0.0.0' }));
console.log(JSON.stringify({ type: 'result', subtype: 'success', num_turns: 1, duration_ms: 1000, duration_api_ms: 900, total_cost_usd: 0.25, usage: { output_tokens: 10 } }));
`);
  chmodSync(claude, 0o755);
  const run = (rep: string, effort: string): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [root('scripts/ttvg.ts'), 'series', '--spec', 'S1', '--engine', 'kiln', '--rep', rep, '--out', out, '--claude', claude, '--build-only', '--build-effort', effort, '--build-usd', '0.40'],
    { encoding: 'utf8', env: { ...process.env, TTVG_SERIES_CAP: '0.80', TTVG_MONTH_CAP: '100000', KILN_LEDGER: ledger } });
  const low = run('1', 'low');
  assert.equal(low.status, 0, `${low.stdout}${low.stderr}`);
  const said = JSON.parse(/^TTVG-BUILD (.*)$/m.exec(String(low.stdout))![1]);
  assert.deepEqual([said.effort, said.usd, said.cut], ['low', 0.25, false]);
  assert.equal(typeof said.done.ok, 'boolean');
  assert.ok(!existsSync(join(out, 'S1-kiln-1', 'judge-0.jsonl')), 'no judge');
  assert.equal(JSON.parse(readFileSync(join(out, 'S1-kiln-1', 'series.json'), 'utf8')).build.effort, 'low');
  assert.equal(run('4', 'medium').status, 0);
  // $0.50 spent and $0.40 more would pass the cap of $0.80: refused before the model is called.
  const third = run('2', 'low');
  assert.equal(third.status, 1);
  assert.match(String(third.stdout), /^stop before build 0: series/m);
  assert.equal(readFileSync(join(dir, 'calls'), 'utf8'), 'low 0.40\nmedium 0.40\n'.replaceAll('0.40', '0.4'));
});
