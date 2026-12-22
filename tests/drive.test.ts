// Driving (src/car.ts, guide drive): `car` and `race`, and the S2-type game made with them
// (proof/ttvg/s2-min). TTVG v1.2 (2026-12-10): Kiln lost S2 0/3, its agents writing ~230 lines of
// driving by hand with the keys wrong. Each test names the spec line (proof/compare/sealed/S2.md,
// "The game") it holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { told } from '../src/proof/told.ts';
import { prove } from '../src/prove.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { labelText, overlap } from '../src/sim.ts';
import type { Vals, World } from '../src/world.ts';
import { usedParts } from '../src/build.ts';

// The race's cones and the jump's cone are rigid bodies (world physics=rapier).
await loadBackend('rapier', 'drive.test');
const GAME = fileURLToPath(new URL('../proof/ttvg/s2-min/game/', import.meta.url));
const n = (v: unknown): number => (v as number) / ONE;

/** A flat field 60 wide with a wall across its far end (z = -41) and a road down the middle. */
const FIELD = `world hz=60 gravity=0,20,0
entity ground
  pos -30 0 -40
  box 60 1 60
  solid
entity road
  pos -3 -0.01 -40
  box 6 0.01 60
  tag road
entity wall
  pos -30 -2 -41
  box 60 2 1
  solid
entity car
  pos -0.5 -0.6 10
  box 1 0.6 1
  vel
  body
  car road=road
  rot 0 axis=y
  eye 0 -3 6
`;

/** Run `scene` with the keys of `input`, and give `look(w)` the world after each tick. */
function drive(scene: string, input: string, ticks: number, look?: (w: World) => void): World {
  return run(scene, { input, ticks, each: look }).world;
}
const car = (w: World, name = 'car'): Vals => w.get(w.ids.get(name)!, 'car')!;
const pos = (w: World, name = 'car'): Vals => w.get(w.ids.get(name)!, 'pos')!;

test('car (S2 line 2): Up speeds up to a top speed; no key slows it to a stop; Down brakes, then reverses', () => {
  const speeds: number[] = [];
  drive(FIELD, '0 up down\n150 up up\n', 400, (w) => speeds.push(n(car(w).speed)));
  assert.ok(speeds[30] > 0 && speeds[60] > speeds[30] && speeds[90] > speeds[60], `speeds up: ${speeds[30]} ${speeds[60]} ${speeds[90]}`);
  assert.equal(speeds[110], 12);
  assert.equal(speeds[149], 12, 'never past the top');
  // Let go at 150: within three seconds it stands.
  assert.ok(speeds[150 + 180] === 0 && speeds[200] > 0, `coasting: ${speeds[200]} then ${speeds[330]}`);
  const back: number[] = [];
  drive(FIELD, '0 up down\n90 up up\n90 down down\n', 300, (w) => back.push(n(car(w).speed)));
  assert.ok(back[95] > 0 && back[95] < back[89], 'Down at speed brakes first');
  assert.ok(back[299] < 0 && back[299] >= -6, `then goes backwards, at most half the top: ${back[299]}`);
});

