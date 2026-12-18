// The three Lite demos (docs/DEMOS.md), rebuilt with new assets in proof/demos/: each passes its
// expects with its recorded input, needs nothing above Lite, ends where it ended when it was made
// (the hashes below, checked on every OS CI runs), and is won by `solve` from nothing.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const dir = (d: string): string => fileURLToPath(new URL(`../proof/demos/${d}`, import.meta.url));

// Per demo: the scenes `solve` must win, how it is asked, and the `test` lines with their final hash.
const DEMOS: { name: string; play: string[]; solve: { stepTicks?: number; maxStates?: number; budget?: number }; found?: string; lines: string[] }[] = [
  {
    name: 'dodge',
    play: ['play.kiln'],
    // The win is a timer event: nothing leads the search there, so it goes breadth first, and
    // 20-tick holds keep the states at each depth few enough to reach tick 1320 (47,410 states).
    // Bounded by a count of states, not by the clock: a loaded macOS runner reaches about 500 a
    // second, under half what a quiet machine does, and ran out of 90 s at 44,780. The 300 s is
    // only a guard against a hang; the answer is the same on every machine.
    solve: { stepTicks: 20, maxStates: 80000, budget: 300 },
    // So the bound is no looser than the clock was: the search takes the same states to the same answer.
    found: '320 down down\n340 down up\n640 right down\n660 right up\n860 left down\n880 left up\n1000 right down\n1020 right up\n1080 right down\n1100 right up\n1300 left down\n1320 left up\nok solved tick=1320 states=47410',
    lines: [
      'over.kiln ok tick=1 hash=c798d821 passed=1 failed=0 load=play.kiln',
      'play.kiln ok tick=1320 hash=bc4e8c8c passed=2 failed=0 load=win.kiln',
      'title.kiln ok tick=1 hash=baec8955 passed=1 failed=0 load=play.kiln',
      'title.space.input ok tick=1 hash=1619a322 passed=1 failed=0 load=play.kiln',
      'win.kiln ok tick=1 hash=b2230655 passed=1 failed=0 load=play.kiln',
    ],
  },
  {
    name: 'rpg',
    play: ['game.kiln'],
    solve: { budget: 90 },
    lines: [
      'game.kiln ok tick=400 hash=df95fa2f passed=16 failed=0',
      'game.flee.input ok tick=500 hash=87a28660 passed=7 failed=0',
      'game.key.input ok tick=200 hash=89b3a520 passed=6 failed=0',
      'game.lose.input ok tick=600 hash=7f7884e2 passed=8 failed=0',
    ],
  },
  {
    name: 'platformer',
    play: ['level1.kiln', 'level2.kiln', 'level3.kiln'],
    solve: { budget: 90 },
    lines: [
      'end.kiln ok tick=1 hash=060981f2 passed=1 failed=0',
      'level1.kiln ok tick=335 hash=626e93fc passed=4 failed=0 load=level2.kiln',
      'level2.kiln ok tick=451 hash=357add2c passed=5 failed=0 load=level3.kiln',
      'level3.kiln ok tick=342 hash=b74ae084 passed=5 failed=0 load=end.kiln',
      'test_gun.kiln ok tick=90 hash=34c88ec4 passed=4 failed=0',
      'test_gun.hurt.input ok tick=150 hash=d27b536f passed=4 failed=0',
      'test_jump.kiln ok tick=120 hash=e394b4c8 passed=2 failed=0',
      'test_jump.cut.input ok tick=60 hash=337dacde passed=3 failed=0',
      'test_jump.single.input ok tick=120 hash=ff6d9f01 passed=2 failed=0',
    ],
  },
];

for (const d of DEMOS) {
  test(`demo ${d.name}: every scene passes its expects, to the hashes it had when it was made`, async () => {
    const r = await command('test', { file: dir(d.name) });
    assert.equal(r.code, 0, r.text);
    for (const line of d.lines) assert.ok(r.text.includes(line), `missing: ${line}\n${r.text}`);
  });

  test(`demo ${d.name}: needs nothing above Lite, with no warnings`, async () => {
    const r = await command('check', { file: dir(d.name), edition: 'lite' });
    assert.equal(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /^W /m);
    assert.doesNotMatch(r.text, /warnings=[1-9]/);
  });

  for (const scene of d.play) {
    // The test waits out the solve's own clock guard and a little more.
    test(`demo ${d.name}: solve wins ${scene} from nothing`, { timeout: Math.max(120000, ((d.solve.budget ?? 0) + 30) * 1000) }, async () => {
      const file = `${dir(d.name)}/${scene}`;
      assert.ok(existsSync(file));
      const r = await command('solve', { file, ...d.solve });
      const last = r.text.trim().split('\n').at(-1) ?? '';
      assert.ok(r.code === 0 && last.startsWith('ok solved '), last);
      if (d.found) assert.equal(r.text.trim(), d.found);
    });
  }
}
