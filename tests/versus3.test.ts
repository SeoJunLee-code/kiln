// The three-way comparison (bench/versus3, docs/VERSUS-3WAY-2026-12-22.ko.md) without a model: what is fixed stays fixed, the counting is right,
// and a made-up agent goes through every step. `node bench/versus3/run.ts selftest` holds every checker against every right and broken game.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BROKEN, breakIt, refDir } from '../bench/versus3/broken.ts';
import { FIRST, PROMPT } from '../bench/versus3/kit.ts';
import { patches } from '../bench/versus3/look.ts';
import { defects } from '../bench/versus3/plant.ts';
import { WAYS } from '../bench/versus3/player.ts';
import { draw, requestFile, sha } from '../bench/versus3/pool.ts';
import { records } from '../bench/versus3/records.ts';
import { answered, capOf, LOOKS, pairPrompt, pairsOf, parseLook, plan, report, SETS, sign, verdict, type Look, type Row } from '../bench/versus3/run.ts';
import { checksOf, score } from '../bench/versus3/score.ts';
import { findChrome } from '../src/chrome.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
/** The games are played on Linux alone: the counted runs are there, and the right games' `verify` are shell files. */
const skip = process.platform !== 'linux' ? 'played on Linux' : findChrome() ? false : 'no Chrome';

test('versus3: the draw and the requests are the ones that were fixed before a run', () => {
  assert.deepEqual(draw().map((d) => d.game), ['snake', 'memory-cards', 'bowling', 'pinball', 'frogger', 'first-person-maze']);
  assert.deepEqual(draw().map((d) => sha(readFileSync(requestFile(d.game), 'utf8'))), [
    '8e2c6d1b8efd10c8c706c5c0a3f4fef0eb45eecb11d8e113289b7b6a28521d76', 'e684ff2fb82f54fc5fc005cabff313d5c057198a9464a8ff4581bba9019bc1d1', '379ff9937e09db86cea1841e36d34edb8dc802766275323b6520a570118bbdf0',
    '2bd6fbbbbfe2f2acc3f979c41a1d13b486462c8250d30e50cd8021d202ae13c3', '0176a1957259be944e0a1421ae8d734ee68b38a87a8e1464eda4e5a206b1cc15', '01ef601da87b912f6600f8127289938f9789d877675d09ba5bb9a5fa186e4c9e']);
});

