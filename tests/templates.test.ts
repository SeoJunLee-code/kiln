// Starter templates (`kiln new DIR --from NAME`, templates/NAME/): each is a whole game that a
// person can play at once and an agent can change. A new folder from each one checks in the lite
// edition with no warnings, passes `test` and `done`, has a title with the controls on screen,
// art and sound of its own, and an ASSETS.md row for each of them.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { newGame, STARTERS } from '../src/new.ts';

const root = mkdtempSync(join(tmpdir(), 'kiln-templates-'));

for (const name of Object.keys(STARTERS)) {
  test(`new --from ${name}: plays, passes test and done, shows its controls`, async () => {
    const dir = join(root, name);
    const files = newGame(dir, name);
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.mcp.json', 'kiln.json', 'ASSETS.md', 'CHECKS.md']) assert.ok(files.includes(f), `${f} in ${files}`);
    assert.match(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), new RegExp(`starter template \`${name}\``));

    const check = await command('check', { file: dir });
    assert.equal(check.code, 0, check.text);
    assert.doesNotMatch(check.text, /^.*\bW K\d+/m, check.text);
    assert.match(check.text, /^ok scenes=\d+ passed=(\d+) failed=0 edition=lite$/m);
    const t = await command('test', { file: dir });
    assert.equal(t.code, 0, t.text);
    // CHECKS.md: every row is shown by expects or left to a person, none forgotten (src/speccheck.ts).
    assert.match(t.text, /^checks CHECKS\.md: .* open=0 FAIL=0$/m, t.text);
    assert.doesNotMatch(t.text, /^W /m);
    const done = await command('done', { file: dir });
    assert.equal(done.code, 0, done.text);

    // The first scene tells a person how to play, and the game has its own pictures and sounds.
    const start = JSON.parse(readFileSync(join(dir, 'kiln.json'), 'utf8')).start as string;
    assert.match(readFileSync(join(dir, start), 'utf8'), /label .*(Space|Arrows|Up|Left|Click|Drag|Enter)/);
    const own = readdirSync(dir), assets = readFileSync(join(dir, 'ASSETS.md'), 'utf8');
    assert.ok(own.some((f) => f.endsWith('.wav')), 'a sound');
    assert.ok(own.some((f) => /\.(svg|obj|glb)$/.test(f)), 'a picture or a model');
    for (const f of own.filter((f) => /\.(svg|png|obj|glb|wav)$/.test(f))) assert.match(assets, new RegExp(`\`${f.replace('.', '\\.')}\``), `${f} in ASSETS.md`);
  });
}

test('new --from: an unknown template names the ones there are', () => {
  assert.throws(() => newGame(join(root, 'nope'), 'nope'), /no starter template 'nope'; there are: platformer, runner, race, editor/);
});

test('cmd=new (the MCP tool): an agent with no shell gets a template into its empty game folder', async () => {
  const dir = join(root, 'by-tool');
  const r = await command('new', { file: dir, from: 'editor' });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^ok created .* from editor: .*board\.kiln/m);
  assert.equal((await command('test', { file: dir })).code, 0);
  assert.equal((await command('new', { file: join(root, 'by-tool-2'), from: 'nope' })).code, 2);
});
