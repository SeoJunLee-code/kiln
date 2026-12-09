// A misspelt name that can only have meant one other comes with a fix: the edits apply takes as
// they are. check offers it and writes nothing; apply with it makes check pass. A name that could
// have meant two, or is too short to be sure of, gets the hint and no fix.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { fixes, only } from '../src/scene.ts';
import type { Diag } from '../src/scene.ts';

const TYPOS = `world hz=60

entity ball
  pos 0 0
  vell x=2
  box 1 1

entity wall
  pos 10 0
  box 1 1 dd=1
  solid

expect at 60 bal.pos.x > 1
expect at 60 ball.poss.x > 1
`;

const fixLine = (text: string): { edits: { path: string; old: string; new: string }[] } | undefined => {
  const l = text.split('\n').find((x) => /^(\S+\.kiln )?fix \{/.test(x));
  return l === undefined ? undefined : JSON.parse(l.slice(l.indexOf('{')));
};

test('fix: check offers edits, apply takes them, check passes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-fixes-'));
  const file = join(dir, 'a.kiln');
  writeFileSync(file, TYPOS);
  let r = await command('check', { file: dir });
  assert.equal(r.code, 2);
  // Offered, not made: the scene on disk is as it was.
  assert.equal(readFileSync(file, 'utf8'), TYPOS);
  let fix = fixLine(r.text);
  assert.ok(fix, r.text);
  assert.deepEqual(fix.edits.map((e) => e.new.trim()), ['vel x=2', 'box 1 1 d=1', 'expect at 60 ball.pos.x > 1']);
  // The expect lines are read once the scene is: a second round fixes the entity name.
  for (let round = 0; round < 3 && fix; round++) {
    r = await command('apply', { file: dir, edits: fix.edits, test: false });
    fix = fixLine(r.text);
  }
  assert.equal(fix, undefined, r.text);
  r = await command('check', { file: dir });
  assert.equal(r.code, 0, r.text);
  assert.match(readFileSync(file, 'utf8'), /^expect at 60 ball\.pos\.x > 1$/m);
});

test('fix: none when the name is not certain', async () => {
  // Two at the same distance, a short name two edits off, and an exact name: no candidate.
  assert.equal(only('ab', ['ax', 'ay']), undefined);
  assert.equal(only('pso', ['pos']), undefined);
  assert.equal(only('vel', ['vel', 'vec']), undefined);
  assert.equal(only('vell', ['vel', 'box']), 'vel');
  assert.equal(only('spirte', ['sprite']), 'sprite');
  // A scene whose only error has a hint but no certain fix prints no fix line.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-fixes-'));
  writeFileSync(join(dir, 'a.kiln'), 'entity a\n  pso 0 0\n');
  const r = await command('check', { file: dir });
  assert.match(r.text, /did you mean 'pos'/);
  assert.equal(fixLine(r.text), undefined, r.text);
});

test('fix: a line that is not unique takes the line above; a name found twice on it gets none', () => {
  const text = 'entity a\n  vell x=1\nentity b\n  vell x=1\n  tag vell vell=1\n';
  const d = (line: number): Diag => ({ code: 'K102', file: 'f', line, msg: '', fix: { from: 'vell', to: 'vel' } });
  assert.deepEqual(fixes([d(2), d(4)], 'f', text), [
    { path: 'f', old: 'entity a\n  vell x=1', new: 'entity a\n  vel x=1' },
    { path: 'f', old: 'entity b\n  vell x=1', new: 'entity b\n  vel x=1' },
  ]);
  assert.deepEqual(fixes([d(5)], 'f', text), []);
  // CRLF files: old is found in the file as it is.
  const crlf = 'entity a\r\n  vell x=1\r\n';
  const [e] = fixes([d(2)], 'f', crlf);
  assert.equal(e.old, '  vell x=1');
  assert.ok(crlf.includes(e.old));
});
