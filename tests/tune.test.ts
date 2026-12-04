// tune (src/solve.ts, BORROW row 4): a number of the scene is looked for instead of an input.
// The answer is the middle of the widest stretch of values for which every expect passes (or,
// with solve, for which solve finds an input), to the grain asked for.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { run } from '../src/run.ts';
import { tune } from '../src/solve.ts';
import type { TuneOptions } from '../src/solve.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const fixture = (name: string): string => root(`tests/fixtures/solve/${name}`);
/** A copy of a fixture in a folder of its own, for a test that writes. */
const copy = (name: string): string => {
  const to = join(mkdtempSync(join(tmpdir(), 'kiln-tune-')), name);
  copyFileSync(fixture(name), to);
  return to;
};
const tuned = (name: string, o: Omit<TuneOptions, 'file'>) => tune(readFileSync(fixture(name), 'utf8'), { file: fixture(name), ...o });

test('tune: a puck at a speed that never changes: the stretch that passes is worked out by hand, to the grain', async () => {
  // The puck (1 wide, from x=0) must overlap the goal (from x=10.005) by tick 60 and never touch
  // the wall (from x=19.995) by tick 120. At V units a second its right side is at 1+V after one
  // second and 1+2V after two: V > 9.005 and V < 9.4975, so to 0.01 it is 9.01 to 9.49, and the
  // middle of those is 9.25.
  const r = tuned('tune-slide.kiln', { what: 'puck.vel.x', min: 8, max: 10 });
  assert.equal(r.ok, true, r.note);
  assert.deepEqual([r.from, r.to, r.value], ['9.01', '9.49', '9.25']);
  assert.equal(r.was, '3');
  assert.equal(r.wasIn, false);
  assert.equal(r.set, '0 puck vel x=9.25');
  // The values next to the ends fail, each for its own expect.
  const at = (v: string) => r.tried.find((t) => t.value === v);
  assert.match(at('9')?.why ?? '9 not tried', /^reach puck goal by 60/);
  assert.match(at('9.5')?.why ?? '9.5 not tried', /^never puck wall/);
  // The command says the same, in lines an agent reads.
  const c = await command('tune', { file: fixture('tune-slide.kiln'), what: 'puck.vel.x', min: '8', max: '10' });
  assert.equal(c.code, 0, c.text);
  assert.equal(c.text, `tune puck.vel.x=9.25: the middle of 9.01 to 9.49, which pass (the scene has 3, which does not)\nset 0 puck vel x=9.25\nok tune value=9.25 from=9.01 to=9.49 runs=${r.runs}\n`);
});

test('tune: the values the solve report gives for the thrown ball, the cup and a whole number', () => {
  const arc = tuned('tune-arc.kiln', { what: 'ball.vel.x', min: 0, max: 20 });
  assert.deepEqual([arc.value, arc.from, arc.to, arc.runs], ['12.43', '10.18', '14.68', 32]);
  assert.deepEqual(tuned('tune-arc.kiln', { what: 'ball.vel.x', min: 0, max: 20 }), arc, 'the same twice');
  const coarse = tuned('tune-arc.kiln', { what: 'ball vel x', min: 0, max: 20, step: 0.25 });
  assert.deepEqual([coarse.value, coarse.from, coarse.to, coarse.runs], ['12.25', '10.25', '14.5', 23]);
  const wide = tuned('tune-arc.kiln', { what: 'ball.vel.x', min: -100, max: 100 });
  assert.deepEqual([wide.value, wide.runs], ['12.43', 39]);
  const cup = tuned('tune-arc.kiln', { what: 'cup.pos.x', min: 0, max: 20, step: 0.1 });
  assert.deepEqual([cup.value, cup.from, cup.to, cup.runs], ['2', '0.9', '3.2', 26]);
  const whole = tuned('tune-map.kiln', { what: 'clock.timer.on', min: 0, max: 1 });
  assert.deepEqual([whole.value, whole.runs], ['1', 2]);
  // The scene it writes differs in that one line, keeps its comment, and passes.
  const before = readFileSync(fixture('tune-arc.kiln'), 'utf8').split('\n'), after = arc.scene.split('\n');
  assert.equal(after.length, before.length);
  assert.deepEqual(after.filter((l, i) => l !== before[i]), ['  vel 12.43 -8   # the number to find is x']);
  assert.equal(run(arc.scene).ok, true);
});

