// Judging in a few large steps (TTVG judge v1.4, docs/EXP-JUDGEBATCH-2026-12-19.ko.md): contact
// sheets, lists of plans in kiln trial and the play box, the v1.4 prompt and one answer file,
// and the browser's close no longer keeping the process alive.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome } from '../src/chrome.ts';
import { decodePng, encodePng } from '../src/png.ts';
import type { Picture } from '../src/png.ts';
import { COLS, GAP, PER_SHEET, sheetOf, writeSheets } from '../src/sheet.ts';
import { trialCommand } from '../src/trial.ts';
import { judgeKit, judgePrompt, readAnswers } from '../scripts/ttvg.ts';

const GAME = fileURLToPath(new URL('../proof/ttvg/v12/S1-kiln-3/run/game', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tmp = (): string => mkdtempSync(join(tmpdir(), 'kiln-judgebatch-'));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
const solid = (w: number, h: number, rgb: number[]): Picture => { const rgba = new Uint8Array(w * h * 4); for (let i = 0; i < rgba.length; i += 4) rgba.set([...rgb, 255], i); return { width: w, height: h, rgba }; };

test('sheet: pictures at half size, three to a row, in order, with a gap; the line names each cell', () => {
  const pics = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]].map((c) => solid(40, 20, c));
  const s = sheetOf(pics);
  assert.equal(s.width, COLS * 20 + (COLS - 1) * GAP);
  assert.equal(s.height, 2 * 10 + GAP);
  const at = (x: number, y: number): number[] => [...s.rgba.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 3)];
  assert.deepEqual(at(5, 5), [255, 0, 0]);
  assert.deepEqual(at(20 + GAP + 5, 5), [0, 255, 0]);
  assert.deepEqual(at(2 * (20 + GAP) + 5, 5), [0, 0, 255]);
  assert.deepEqual(at(5, 10 + GAP + 5), [255, 255, 0]);
  assert.deepEqual(at(20 + 1, 5), [48, 48, 48]);
  const dir = tmp(), files = Array.from({ length: PER_SHEET + 2 }, (_, i) => `shot-${String(i * 100).padStart(6, '0')}.png`);
  files.forEach((f, i) => writeFileSync(join(dir, f), encodePng(solid(40, 20, [i * 20, 0, 0]))));
  const lines = writeSheets(dir, files, (f) => `t=${Number(/(\d+)/.exec(f)![1])}`);
  assert.deepEqual(lines, ['sheet-1.png: row 1: t=0, t=100, t=200; row 2: t=300, t=400, t=500; row 3: t=600, t=700, t=800', 'sheet-2.png: row 1: t=900, t=1000']);
  assert.equal(decodePng(readFileSync(join(dir, 'sheet-2.png'))).width, 2 * 20 + GAP);
});

test('trial command: a list of plans (in one file or several) plays each into OUT/N under its own heading', async () => {
  const dir = tmp(), a = join(dir, 'a.json'), b = join(dir, 'b.json'), out = join(dir, 'out');
  writeFileSync(a, JSON.stringify([{ end: 1000, shots: [500], events: [] }, { end: 2000, shots: [], every: 500, events: [{ t: 100, press: 'Space' }] }]));
  writeFileSync(b, JSON.stringify({ end: 800, shots: [], events: [] }));
  const r = await trialCommand([GAME, '--plan', a, '--plan', b, '--out', out, '--no-pictures']);
  assert.equal(r.code, 0, r.text);
  const heads = r.text.split('\n').filter((l) => l.startsWith('== play'));
  assert.deepEqual(heads, [`== play 1 (${a}[0]) -> ${join(out, '1')}`, `== play 2 (${a}[1]) -> ${join(out, '2')}`, `== play 3 (${b}) -> ${join(out, '3')}`]);
  for (const n of [1, 2, 3]) assert.ok(existsSync(join(out, String(n), 'plan.json')));
  assert.equal(r.text.split('\n').filter((l) => l.startsWith('ok trial')).length, 3);
  // Each play's folder keeps everything it printed, so nothing has to be played again to be read again.
  assert.equal([1, 2, 3].map((n) => readFileSync(join(out, String(n), 'lines.txt'), 'utf8')).join(''), r.text);
  // One plan alone plays into OUT itself, as before.
  const one = await trialCommand([GAME, '--plan', b, '--out', join(dir, 'one'), '--no-pictures']);
  assert.ok(!one.text.includes('== play') && existsSync(join(dir, 'one', 'plan.json')));
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, JSON.stringify([{ end: 1000, shots: [], events: [] }, { end: 0, shots: [], events: [] }]));
  assert.match((await trialCommand([GAME, '--plan', bad, '--out', out])).text, /plan .*bad\.json\[1\]: plan\.end/);
});

