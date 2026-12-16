// A game made before `car` and `race` were the engine's defines its own of the same names in a
// script (TTVG S2 games of 2026-12-03 and 12-10). Those are the script's: the engine's driving
// leaves them alone (CI on Windows, 2026-12-16: it wrote its fields into the script's cars).
// Its own file: a script's definition replaces the engine's for the rest of the process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadMods } from '../src/load.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { BUILTIN, registry } from '../src/world.ts';

test('car: a script that defines its own car and race keeps them; the engine does not drive them', async () => {
  const file = fileURLToPath(new URL('../proof/compare/runs-2026-12-03/S2-1/game/race.kiln', import.meta.url));
  const text = readFileSync(file, 'utf8'), input = readFileSync(file.replace(/\.kiln$/, '.input'), 'utf8');
  await loadBackend(physicsOf(text), file);
  const mods = await loadMods(text, file);
  assert.notEqual(registry.get('car'), BUILTIN.get('car'), 'the script defined its own car');
  const w = run(text, { input, ticks: 600, mods, file }).world, me = w.ids.get('player')!;
  const car = w.get(me, 'car')!;
  // The engine's fields were never written into the script's car, nor its heading into the eye.
  assert.equal(Object.hasOwn(car, 'speed') || Object.hasOwn(car, 'dir'), false);
  assert.ok(!Number.isNaN(w.get(me, 'eye')!.turn as number));
  assert.ok((car.lap as number) >= 0 && (w.get(me, 'pos')!.x as number) !== 25.2 * 65536, 'the script drove it');
});