test('tune: why nothing is found, and what is not a number of the scene', async () => {
  const none = tuned('tune-arc.kiln', { what: 'ball.vel.x', min: 0, max: 5 });
  assert.equal(none.ok, false);
  assert.match(none.note, /^no value of ball\.vel\.x from 0 to 5 passes \(17 tried\): at 0: event in by 240 -- events so far: none; at 5: /);
  const map = fixture('tune-map.kiln');
  const why = (o: Omit<TuneOptions, 'file'>): string => tuned('tune-map.kiln', o).note;
  assert.equal(why({ what: 'hero.vel.x', min: 0, max: 5 }), `'hero' has no entity lines in ${map} (spawned from a tile map) (hint: change its prefab in the scene file)`);
  assert.equal(why({ what: 'nobody.vel.x', min: 0, max: 5 }), "no entity 'nobody' in the scene");
  assert.equal(why({ what: 'clock.timer.speed', min: 0, max: 5 }), "unknown field 'timer.speed'");
  assert.equal(why({ what: 'clock.timer.event', min: 0, max: 5 }), 'timer.event is a text, not a number');
  assert.equal(why({ what: 'clock.timer', min: 0, max: 5 }), "'clock.timer' must be ENTITY.COMP.FIELD (e.g. ball.vel.y)");
  assert.equal(why({ what: 'clock.timer.seconds', min: 5, max: 0 }), 'min 5 is above max 0');
  assert.equal(why({ what: 'clock.timer.on', min: 0, max: 1, step: 0.5 }), 'timer.on is a whole number: min, max and step must be too');
  assert.equal(why({ what: 'clock.timer.seconds', min: 'a', max: 1 }), "'a' is not a number");
  assert.equal(why({ what: 'clock.timer.seconds', min: 0, max: 1, step: 0.00001 }), 'min, max and step take four decimal places at most');

  // The command: none passes is 1, with the why; what is not a number of the scene is 2.
  const arc = fixture('tune-arc.kiln');
  const fail = await command('tune', { file: arc, what: 'ball.vel.x', min: '0', max: '5' });
  assert.equal(fail.code, 1, fail.text);
  assert.match(fail.text, /^fail no value of ball\.vel\.x from 0 to 5 passes \(17 tried\): at 0: event in by 240 .* runs=17$/m);
  const bad = await command('tune', { file: arc, what: 'ball.vel.q', min: '0', max: '5' });
  assert.deepEqual(bad, { text: "E K002 tune: unknown field 'vel.q'\nfail runs=0\n", code: 2 });
  assert.equal((await command('tune', { file: arc, what: 'ball.vel.x' })).code, 2, 'no range');
  assert.equal((await command('tune', { file: arc, what: 'ball.vel.x', min: '0', max: '5', cuts: 0 })).code, 2);
  assert.equal((await command('tune', { scene: readFileSync(arc, 'utf8'), what: 'ball.vel.x', min: '0', max: '20', write: true })).code, 2, 'write needs a file');
});

test('tune --write: the value goes into the scene file, and test then passes', () => {
  const file = copy('tune-arc.kiln');
  assert.equal(spawnSync(process.execPath, [root('src/cli.ts'), 'test', file], { encoding: 'utf8' }).status, 1, 'the scene as it is fails');
  const r = spawnSync(process.execPath, [root('src/cli.ts'), 'tune', file, 'ball.vel.x', '--min', '0', '--max', '20', '--write'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^set 0 ball vel x=12\.43$/m);
  assert.match(r.stdout, /^ok tune value=12\.43 from=10\.18 to=14\.68 runs=32 wrote=tune-arc\.kiln$/m);
  assert.match(readFileSync(file, 'utf8'), /^ {2}vel 12\.43 -8 {3}# the number to find is x$/m);
  const t = spawnSync(process.execPath, [root('src/cli.ts'), 'test', file], { encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout);
  // --step on the command line is the grain, a number as a scene writes it; a bad one is said.
  const coarse = spawnSync(process.execPath, [root('src/cli.ts'), 'tune', fixture('tune-arc.kiln'), 'ball.vel.x', '--min', '0', '--max', '20', '--step', '0.25'], { encoding: 'utf8' });
  assert.match(coarse.stdout, /^ok tune value=12\.25 from=10\.25 to=14\.5 runs=23$/m);
  const bad = spawnSync(process.execPath, [root('src/cli.ts'), 'tune', fixture('tune-arc.kiln'), 'ball.vel.x', '--min', 'x', '--max', '20'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stdout, /^E K002 tune: 'x' is not a number$/m);
});

test('tune --solve: how hard the hero must jump for the level to have a solution', { timeout: 60000 }, async () => {
  const r = tuned('tune-jump.kiln', { what: 'hero.ctrl.jump', min: 10, max: 20, step: 0.5, solve: true, maxStates: 3000 });
  assert.deepEqual([r.ok, r.value, r.from, r.to, r.runs], [true, '17', '14', '20', 18]);
  assert.ok(r.input, 'the input found for the value');
  const c = await command('tune', { file: fixture('tune-jump.kiln'), what: 'hero.ctrl.jump', min: '10', max: '20', grain: '0.5', solve: true, maxStates: 3000 });
  assert.equal(c.code, 0, c.text);
  assert.match(c.text, /^input for 17:\n {2}\d+ /m);
  assert.match(c.text, /^ok tune value=17 from=14 to=20 runs=18$/m);
  // The input found passes the scene with the value written in.
  const played = await command('test', { scene: r.scene, input: r.input });
  assert.equal(played.code, 0, played.text);
});