test('trial command: several plays share one browser, and a play with pictures also gets contact sheets', { skip }, async () => {
  const dir = tmp(), plans = join(dir, 'p.json'), out = join(dir, 'out');
  writeFileSync(plans, JSON.stringify([{ end: 1500, shots: [200, 700, 1200], events: [{ t: 300, press: 'Space' }] }, { end: 600, shots: [300], events: [] }]));
  const r = await trialCommand([GAME, '--plan', plans, '--out', out]);
  assert.equal(r.code, 0, r.text);
  assert.ok(r.text.includes('sheet-1.png: row 1: t=200, t=700, t=1200'), r.text);
  const sheet = decodePng(readFileSync(join(out, '1', 'sheet-1.png'))), shot = decodePng(readFileSync(join(out, '1', 'shot-000200.png')));
  assert.equal(sheet.width, 3 * Math.floor(shot.width / 2) + 2 * GAP);
  assert.ok(!existsSync(join(out, '2', 'sheet-1.png')), 'one picture makes no sheet');
});

test('play box: a plan file holding a list is checked as a whole before anything plays', () => {
  const dir = tmp(), plans = join(dir, 'p.json');
  writeFileSync(plans, JSON.stringify([{ end: 1000, shots: [0], events: [] }, { end: 1000, shots: [0], events: [{ t: 10, press: 'Q1' }] }]));
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'ttvg', 'playbox.ts'), '--engine', 'kiln', '--game', GAME, '--plan', plans, '--out', join(dir, 'out')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /^E plan 2 .*Q1/m);
  assert.ok(!existsSync(join(dir, 'out')));
});

test('judge v1.4: both engines get the few-steps text in place of one file per answer; only Kiln is told trial takes lists', () => {
  const dir = tmp(), spec = join(dir, 'S.md');
  writeFileSync(spec, '# A spec\n\nintro\n\n---\n\n# Game\n\nDo things.\n\n---\n\n## Screen pass checks\n\n| # | Do | See |\n|---|---|---|\n| 1 | Start. | A title. |\n');
  assert.deepEqual(judgeKit('v1.4', 'kiln'), { trial: true, answers: true, batch: true });
  assert.deepEqual(judgeKit('v1.4', 'godot'), { trial: false, answers: true, batch: true });
  assert.deepEqual(judgeKit('v1.3', 'kiln'), { trial: true, answers: true, batch: false });
  const kiln = judgePrompt(spec, 'node play.mjs', '/w', { trial: 'node trial.mjs', answers: true, batch: true });
  const godot = judgePrompt(spec, 'node play.mjs', '/w', { answers: true, batch: true });
  for (const p of [kiln, godot]) {
    assert.ok(p.includes('## Work in a few large steps') && p.includes('/w/answers/all.json'));
    assert.ok(!/\{(PLAY|PLAYBOX|TRIAL_NOTES|TRIAL|WORK)\}/.test(p) && !p.includes('Write each answer as soon as you decide it'));
    assert.ok(p.indexOf('## Work in a few large steps') < p.indexOf('## Your answer'));
  }
  // Step 2 names the command without the clock for Kiln (a judge given the play box there played its list in real time, 2026-12-19).
  const step2 = (p: string): string => /^2\. .*$/m.exec(p.slice(p.indexOf('## Work in a few large steps')))![0];
  assert.ok(step2(kiln).startsWith('2. Play the whole list in one call: `node trial.mjs --plan PLANS.json --out DIR`.'));
  assert.ok(step2(kiln).includes('DIR/N/lines.txt') && step2(kiln).includes('NOT SEEN'));
  assert.ok(step2(godot).startsWith('2. Play the whole list in one call: `node play.mjs --plan PLANS.json --out DIR`.') && !step2(godot).includes('lines.txt'));
  assert.ok(!godot.includes('trial.mjs'));
  const v13 = judgePrompt(spec, 'node play.mjs', '/w', { trial: 'node trial.mjs', answers: true });
  assert.ok(v13.includes('Write each answer as soon as you decide it') && !v13.includes('few large steps'));
});

test('judge v1.4: answers/all.json is read with the one-file answers, and N.json wins for a check in both', () => {
  const dir = tmp(), a = join(dir, 'answers');
  mkdirSync(a);
  writeFileSync(join(a, 'all.json'), JSON.stringify({ 1: { v: 'pass', why: 'a' }, 2: { v: 'fail', why: 'b' }, x: { v: 'pass' }, 3: { v: 'maybe' } }));
  writeFileSync(join(a, '2.json'), JSON.stringify({ v: 'pass', why: 'later' }));
  assert.deepEqual(readAnswers(a), { 1: { v: 'pass', why: 'a' }, 2: { v: 'pass', why: 'later' } });
  writeFileSync(join(a, 'all.json'), '{"1": {"v": "pa');
  assert.deepEqual(readAnswers(a), { 2: { v: 'pass', why: 'later' } });
});

test('chrome: a closed browser no longer keeps the process alive for the kill timer', { skip }, () => {
  const script = join(tmp(), 'close.ts');
  writeFileSync(script, `import { launch } from ${JSON.stringify(pathToFileURL(join(ROOT, 'src', 'chrome.ts')).href)};\nconst b = await launch();\nawait b.close();\nconsole.log(b.closed?.how ?? 'exit', Date.now());\n`);
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 60000 });
  const ended = Date.now(), [how, at] = r.stdout.trim().split(' ');
  assert.equal(r.status, 0, r.stderr);
  if (how === 'exit') assert.ok(ended - Number(at) < 2000, `the process lived ${ended - Number(at)} ms after close`);
});