test('car (S2 lines 1, 2): it turns only while it moves, both ways; the model and the eye turn with it; the keys are not turned by the view', () => {
  let w = drive(FIELD, '0 left down\n', 120);
  assert.equal(car(w).dir, 0, 'Left at rest does not turn it');
  assert.equal(n(car(w).speed), 0);
  w = drive(FIELD, '0 up down\n60 right down\n90 right up\n', 120);
  const right = n(car(w).dir);
  assert.ok(right > 20 && right < 90, `right turns it right (towards +x): ${right}`);
  assert.equal(n(w.get(w.ids.get('car')!, 'eye')!.turn), (360 - right) % 360, 'the eye stays behind it');
  assert.equal(n(w.get(w.ids.get('car')!, 'rot')!.angle), 180 - right, 'the model faces its heading');
  assert.ok(n(pos(w).x) > 0, 'and it goes that way');
  w = drive(FIELD, '0 up down\n60 left down\n90 left up\n', 120);
  assert.ok(n(car(w).dir) > 270, `left turns it left: ${n(car(w).dir)}`);
  // The page turns the arrow keys by the view only for what walks by them (ctrl, drive): a car's
  // eye turns with it, and Up must stay Up (S2 v1.2: an eye turned 270 made Left drive the car).
  const view3 = readFileSync(fileURLToPath(new URL('../web/view3.ts', import.meta.url)), 'utf8');
  assert.match(view3, /face = !world\.has\(eyeId, 'car'\) && \(world\.comps\.get\('ctrl'\)\?\.size \|\| world\.comps\.get\('drive'\)\?\.size\)/);
});

test('car (S2 line 4): off the road its top speed is half', () => {
  const w = drive(FIELD.replace('car road=road', 'car road=road dir=90'), '0 up down\n', 300);
  assert.ok(n(pos(w).x) > 3, 'it left the road');
  assert.equal(n(car(w).speed), 6);
  // A road drawn as a floor plan counts the same: a cell that is not '.'.
  const tiled = FIELD.replace('entity road\n  pos -3 -0.01 -40\n  box 6 0.01 60\n  tag road', 'entity road\n  pos -4 -0.01 -40\n  tag road\n  tiles size=2 depth=0.01 plane=xz solid=X\n' + '    .rrr\n'.repeat(30));
  assert.equal(n(car(drive(tiled, '0 up down\n', 200)).speed), 12);
  assert.equal(n(car(drive(tiled.replace('car road=road', 'car road=road dir=90'), '0 up down\n', 300)).speed), 6);
});

test('car (S2 line 3): a wall stops it and turns it aside; it never passes through and never sticks', () => {
  let inside = false;
  const into = (w: World): void => { if (n(pos(w).z) < -40) inside = true; };
  let w = drive(FIELD, '0 up down\n', 400, into);
  assert.equal(n(pos(w).z), -40, 'head on: it stops at the wall');
  assert.equal(n(car(w).speed), 0);
  // Backing off works: not stuck.
  w = drive(FIELD, '0 up down\n400 up up\n400 down down\n', 520, into);
  assert.ok(n(pos(w).z) > -39, 'it backs away');
  // At a slant it slides along, turned to the wall's way, keeping some speed.
  w = drive(FIELD.replace('car road=road', 'car dir=20'), '0 up down\n', 400, into);
  assert.equal(n(pos(w).z), -40);
  assert.equal(n(car(w).dir), 90, 'turned along the wall');
  assert.ok(n(car(w).speed) > 5, `still going: ${n(car(w).speed)}`);
  assert.equal(inside, false, 'never inside the wall');
});

/** A straight along +x: a ramp 2 high, a gap 4 wide over a pit, the road on; a cone on the far side. */
const JUMP = `world hz=60 gravity=0,16 physics=rapier
entity near
  pos -20 0 -5
  box 42 1 10
  solid
entity far
  pos 26 0 -5
  box 80 1 10
  solid
entity ramp
  pos 16 -2 -5
  box 6 2 10
  poly 0,2,6,0,6,2
  solid
entity pit
  pos 22 6 -5
  box 4 1 10
  solid
entity spot
  pos 10 -1 -1
  box 2 1 2
entity cone
  pos 40 -0.9 -0.3
  box 0.6 0.9 0.6
  vel
  rigid density=0.2 damp=0.5 spin=0.5
entity car
  pos 0 -0.6 -0.6
  box 1.2 0.6 1.2
  vel
  body step=0.3
  car dir=90 low=3 back=spot
`;

