// kiln trial: a tester's plan (the TTVG play box's) played by the engine without the clock,
// seek, the replayable plan and evidence, and pictures from the player page.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/chrome.ts';
import { replay } from '../src/prove.ts';
import { timeline, trial, trialCommand } from '../src/trial.ts';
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

test('trial command: usage and plan errors are said, not thrown', async () => {
  assert.equal((await trialCommand([GAME])).code, 2);
  const r = await trialCommand([GAME, '--plan', fileURLToPath(new URL('../package.json', import.meta.url)), '--out', out()]);
  assert.match(r.text, /^E K002 plan: plan.end/);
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
