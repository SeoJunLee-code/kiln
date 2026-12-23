// The three Lite demos (docs/DEMOS.md), rebuilt with new assets in proof/demos/: each passes its
// expects with its recorded input, needs nothing above Lite, ends where it ended when it was made
// (the hashes below, checked on every OS CI runs), and is won by `solve` from nothing. The rest are rebuilt demos of Godot's.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const dir = (d: string): string => fileURLToPath(new URL(`../proof/demos/${d}`, import.meta.url));

// Per demo: the scenes `solve` must win, how it is asked, and the `test` lines with their final hash.
const DEMOS: { name: string; play: string[]; solve: { stepTicks?: number; maxStates?: number; budget?: number }; found: Record<string, string>; lines: string[] }[] = [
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
    found: { 'play.kiln': '320 down down\n340 down up\n640 right down\n660 right up\n860 left down\n880 left up\n1000 right down\n1020 right up\n1080 right down\n1100 right up\n1300 left down\n1320 left up\nok solved tick=1320 states=47410' },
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
    solve: { maxStates: 40000, budget: 300 },
    found: { 'game.kiln': '0 right down\n5 right up\n10 right down\n20 right up\n25 right down\n30 right up\n30 down down\n35 down up\n35 next tap\n40 next tap\n45 right down\n50 right up\n55 right down\n65 right up\n70 up down\n80 up up\n85 right down\n90 right up\n95 right down\n105 right up\n110 right down\n115 right up\n115 down down\n120 down up\n120 next tap\n125 next tap\n130 next tap\n150 attack tap\n170 attack tap\n190 attack tap\n210 attack tap\nok solved tick=215 states=16152' },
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
    // Bounded by states and held to the answer, as dodge is and for its reason: on a macOS runner level1 took 18 s alone and 38 to 47 s
    // beside another solve, and ran out of 90 s three times in a day.
    solve: { maxStates: 40000, budget: 300 },
    found: { 'level1.kiln': '0 right down\n35 up down\n45 up up\n50 up down\n55 up up\n55 right up\n65 right down\n80 up down\n95 right up\n100 up up\n105 up down\n105 right down\n115 up up\n150 up down\n165 up up\n170 up down\n175 up up\n175 right up\n185 right down\n195 up down\n205 up up\n210 up down\n215 right up\n225 right down\n230 up up\n335 right up\nok solved tick=335 states=30623', 'level2.kiln': '0 right down\n20 up down\n25 up up\n30 up down\n35 up up\n35 right up\n45 right down\n65 up down\n70 up up\n75 up down\n80 up up\n80 right up\n90 right down\n110 up down\n115 up up\n130 up down\n135 right up\n145 up up\n145 right down\n170 right up\n170 up down\n180 right down\n195 up up\n200 right up\n200 up down\n225 up up\n235 up down\n255 up up\n260 up down\n265 right down\n270 up up\n330 up down\n335 up up\n345 up down\n350 up up\n350 right up\n360 right down\n365 right up\n375 right down\n450 right up\nok solved tick=451 states=33836', 'level3.kiln': '0 right down\n20 up down\n45 up up\n50 up down\n55 up up\n55 right up\n65 right down\n75 up down\n80 up up\n85 up down\n90 up up\n90 right up\n105 right down\n115 up down\n125 up up\n155 up down\n160 up up\n160 right up\n170 right down\n195 up down\n220 up up\n225 up down\n230 up up\n230 right up\n240 right down\n285 a down\n290 a up\n340 right up\nok solved tick=342 states=802' },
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
  // Shaders of the game's own (tests/shader.test.ts holds how they are drawn): nothing to win, a recorded run each.
  { name: 'spriteshaders', play: [], solve: {}, found: {}, lines: ['sprites.kiln ok tick=200 hash=287137d0 passed=4 failed=0'] },
  { name: 'screenshaders', play: [], solve: {}, found: {}, lines: ['screen.kiln ok tick=120 hash=6454c998 passed=3 failed=0'] },
  { name: 'skyshaders', play: [], solve: {}, found: {}, lines: ['sky.kiln ok tick=200 hash=4501a491 passed=4 failed=0'] },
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
      assert.equal(r.text.trim(), d.found[scene]);
    });
  }
}

// Bomber is a network game, so above Lite and not one for `solve`: its rules with both players' recorded input, and its end.
test('demos: bomber: names and Start reach both players, bombs take rocks and points, and the last rock ends it', async () => {
  const said = await command('test', { file: dir('bomber') });
  assert.equal(said.code, 0, said.text);
  assert.match(said.text, /bomber\.kiln ok tick=400 hash=30ea9ba8 passed=6 failed=0/);
  assert.match((await command('check', { file: `${dir('bomber')}/bomber.kiln` })).text, /^ok .* warnings=0/m);
  const { readFileSync } = await import('node:fs'), { run } = await import('../src/run.ts'), { loadMods } = await import('../src/load.ts');
  // The level with only the first rock left in it.
  const at = `${dir('bomber')}/bomber.kiln`, text = readFileSync(at, 'utf8'), cut = text.indexOf('#..r') + 4;
  const last = text.slice(0, cut) + text.slice(cut).replace(/^(?: {4}#|\.)[#.r]*$/gm, (l) => l.replace(/r/g, '.')).replace(/^[.r]*#$/m, (l) => l.replace(/r/g, '.')).replaceAll('rock1', '#rock');
  const w = run(last, { input: readFileSync(`${dir('bomber')}/bomber.input`, 'utf8'), ticks: 300, mods: await loadMods(last, at), file: at }).world;
  assert.equal(w.get(w.ids.get('result')!, 'label')!.text, 'The_winner_is_Ada');
});
