// schema with a name: only the components asked for, or one component's fields, so an agent that
// needs one line does not read the whole reference. Same lines as the full reference; a misspelt
// name is an error with its hint.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

test('schema COMP: the same line as the full reference, and nothing else', async () => {
  const all = (await command('schema', {})).text.split('\n');
  const r = await command('schema', { focus: 'vel,box' });
  assert.equal(r.code, 0);
  assert.deepEqual(r.text.trimEnd().split('\n'), [all.find((l) => l.startsWith('vel ')), all.find((l) => l.startsWith('box '))]);
  // A component with no fields is a line of its name alone.
  assert.equal((await command('schema', { focus: 'solid' })).text, `${all.find((l) => l.startsWith('solid '))}\n`);
});

test('schema COMP --fields: type and default of each, from the CLI and MCP alike', async () => {
  assert.equal((await command('schema', { focus: 'sky.fog' })).text, 'sky.fog fx =60\n');
  const cliOut = spawnSync(process.execPath, [cli, 'schema', 'pos', '--fields', 'x,z'], { encoding: 'utf8' });
  assert.equal(cliOut.status, 0);
  assert.equal(cliOut.stdout, 'pos.x fx (required)\npos.z fx =0\n');
  // Much shorter than the whole reference: the point of asking for one.
  const whole = spawnSync(process.execPath, [cli, 'schema'], { encoding: 'utf8' }).stdout;
  assert.ok(cliOut.stdout.length * 50 < whole.length);
});

test('schema with a misspelt name: an error with its hint, exit 2', async () => {
  const c = await command('schema', { focus: 'vell' });
  assert.equal(c.code, 2);
  assert.match(c.text, /^E K102 schema: unknown component 'vell' \(hint: did you mean 'vel'\?\)\nfail errors=1\n$/);
  const f = await command('schema', { focus: 'sky.blom' });
  assert.equal(f.code, 2);
  assert.match(f.text, /^E K103 schema: unknown field 'blom' on 'sky' \(hint: did you mean 'bloom'\?\)/);
  // A scene file and a component: the scene's scripts' components can be asked for too.
  const s = spawnSync(process.execPath, [cli, 'schema', fileURLToPath(new URL('../examples/patrol.kiln', import.meta.url)), 'patrol'], { encoding: 'utf8' });
  assert.equal(s.status, 0, s.stdout);
  assert.match(s.stdout, /^patrol min max speed {2}-- /);
  assert.equal(s.stdout.trimEnd().split('\n').length, 1);
});
