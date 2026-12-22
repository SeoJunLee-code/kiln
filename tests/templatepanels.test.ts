import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { Game, Player } from '../src/prove.ts';
import { run } from '../src/run.ts';
import { labelText } from '../src/sim.ts';

const of = (name: string): string => fileURLToPath(new URL(`../templates/${name}`, import.meta.url));

test('templates: the runner\'s end panel says how far the run went, keeps the best, and says New best! only for one', async () => {
  const p = Player.open(await Game.open(of('runner'))), says = (): string => p.screen().texts().map((t) => t.text).join(' | ');
  const crash = (): string => { assert.ok(p.until((s) => !!s.text(/Run over/), 60), says()); p.wait(0.2); return says(); };
  p.tap('Enter');
  const first = crash();
  assert.match(first, /17 m\s+Coins: 1/);
  assert.match(first, /Best: 17 m/);
  assert.match(first, /New best!/);
  // The same run again is no further than the best.
  p.tap('Enter');
  assert.ok(p.until((s) => !s.text(/Run over/), 5), says());
  const second = crash();
  // (The coins, like the distance, are this run's.)
  assert.match(second, /17 m\s+Coins: 1.*Best: 17 m/);
  assert.doesNotMatch(second, /New best!/);
});

test('templates: the race\'s end panel says the place, the total and the laps of the race just driven', async () => {
  const p = Player.open(await Game.open(of('race'))), says = (): string => p.screen().texts().map((t) => t.text).join(' | ');
  p.tap('Enter');
  assert.ok(p.until((s) => !s.text(/Press Enter/), 5), says());
  let at = 0;
  for (const m of readFileSync(`${of('race')}/race.input`, 'utf8').matchAll(/^(\d+) (\w+) (down|up)$/gm)) {
    const key = `Arrow${m[2][0].toUpperCase()}${m[2].slice(1)}`;
    p.wait((Number(m[1]) - at) / 60);
    at = Number(m[1]);
    if (m[3] === 'down') p.keyDown(key); else p.keyUp(key);
  }
  assert.ok(p.until((s) => !!s.text(/Finished!/), 10), says());
  const total = Number(/1st place\s+Total (\d+\.\d) s/.exec(says())?.[1]), laps = (/Laps: ([\d. ]+)/.exec(says())?.[1] ?? '').trim().split(' ').map(Number);
  assert.equal(laps.length, 3, says());
  assert.equal(laps.reduce((a, b) => a + b, 0).toFixed(1), total.toFixed(1), says());
});

test('templates: who comes in second in the race reads so on its end panel', async () => {
  const text = (f: string): string => readFileSync(`${of('race')}/${f}`, 'utf8');
  for (const [first, place] of [[false, '1st'], [true, '2nd']] as const) {
    // The other car is over the line before the player's.
    const race = run(text('race.kiln'), { file: `${of('race')}/race.kiln`, input: text('race.input'), ticks: 2400, each: (w) => { if (first && w.tick === 2200) w.get(w.ids.get('rival')!, 'car')!.fin = 1900; } });
    assert.equal(race.load, 'finished.kiln');
    const { world } = run(text('finished.kiln'), { file: `${of('race')}/finished.kiln`, kept: race.kept, ticks: 1 });
    assert.match(labelText(world, world.ids.get('info')!), new RegExp(`^${place} place +Total 34\\.7 s$`));
  }
});

test('done: what the game\'s # judge notes leave to a person is said, and stops nothing', async () => {
  const r = await command('done', { file: of('runner') });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^not seen by any test, 1: check 11 \(title\.kiln:\d+\) how it looks, sounds and feels$/m);
});

test('the editor starter paints the same cells however quick the hand is', async () => {
  const file = fileURLToPath(new URL('../templates/editor/board.kiln', import.meta.url)), text = readFileSync(file, 'utf8'), mods = await loadMods(text, file);
  /** Pressed at (x, y) and drawn on by (dx, dy) in so many steps, over the same twelve ticks. */
  const drawn = (x: number, y: number, dx: number, dy: number, steps: number): string => {
    const moves = Array.from({ length: steps }, (_, i) => `${25 - steps + i} pointer ${x + (dx * (i + 1)) / steps} ${y + (dy * (i + 1)) / steps}`);
    const { world } = run(text, { file, mods, ticks: 30, input: `2 clear tap\n8 pointer ${x} ${y}\n10 mouse down\n${moves.join('\n')}\n26 mouse up` });
    return world.get(world.ids.get('board')!, 'tiles')!.rows as string;
  };
  for (const [x, y, dx, dy] of [[5.5, 5.5, 6, 0], [5.5, 5.5, 0, 6], [12.5, 9.5, -6, -6], [2.5, 8.5, -6, 0]] as const) {
    const quick = drawn(x, y, dx, dy, 1);
    assert.equal(quick, drawn(x, y, dx, dy, 12), `${dx} ${dy}`);
    assert.ok(quick.split('#').length > 3, `${dx} ${dy}`);
  }
});
