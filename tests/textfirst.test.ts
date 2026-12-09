// What a game-making agent reads says: fix from the text (check, test, solve) before opening a
// look picture, and a fix line is edits apply takes as they are. A picture costs far more of the
// agent's context than the line that already says what is wrong.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { guideText } from '../src/guide.ts';
import { newGame } from '../src/new.ts';

test('guide and a new game\'s AGENTS.md: text before pictures, fix lines go to apply', () => {
  const g = guideText();
  assert.match(g, /^fix \{"edits":\[\.\.\]\} +sure fixes: give them to apply as is$/m);
  assert.match(g, /fix what it reports\n +\(and solve's\) before opening a look picture\./);
  const dir = mkdtempSync(join(tmpdir(), 'kiln-textfirst-'));
  newGame(dir);
  const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
  assert.match(agents, /Fix from the text of `check`, `test` \(the expect lines\) and `solve` before you open a `look` picture\./);
  assert.match(agents, /a `fix \{"edits":\[\.\.\.\]\}` line is edits to give `apply` as they are/);
});