test('car (S2 lines 5, 6): fast over the ramp it flies the gap; slow it drops in and is put back before the ramp, still, after a second; a cone is knocked away and stays', async () => {
  let w = drive(JUMP, '0 up down\n', 400);
  assert.ok(n(pos(w).x) > 40 && Math.abs(n(pos(w).y) + 0.6) < 0.01, `over the gap and on: x ${n(pos(w).x)} y ${n(pos(w).y)}`);
  const cone = pos(w, 'cone');
  assert.ok(n(cone.x) > 45, `the cone was knocked on: x ${n(cone.x)}`);
  // Where it came to rest it stays.
  const rest = drive(JUMP, '0 up down\n300 up up\n', 700), still = drive(JUMP, '0 up down\n300 up up\n', 900);
  assert.deepEqual([pos(rest, 'cone').x, pos(rest, 'cone').z], [pos(still, 'cone').x, pos(still, 'cone').z]);
  // Slow (a top speed of 4): over the ramp at a crawl.
  let fell = -1, back = -1;
  w = drive(JUMP.replace('car dir=90', 'car dir=90 top=4'), '0 up down\n', 600, (x) => {
    if (fell < 0 && n(pos(x).y) > 3) fell = x.tick;
    if (fell >= 0 && back < 0 && n(pos(x).x) < 16) back = x.tick;
  });
  assert.ok(fell > 0, 'it dropped into the gap');
  assert.ok(back - fell >= 50 && back - fell <= 70, `put back about a second later: ${fell} -> ${back}`);
  const at: number[] = [];
  drive(JUMP.replace('car dir=90', 'car dir=90 top=4'), '0 up down\n', back + 1, (x) => { if (x.tick === back) at.push(...[n(pos(x).x), n(pos(x).y), n(pos(x).z), n(car(x).speed)].map((v) => Math.round(v * 100) / 100)); });
  assert.deepEqual(at, [10.4, -0.6, -0.6, 0], 'just before the ramp, standing still');
});

test('race (S2 line 7): a lap counts only through every gate in order; back over the line and forwards again is no lap', () => {
  const scene = readFileSync(join(GAME, 'race.kiln'), 'utf8');
  let laps = 0;
  // After Go (tick 180) up over the line, back down over it, up over it again.
  const w = drive(scene, '180 up down\n260 up up\n260 down down\n420 down up\n420 up down\n520 up up\n', 600, (x) => { laps = x.events.filter((e) => e.name === 'lap' && e.a === 'player').length; });
  assert.ok(n(pos(w, 'player').z) < 29, 'it ended past the line, going forwards');
  assert.equal(laps, 0);
  assert.equal(car(w, 'player').lap, 1);
  assert.equal(car(w, 'player').gate, 1, 'still waiting for the second gate');
});

