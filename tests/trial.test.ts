// kiln trial: a tester's plan (the TTVG play box's) played by the engine without the clock,
// seek, the replayable plan and evidence, and pictures from the player page.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/chrome.ts';
import { Game, Player, replay } from '../src/prove.ts';
import { SEEK_TRIES, seek, timeline, trial, trialCommand } from '../src/trial.ts';
import type { Plan } from '../src/trial.ts';

// A runner made by an agent in TTVG v1.2 (S1, Kiln 3): Space lifts the figure, bars end the run.
const GAME = fileURLToPath(new URL('../proof/ttvg/v12/S1-kiln-3/run/game', import.meta.url));
const out = (): string => mkdtempSync(join(tmpdir(), 'kiln-trial-'));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';

test('trial: a plan is checked as the play box checks it, and comes out in time order (a shot after the event of its moment)', () => {
  assert.throws(() => timeline({ end: 0, shots: [], events: [] }), /plan.end/);
  assert.throws(() => timeline({ end: 1000, shots: [2000], events: [] }), /shot 2000/);
  assert.throws(() => timeline({ end: 1000, shots: [], events: [{ t: 10, press: 'Q1' }] }), /key Q1/);
  assert.throws(() => timeline({ end: 1000, shots: [], events: [{ t: 10, seek: { see: '', keys: ['Space'] } }] }), /seek.see/);
  assert.throws(() => timeline({ end: 1000, shots: [], events: [{ t: 10, seek: { see: 'Distance \\d+', least: 5, keys: ['Space'] } }] }), /seek.least/);
  assert.throws(() => timeline({ end: 1000, shots: [], every: 1, events: [] }), /every/);
  const t = timeline({ end: 1000, shots: [500, 0], every: 500, events: [{ t: 500, press: 'Enter', ms: 50 }, { t: 500, seek: { see: 'x', keys: ['Space'] } }] });
  assert.deepEqual(t.map((s) => `${s.t}:${s.kind}`), ['0:shot', '500:down', '500:seek', '500:shot', '550:up', '1000:line']);
});

