// scripts/enginewaste.ts: what it calls a failure the engine is to blame for, and that a log's rows add up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cost } from '../scripts/agentcost.ts';
import { kind, waste, why } from '../scripts/enginewaste.ts';
import type { Waste } from '../scripts/enginewaste.ts';

test('enginewaste: a refusal is told by its code and words, a failed expect by why it failed', () => {
  assert.equal(kind("E K003 unknown guide topic 'test' (hint: valid: find share)"), "E K003 unknown guide topic '…'");
  assert.equal(kind('test run.fly.input E K111 game/run.fly.input:30 cannot parse \'expect at 1 a < b + 8.1\' (hint: forms)'), "E K111 cannot parse '…'");
  assert.equal(kind('FAIL a.kiln:7 at 60 g.life.gen == 1 -- actual 0'), 'an expect failed');
  const shown = 'FAIL a.kiln:65 at 2 l1.label.text == Press_Enter -- actual Press Enter; write expect at 2 l1.label.text == "Press Enter"';
  assert.equal(why(shown, false), 'the text shows on the screen as asked, but is written otherwise');
  assert.equal(why('FAIL a.kiln:39 at 1 best.label.text == Best:_0_m -- actual Best:_{game.run.best}_m', false), 'the text shows on the screen as asked, but is written otherwise');
  assert.equal(why('FAIL a.kiln:7 at 60 g.life.gen == 1 -- actual 0', true), 'the scene was tested without the NAME.input beside it');
  assert.equal(why('FAIL a.kiln:7 at 60 g.life.gen == 1 -- actual 0', false), 'the game or the line');
});

test('enginewaste: over a recorded run no row holds more dollars than the run was billed', () => {
  const file = fileURLToPath(new URL('../proof/ttvg/v12/S4-kiln-2/build-0.jsonl', import.meta.url)), log = readFileSync(file, 'utf8'), into: Waste = {};
  waste(file, log, into);
  for (const rows of Object.values(into)) assert.ok([...rows.values()].reduce((n, r) => n + r.usd, 0) < cost(log).usd);
  assert.ok([...into.answers.keys()].some((k) => k.startsWith('kiln guide')) && into.refused.size > 0);
});
