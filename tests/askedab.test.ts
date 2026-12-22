// The on/off trial of done's first line (scripts/askedab.ts, docs/EXP-ASKED-2026-12-22.ko.md): what it would run, and how
// it counts. Nothing here sends anything.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { caught, plan, wrote } from '../scripts/askedab.ts';
import { command } from '../src/commands.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));

test('asked: six games, each once with the line and once without, the same by the same seed, and all of them here', () => {
  const p = plan();
  assert.deepEqual(p, plan());
  assert.deepEqual(p.map((x) => `${x.game} ${x.arm}`), ['S1-1 on', 'S1-1 off', 'S1-3 on', 'S1-3 off', 'S1-2 off', 'S1-2 on', 'S4-4 off', 'S4-4 on', 'S4-1 on', 'S4-1 off', 'S4-2 off', 'S4-2 on'], 'as the rules have it');
  for (const x of p) assert.ok(existsSync(root(`proof/asked-ab/start/${x.game}/SPEC.md`)), x.game);
});

test('asked: a dry run names every call, only the off arm has the variable, and it is within the cap', () => {
  const r = spawnSync(process.execPath, ['--no-warnings', root('scripts/askedab.ts'), 'run', '--out', join(tmpdir(), 'none'), '--dry'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const runs = r.stdout.split('\n# ').filter((x) => /^(# )?S\d-\d (on|off)/.test(x));
  assert.equal(r.stdout.match(/--max-budget-usd 0\.25/g)?.length, 12);
  assert.equal(r.stdout.match(/KILN_TRIAL_UNASKED/g)?.length, 6);
  assert.ok(runs.length === 12 && /at most \$3\.00/.test(r.stdout), r.stdout.slice(-200));
});

test('asked: with the variable done says nothing of the request, and all else as without it', async () => {
  const file = root('proof/asked-ab/start/S4-2/game'), on = await command('done', { file, why: true });
  process.env.KILN_TRIAL_UNASKED = '1';
  try {
    const off = await command('done', { file, why: true });
    assert.match(on.text, /^ok done, but 9 of 9 lines of the request/);
    assert.doesNotMatch(off.text, /of the request/);
    assert.equal(off.code, on.code);
    assert.match(off.text, /^ok {3}check: /);
  } finally { delete process.env.KILN_TRIAL_UNASKED; }
});

test('asked: the starter’s expects are not the agent’s, and an expect that asks for the rule notices when it goes', async () => {
  assert.deepEqual(wrote(root('proof/asked-ab/start/S1-1/game')), { own: 1, starter: 40 });
  const dir = mkdtempSync(join(tmpdir(), 'kiln-askedab-test-')), scene = 'world hz=60\n\nentity t\n  timer 1 ring\nentity n\n  pin top\n  label Rings:_%\n  tally ring 0\nentity still\n  pos 0 0\n';
  writeFileSync(join(dir, 'a.kiln'), `${scene}\nexpect at 1 still.pos.x == 0\n`);
  const none = await caught(dir, 'x', 2);
  writeFileSync(join(dir, 'a.kiln'), `${scene}\nexpect at 70 n.tally.n == 1\n`);
  const both = await caught(dir, 'x', 2);
  assert.deepEqual([none, both], [{ met: 2, caught: 0 }, { met: 2, caught: 2 }]);
});