test('trial: a plan plays with no clock; the play it made replays to the same state, with trial and with prove --replay', async () => {
  const plan: Plan = { end: 20000, shots: [0, 19900], every: 5000, events: [{ t: 1000, press: 'Enter' }] };
  const dir = out(), r = await trial(GAME, plan, dir, { pictures: false });
  assert.match(r.lines[0], /^shot t=0 tick=1 hash=\w+ "THRUST RUNNER" "Best 0 m" "Press Enter"/);
  assert.match(r.lines.find((l) => l.startsWith('shot t=19900'))!, /"Run over" .*"New best"/);
  assert.equal(r.lines.filter((l) => l.startsWith('line ')).length, 4);
  assert.ok(r.ms < 15000, `${r.ms} ms for 20 s of game time`);
  const again = await trial(GAME, JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')), out(), { pictures: false });
  assert.equal(again.evidence.end.hash, r.evidence.end.hash);
  assert.deepEqual(again.shots.map((s) => s.hash), r.shots.map((s) => s.hash));
  const ev = JSON.parse(readFileSync(join(dir, 'evidence.json'), 'utf8'));
  assert.ok((await replay(ev, GAME)).ok);
});

test('trial: seek finds a play past a distance, drops plays that end the run, and later times count from where it found', async () => {
  const plan: Plan = { end: 3000, shots: [2000], events: [{ t: 1000, press: 'Enter' }, { t: 1200, seek: { see: '^Distance (\\d+) m', least: 300, avoid: 'Run over', keys: ['Space'] } }, { t: 1500, press: 'P' }] };
  const dir = out(), r = await trial(GAME, plan, dir, { pictures: false });
  const said = r.lines.find((l) => l.startsWith('seek '))!;
  assert.match(said, /^seek "\^Distance \(\\\\d\+\) m" >= 300 from t=1200: seen at \d+ ms \(found after \d+ plays\)/);
  const shot = r.lines.find((l) => l.startsWith('shot t=2000'))!;
  const m = /"Distance (\d+) m"/.exec(shot)!;
  assert.ok(Number(m[1]) >= 300 && Number(m[1]) < 340, shot);
  assert.match(shot, /Paused/);
  const again = await trial(GAME, JSON.parse(readFileSync(join(dir, 'plan.json'), 'utf8')), out(), { pictures: false });
  assert.equal(again.evidence.end.hash, r.evidence.end.hash);
  // Unreachable: said, with how far the longest play went, and the plan stops there.
  const no = await trial(GAME, { end: 3000, shots: [2000], events: [{ t: 1000, press: 'Enter' }, { t: 1200, seek: { see: 'never shown', avoid: 'Run over', keys: ['Space'], within: 3000 } }] }, out(), { pictures: false });
  assert.match(no.lines.join('\n'), /NOT SEEN \(not found within 3000 ms; the longest play lasted to \d+ ms\)[^]*plan stopped after the seek/);
});

// A square loop: four gates, four corners, a countdown of one second. Holding Up runs the car nose
// first into the north wall, where it stops (src/car.ts: stopped both ways) and one key at a time
// cannot turn it again. Spread over places alone (seek before 2026-12-17), the beam never made a
// lap here: 3000 plays, nor the whole 30 s (11,500 plays). Kept by race progress it finds one.
const RING = `world hz=60 gravity=0,30
prefab wall
  solid
  sprite color=#b33
entity floor
  pos -1 0 -1
  box 26 1 26
  solid
  sprite color=#555
entity wallN
  like wall
  pos -1 -1.5 -1
  box 26 1.5 1
entity wallS
  like wall
  pos -1 -1.5 24
  box 26 1.5 1
entity wallW
  like wall
  pos -1 -1.5 0
  box 1 1.5 24
entity wallE
  like wall
  pos 24 -1.5 0
  box 1 1.5 24
entity island
  like wall
  pos 6 -1.5 6
  box 12 1.5 12
entity player
  pos 2.4 -0.6 17
  box 1.2 0.6 1.2
  vel
  car top=12 turn=150 dir=0
  eye 0 -2.5 5
  sprite color=dodgerblue
entity race
  race laps=2 gates=gate count=1 end=finish
entity gate1
  pos 0 -3 14
  box 6 3 1
  tag gate
entity gate2
  pos 12 -3 0
  box 1 3 6
  tag gate
entity gate3
  pos 18 -3 12
  box 6 3 1
  tag gate
entity gate4
  pos 12 -3 18
  box 1 3 6
  tag gate
entity hud
  pin top-left 0.3 0.3
  label Lap_{player.car.lap}/2
`;
const ring = (): string => { const d = out(); writeFileSync(join(d, 'race.kiln'), RING); writeFileSync(join(d, 'kiln.json'), '{"start":"race.kiln"}'); return d; };

test('trial: in a race, seek keeps the plays furthest on and makes a lap; the same seek gives the same play twice; one not found says the furthest play', async () => {
  const game = ring();
  const plan = (tries: number): Plan => ({ end: 2000, shots: [], events: [{ t: 1000, seek: { see: 'Lap 2/2', keys: ['ArrowUp', 'ArrowLeft', 'ArrowRight'], within: 30000, tries } }] });
  const a = await trial(game, plan(3000), out(), { pictures: false }), b = await trial(game, plan(3000), out(), { pictures: false });
  const said = a.lines.find((l) => l.startsWith('seek '))!;
  assert.match(said, /^seek "Lap 2\/2" from t=1000: seen at \d+ ms \(found after \d+ plays\)/);
  assert.equal(b.lines.find((l) => l.startsWith('seek ')), said);
  assert.equal(b.evidence.end.hash, a.evidence.end.hash);
  assert.deepEqual(b.plan, a.plan);
  // Too few plays: the count ends it (said so), with the furthest play, and the plan stops there.
  const no = await trial(game, plan(200), out(), { pictures: false });
  assert.match(no.lines.join('\n'), /NOT SEEN \(not found in 200 plays \(the limit, "tries"\); the furthest play: lap 1, gate \d, at \d+ ms, "Lap 1\/2"[^]*plan stopped after the seek/);
});

test('trial: seek starts from the keys held, its count is the default budget, and the safety clock says the result depends on the machine', async () => {
  assert.equal(SEEK_TRIES, 10000);
  const p = Player.open(await Game.open(ring()));
  p.wait(1.2);
  // The first play holds its choice from the keys really held (none here), so Left is pressed.
  const left = seek(p, { see: 'never', keys: [], choices: [['ArrowLeft']], within: 250 });
  assert.deepEqual(left.player.evidence().acts.map((x) => `${x.e} ${'key' in x ? x.key : ''}`), ['down ArrowLeft']);
  left.player.dispose();
  const stopped = seek(p, { see: 'never', keys: ['ArrowUp'] }, 0);
  assert.equal(stopped.found, false);
  assert.match(stopped.why, /^stopped by the safety clock \(0 s\) after 0 plays, before the 10000 plays it may try: the result depends on this machine; the furthest play: lap 1/);
  stopped.player.dispose(); p.dispose();
});

// A walled yard of about 12 by 12 places, and a clock: a thing that drifts right for ever.
const YARD = `world hz=60
prefab wall
  solid
entity n
  like wall
  pos 0 0
  box 14 1
entity s
  like wall
  pos 0 13
  box 14 1
entity w
  like wall
  pos 0 1
  box 1 12
entity e
  like wall
  pos 13 1
  box 1 12
entity player
  pos 6 6
  box 1 1
  vel
  ctrl 8
  sprite color=dodgerblue
entity clock
  pos 0 20
  box 1 1
  vel 1 0
entity hud
  pos 1 -1
  box 1 1
  label Tick_{clock.pos.x}
`;

test('trial: a seek that reaches nothing new stops early and says so, at the same play each time; `tries` turns that off', async () => {
  // A walled yard: every place in it is reached soon, and the text never shows.
  const dir = out();
  writeFileSync(join(dir, 'yard.kiln'), YARD); writeFileSync(join(dir, 'kiln.json'), '{"start":"yard.kiln"}');
  const plan = (see: string, more: object = {}): Plan => ({ end: 1000, shots: [], events: [{ t: 500, seek: { see, keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], ...more } }] });
  const said = async (p: Plan): Promise<string> => (await trial(dir, p, out(), { pictures: false })).lines.find((l) => l.startsWith('seek '))!;
  const a = await said(plan('Won'));
  assert.match(a, /NOT SEEN \(stopped early after \d+ plays: the last 2\d{3} reached almost no new place \(\d+ in all\); the same seek gives the same answer again/);
  assert.ok(Number(/after (\d+) plays/.exec(a)![1]) < SEEK_TRIES / 2, a);
  assert.equal(await said(plan('Won')), a);
  assert.match(await said(plan('Won', { tries: 6000 })), /not found in 6000 plays \(the limit, "tries"\)/);
  // A count like the text sought, but for its digits, is progress: the clock's text here keeps the search going.
  assert.doesNotMatch(await said(plan('Tick 99999')), /stopped early/);
  // Keys that move nothing: said as that.
  assert.match(await said({ end: 1000, shots: [], events: [{ t: 500, seek: { see: 'Won', keys: ['1', '2', '3', '4'] } }] }), /stopped early after 2\d{3} plays: the keys move nothing at the moment this seek starts/);
});

test('trial command: usage and plan errors are said, not thrown', async () => {
  assert.equal((await trialCommand([GAME])).code, 2);
  const r = await trialCommand([GAME, '--plan', fileURLToPath(new URL('../package.json', import.meta.url)), '--out', out()]);
  assert.match(r.text, /^E K002 plan .*package\.json: plan\.end/);
});

test('trial: pictures come from the player page at the engine\'s ticks, and the page\'s state is the engine\'s', { skip }, async () => {
  const dir = out(), r = await trial(GAME, { end: 6000, shots: [0, 5000], events: [{ t: 1000, press: 'Enter' }, { t: 2000, down: 'Space' }, { t: 2600, up: 'Space' }] }, dir);
  assert.equal(r.shots.length, 2);
  for (const s of r.shots) {
    assert.equal(s.page, s.hash, `${s.file}: page ${s.page}, engine ${s.hash}`);
    const png = readFileSync(join(dir, s.file!));
    assert.equal(png.readUInt32BE(16), 960);
    assert.equal(png.readUInt32BE(20), 540);
  }
  assert.ok(!r.lines.some((l) => /^warning|^page:/.test(l)), r.lines.join('\n'));
});