test('versus3: every way is asked the same, side by side, and the most it can cost is what it says', () => {
  for (const set of ['small', 'step', 'large'] as const) {
    const p = plan(set), s = SETS[set];
    assert.equal(p.length, 3 * s.games * s.reps);
    for (let i = 0; i < p.length; i += 3) assert.deepEqual([...p.slice(i, i + 3).map((g) => g.way)].sort(), [...WAYS].sort());
  }
  // The fourth arm changes nothing of the three: their order, their prompt, their money.
  assert.deepEqual(plan('large', true).filter((g) => !g.first), plan('large')); assert.equal(plan('large', true).filter((g) => g.first).length, 18);
  assert.equal(PROMPT('kiln', true).replace(` ${FIRST}`, ''), PROMPT('kiln'));
  assert.deepEqual([capOf('small', [...WAYS], false), capOf('small', ['kiln'], false), capOf('small', ['kiln'], true), capOf('small', ['web'], true), capOf('small', [...WAYS], true)], [12, 4, 8, 4, 16]);
  // The prompt differs in the way's own sentences alone, and no request names a way.
  assert.equal(new Set(WAYS.map((w) => PROMPT(w).replace(/ in \.\/game\. .* Nobody/s, ' in ./game. Nobody'))).size, 1);
  for (const d of draw()) assert.doesNotMatch(readFileSync(requestFile(d.game), 'utf8'), /kiln|godot|three\.js|browser|web page/i);
  const none = spawnSync(process.execPath, ['--no-warnings', root('bench/versus3/run.ts'), 'run', '--out', join(tmpdir(), 'versus3-none')], { encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  assert.equal(none.status, 2); assert.match(none.stdout, /no ANTHROPIC_API_KEY/);
  rmSync(join(tmpdir(), 'versus3-none'), { recursive: true, force: true });
});

test('versus3: a run is as long as until the agent answered, not until its last command was gone', () => {
  const log = readFileSync(root('proof/ttvg/v12/S4-godot-1/build-0.jsonl'), 'utf8'), s = answered(log)!;
  assert.ok(s > 150 && s < 260, `${s} s of the 781 that were counted`);
  assert.equal(answered('{"type":"system"}\n'), undefined);
  const s4 = records(root('proof/ttvg'), ['v12']).filter((r) => r.spec === 'S4'), mid = (e: string): number => s4.filter((r) => r.engine === e).map((r) => r.answered + r.judge).sort((a, b) => a - b)[1];
  assert.deepEqual([mid('godot'), mid('kiln')], [700, 315], 'the 2.2 of the document');
});

test('versus3: colours are told by hue, light or dark, and grey is none', () => {
  const p = { width: 960, height: 540, rgba: new Uint8Array(960 * 540 * 4).fill(40) }, put = (x: number, w: number, c: number[]): void => { for (let y = 100; y < 140; y++) for (let i = x; i < x + w; i++) p.rgba.set([...c, 255], (y * 960 + i) * 4); };
  put(100, 40, [0x30, 0x50, 0xff]); put(200, 40, [0x18, 0x28, 0x80]); put(300, 40, [0xff, 0x90, 0x20]); put(400, 40, [150, 150, 160]); put(500, 4, [255, 0, 0]);
  assert.deepEqual(patches(p, 200).map((q) => [q.colour, q.x, q.w, q.area]), [['blue', 100, 40, 1600], ['blue', 200, 40, 1600], ['orange', 300, 40, 1600]]);
});

test('versus3: with few pairs apart nothing is said to win', () => {
  assert.deepEqual([sign(5, 0), sign(6, 0), sign(0, 6), sign(12, 4), sign(13, 4), sign(9, 9), sign(0, 0)], ['cannot tell', 'wins', 'loses', 'cannot tell', 'wins', 'cannot tell', 'cannot tell']);
  assert.deepEqual([sign(6, 0, LOOKS[0]), sign(7, 1, LOOKS[0]), sign(11, 1, LOOKS[1]), sign(10, 2, LOOKS[1]), sign(15, 3, LOOKS[2]), sign(14, 4, LOOKS[2])], ['wins', 'cannot tell', 'wins', 'cannot tell', 'wins', 'cannot tell'], 'read after each step');
  const row = (game: string, way: string, usd: number, kept: number): Row => ({ run: { game, way, rep: 1, usd, seconds: 100, wall: 700, turns: 1, output: 1, cacheRead: 0, cut: false, peeked: false, model: 'm' }, score: { starts: true, kept, of: 8, checks: [], errors: [], playable: kept ? 50 : null, verify: 'ok' } }) as unknown as Row;
  const rows = 'abcdef'.split('').flatMap((g) => [row(g, 'kiln', 1, 8), row(g, 'godot', 1.05, 7), row(g, 'web', 0.5, 8)]), v = verdict(rows, []), of = (value: string, against: string): string => v.find((x) => x.value === value && x.against === against)!.says;
  assert.equal(of('dollars', 'web'), 'loses'); assert.equal(of('dollars', 'godot'), 'cannot tell', '5% apart is the same');
  assert.equal(of('share of the request kept', 'godot'), 'wins'); assert.equal(of('share of the request kept', 'web'), 'cannot tell');
  assert.match(report(rows, []), /\| kiln \| 6\.00 \| 6\/6 \|/);
});

test('versus3: a covered look names no maker, is asked both ways round, and its answer is read', () => {
  const runs = ['web', 'godot', 'kiln'].map((way) => ({ game: 'snake', way, rep: 1 })) as Parameters<typeof pairsOf>[0], p = pairsOf(runs);
  assert.equal(p.length, 6); for (const x of p) assert.ok(p.some((y) => y.a === x.b && y.b === x.a));
  const four = pairsOf([...runs, { ...runs[2], first: true }]);
  assert.equal(four.length, 8, 'the fourth arm is looked at beside Kiln alone'); assert.ok(four.filter((x) => `${x.a} ${x.b}`.includes('first')).every((x) => [x.a, x.b].sort().join() === 'kiln,kiln-first'));
  assert.doesNotMatch(pairPrompt(readFileSync(requestFile('snake'), 'utf8')), /verify|What done means/);
  const said = parseLook('Well. {"looks":"A","clear":"same","stuck":"B","better":"A","why":"x","guess":{"A":"kiln","B":"web"}}');
  assert.equal(said.answer?.better, 'A'); assert.equal(parseLook('{"better":"C"}').answer, undefined);
  const look = (a: string, b: string, better: string): Look => ({ game: 'snake', rep: 1, a, b, usd: 0, answer: { looks: better, clear: 'same', stuck: 'same', better } }) as Look;
  const rows = runs.map((run) => ({ run, score: { kept: 1, of: 1, checks: [], playable: 1, verify: 'ok' } })) as unknown as Row[];
  // Chosen only when it is chosen from both sides: a judge that always says A chooses nobody.
  const chosen = (l: Look[]): string => { const v = verdict(rows, l).find((x) => x.value.startsWith('chosen') && x.against === 'web')!; return `${v.kiln} ${v.other}`; };
  assert.equal(chosen([look('kiln', 'web', 'A'), look('web', 'kiln', 'B')]), '1 0'); assert.equal(chosen([look('kiln', 'web', 'A'), look('web', 'kiln', 'A')]), '0 0');
});

test('versus3: planted defects are one line each, in the game and not in its tests or colours', () => {
  const js = defects('a.js', "// 5 of them\nconst x = 3, c = '#304050';\nif (a < b) stop();\n  score += 1;\n");
  assert.deepEqual(js.map((d) => `${d.line} ${d.to}`), ["2 const x = 6, c = '#304050';", '3 if (a > b) stop();', '4   score += 2;', '4   ;']);
  const kiln = defects('a.kiln', 'entity ball\n  pos 1 2\n  solid\nexpect at 5 x.y == 0\n');
  assert.deepEqual(kiln.map((d) => `${d.line} ${d.to}`), ['2   pos 2 2', '2   pos 1 4', '2 ', '3 ']);
  assert.deepEqual(defects('a.gd', 'func f() -> void:\n\tn += 1\n').map((d) => d.to), ['\tn += 2', '\tpass']);
});

test('versus3: every request has its checkers and a right game, and every broken game can be made', async () => {
  for (const { game } of draw()) { assert.ok((await checksOf(game)).length >= 8, game); assert.ok(existsSync(join(refDir(game, 'web'), 'verify')), game); }
  for (const b of BROKEN) { const c = breakIt(b); c.drop(); assert.ok((await checksOf(b.game))[b.breaks - 1], b.says); }
});

test('versus3: the right Snake keeps every part of the request, as a page and in Kiln; a broken one does not', { skip }, async () => {
  for (const way of ['web', 'kiln'] as const) { const r = await score('snake', way, refDir('snake', way)); assert.equal(r.kept, 8, JSON.stringify(r.checks.filter((c) => c.v !== 'pass'))); }
  for (const b of BROKEN.filter((x) => x.game === 'snake' && x.way !== 'godot' && [5, 6, 8].includes(x.breaks))) { const c = breakIt(b); try { const r = await score(b.game, b.way, c.dir, { only: [1, b.breaks] }); assert.deepEqual(r.checks.map((k) => k.v === 'pass'), [true, false], b.says); } finally { c.drop(); } }
});

test('versus3: a made-up agent goes through every step, for nothing', { skip }, () => {
  const out = mkdtempSync(join(tmpdir(), 'versus3-test-')), godot = existsSync(root('bench/versus3/.deps/godot-docs'));
  try {
    const r = spawnSync(process.execPath, ['--no-warnings', root('bench/versus3/run.ts'), 'all', '--out', out, '--fake', '--only', 'snake', '--first', '--way', godot ? 'web,godot,kiln' : 'web,kiln', '--plant', '0'], { encoding: 'utf8', timeout: 400000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\| snake 1 \| web \| 0\.010 \| \d+ \| \d+ \| 8\/8 \| ok \|/); assert.match(r.stdout, /\| snake 1 \| kiln \(expects 1 at first, 1\) \| 0\.010 \| \d+ \| \d+ \| 8\/8 \|/);
    if (godot) assert.match(r.stdout, /\| snake 1 \| godot \| 0\.010 \| \d+ \| \d+ \| 7\/8 \| wrong \|.*5 0 blue squares/);
    assert.match(r.stdout, /\| snake 1 \| kiln-first .*\| 8\/8 \|/); assert.match(r.stdout, /\| share of the request kept \| kiln-first \|/);
    assert.match(r.stdout, /The judge against itself.*better \d\/\d/);
  } finally { rmSync(out, { recursive: true, force: true, maxRetries: 3 }); }
});