test('race (S2 lines 7-11): the recorded race wins three laps in order; the laps add up to the total; the computer car laps by itself; the cars never overlap', () => {
  const scene = readFileSync(join(GAME, 'race.kiln'), 'utf8'), input = readFileSync(join(GAME, 'race.input'), 'utf8');
  let touched = -1, moved = -1;
  const r = run(scene, { input, ticks: 3000, each: (w) => {
    const a = w.ids.get('player')!, b = w.ids.get('rival')!;
    if (touched < 0 && overlap(w.get(a, 'pos')!, w.get(a, 'box')!, w.get(b, 'pos')!, w.get(b, 'box')!)) touched = w.tick;
    if (moved < 0 && w.tick < 180 && (car(w, 'player').speed || car(w, 'rival').speed)) moved = w.tick;
  } });
  assert.equal(touched, -1, `the cars overlapped at tick ${touched}`);
  assert.equal(moved, -1, `a car moved before Go, at tick ${moved}`);
  const race: Vals = r.world.get(r.world.ids.get('race')!, 'race')!;
  assert.equal(race.over, 1);
  assert.equal(race.place, 1);
  const laps = (race.times as string).split(' ').map(Number);
  assert.equal(laps.length, 3);
  assert.equal(Math.round(laps.reduce((a, b) => a + b, 0) * 10), Math.round(n(race.total) * 10), `${race.times} add up to ${n(race.total)}`);
  assert.deepEqual(r.world.events.filter((e) => ['lap', 'finish', 'go'].includes(e.name)).map((e) => `${e.name}:${e.a}`).filter((e) => e !== 'lap:rival'), ['go:', 'lap:player', 'lap:player', 'lap:player', 'finish:player']);
  // The finish scene keeps `race`: it is handed all three laps, not the first (a text value with spaces).
  assert.equal(r.load, 'finished.kiln');
  const fin = run(readFileSync(join(GAME, 'finished.kiln'), 'utf8'), { kept: r.kept, ticks: 1, file: 'finished.kiln' }).world;
  assert.equal(fin.get(fin.ids.get('race')!, 'race')!.times, race.times);
  assert.equal(labelText(fin, fin.ids.get('laps')!), `Laps ${race.times}`);
  // The same race to the bit on every OS CI runs (fixed-point driving; rapier for the cones).
  assert.equal(run(scene, { input, ticks: 2400 }).hash, '72f7398a');
  // Nobody at the keys: the computer car finishes three laps by itself, slower than the recorded player.
  const alone = run(scene, { ticks: 3400 }).world, rival = car(alone, 'rival');
  assert.ok(rival.fin > 0, 'the computer car finished');
  assert.ok(rival.fin > Math.round(n(race.total) * 60), `beatable: the computer took ${rival.fin / 60} s, the player ${n(race.total)} s`);
});

test('race: opened again from its finish screen, with `keep race` on both as guide cars has it, it starts anew; the screen keeps what it shows', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-race-again-')), from = fileURLToPath(new URL('../templates/race', import.meta.url));
  cpSync(from, dir, { recursive: true });
  const end = join(dir, 'finished.kiln');
  writeFileSync(end, readFileSync(end, 'utf8').replace('load:title.kiln', 'load:race.kiln'));
  const keys = readFileSync(join(dir, 'race.input'), 'utf8').split('\n').filter((l) => /^\s*\d+ /.test(l)).join('\n');
  // It was 34.7 s from the first tick on, without a countdown, and no lap was counted any more.
  writeFileSync(join(dir, 'race.again.input'), `scene race.kiln\n${keys}\nscene finished.kiln\nexpect at 5 race.race.total > 30\n30 enter down\n32 enter up\nscene race.kiln\nexpect at 1 race.race.time == 0\nexpect at 1 race.race.call == 3\nexpect at 1 race.race.over == 0\nexpect event go by 200\nexpect at 240 race.race.time > 0.5\nexpect at 240 race.race.time < 1.5\n`);
  const r = await command('test', { file: dir });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^race\.again\.input ok .* path=race\.kiln>finished\.kiln>race\.kiln$/m);
  // And that it starts at 0 is not told as something lost on the way.
  assert.doesNotMatch((await told(dir, 600_000)).join('\n'), /race\.kiln shows/);
});

test('race: it stays over in its own scene when the car that finished is taken away', () => {
  const scene = readFileSync(join(GAME, 'race.kiln'), 'utf8').replace(/^ .*load:.*\n/m, ''), input = readFileSync(join(GAME, 'race.input'), 'utf8');
  let end = 0;
  const w = run(scene, { input, ticks: 3300, each: (x) => { if (!end && x.events.some((e) => e.name === 'finish')) end = x.tick; if (end && x.tick === end + 5) x.despawn(x.ids.get('player')!); } }).world, race = w.get(w.ids.get('race')!, 'race')!;
  assert.ok(end > 0 && w.tick > end + 200 && !w.ids.has('player'), `finished at ${end}, played to ${w.tick}`);
  assert.equal(race.over, 1);
  assert.equal(w.events.filter((e) => e.name === 'go').length, 1);
  assert.ok(n(race.total) > 20);
});

