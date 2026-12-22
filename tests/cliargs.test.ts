import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const run = (args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' });

test('an option given without its value is an error that names the option', () => {
  const options = ['--input', '--trace', '--out', '--before', '--edition', '--watch', '--at', '--code', '--against', '--focus', '--keep', '--set', '--spec'];
  for (const option of options) {
    const r = run(['run', 'game.kiln', option]);
    assert.equal(r.status, 2, option);
    assert.equal(r.stdout.trim(), `E K002 ${option} needs a value`, option);
  }
  for (const option of ['--step', '--min', '--max']) {
    const r = run(['tune', 'game.kiln', 'gravity', option]);
    assert.equal(r.status, 2, option);
    assert.equal(r.stdout.trim(), `E K002 ${option} needs a value`, option);
  }
  const fields = run(['schema', '--fields']);
  assert.equal(fields.status, 2);
  assert.equal(fields.stdout.trim(), 'E K002 --fields needs a value');
  const nextOption = run(['run', 'game.kiln', '--input', '--trace', 'trace.json']);
  assert.equal(nextOption.status, 2);
  assert.equal(nextOption.stdout.trim(), 'E K002 --input needs a value');
});