test('race: a finish screen with a car in it, and no gate, shows what the race came to', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-race-panel-'));
  cpSync(fileURLToPath(new URL('../templates/race', import.meta.url)), dir, { recursive: true });
  const end = join(dir, 'finished.kiln'), keys = readFileSync(join(dir, 'race.input'), 'utf8').split('\n').filter((l) => /^\s*\d+ /.test(l)).join('\n');
  // As an agent wrote it to show the car's place: the car is there, handed on or not.
  for (const keep of ['', '  keep car\n']) {
    writeFileSync(end, `${readFileSync(new URL('../templates/race/finished.kiln', import.meta.url), 'utf8')}\nentity shown\n  pos 0 0 0\n  box 1 1 1\n  vel\n  car\n${keep}`);
    writeFileSync(join(dir, 'race.panel.input'), `scene race.kiln\n${keys}\nscene finished.kiln\nexpect at 5 race.race.total > 30\n`);
    const r = await command('test', { file: dir });
    assert.equal(r.code, 0, r.text);
  }
});

test('car: two cars that meet are put apart, neither passes through', () => {
  const scene = FIELD + 'entity other\n  pos -0.5 -0.6 0\n  box 1 0.6 1\n  vel\n  body\n  car player=2\n';
  let worst = 0;
  const w = drive(scene, '0 up down\n', 200, (x) => {
    const a = pos(x), b = pos(x, 'other');
    if (overlap(a, x.get(x.ids.get('car')!, 'box')!, b, x.get(x.ids.get('other')!, 'box')!)) worst++;
  });
  assert.equal(worst, 0);
  assert.ok(n(pos(w, 'other').z) < 0, 'the other car was pushed on');
});

test('label: {NAME.comp.field} shows a value, :N with N decimals, :th as a place; a name that is not there shows nothing', () => {
  const w = parseScene('entity a\n  pos 0 0\n  car speed=12.36 place=2\nentity hud\n  pin top\n  label Lap_{a.car.lap}/3_{a.car.speed:1}_{a.car.place:th}_{b.car.lap}%\n  tally coin n=4\n', 'hud').world;
  assert.equal(labelText(w, w.ids.get('hud')!), 'Lap 1/3 12.4 2nd 4');
  w.get(w.ids.get('a')!, 'car')!.place = 13;
  assert.match(labelText(w, w.ids.get('hud')!), / 13th /);
});

test('car and race are a part: a game that names them ships src/car.ts, others do not', () => {
  assert.deepEqual(usedParts('race.kiln', 'entity a\n  car\n'), ['car']);
  assert.deepEqual(usedParts('r.kiln', 'entity a\n  race laps=2\n'), ['car']);
  assert.deepEqual(usedParts('x.kiln', 'entity scar\n  pos 0 0\n'), []);
});

test('S2-type game (proof/ttvg/s2-min): starts in the engine\'s ordinary way, done passes, and every screen check written from the spec passes', async () => {
  const done = await command('done', { file: GAME });
  assert.equal(done.code, 0, done.text);
  assert.match(done.text, /path=|title\.kiln>race\.kiln>finished\.kiln/);
  await loadBackend(physicsOf(readFileSync(join(GAME, 'race.kiln'), 'utf8')), 'race.kiln');
  const r = await prove(GAME, fileURLToPath(new URL('../proof/ttvg/s2-min/checks.ts', import.meta.url)));
  assert.deepEqual(r.rows.map((x) => `${x.n} ${x.v}`), ['1 pass', '2 pass', '3 pass', '4 pass', '5 pass', '6 pass', '7 pass'], r.rows.map((x) => `${x.n} ${x.v} ${x.why}`).join('\n'));
  // No script: the driving and the race are the engine's.
  assert.equal(readFileSync(join(GAME, 'race.kiln'), 'utf8').match(/^use /m), null);
});
