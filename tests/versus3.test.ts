// The three-way comparison (bench/versus3, docs/VERSUS-3WAY-2026-12-22.ko.md) without a model: what is fixed stays fixed, the counting is right,
// and a made-up agent goes through every step. `node bench/versus3/run.ts selftest` holds every checker against every right and broken game.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { endAll, runAgent } from '../bench/versus3/agent.ts';
import { ALIKE, writeIt } from '../bench/versus3/alike.ts';
import { BROKEN, breakIt, refDir } from '../bench/versus3/broken.ts';
import { plan as way } from '../bench/versus3/checks/frogger.ts';
import { FIRST, PROMPT } from '../bench/versus3/kit.ts';
import { patches, type Patch } from '../bench/versus3/look.ts';
import { defects } from '../bench/versus3/plant.ts';
import { WAYS } from '../bench/versus3/player.ts';
import { draw, requestFile, sha } from '../bench/versus3/pool.ts';
import { records } from '../bench/versus3/records.ts';
import { answered, capOf, LOOKS, pairPrompt, pairsOf, parseLook, plan, report, SETS, sign, spentOf, verdict, type Look, type Row } from '../bench/versus3/run.ts';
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

test('versus3: the frogger player does not hop into the tail of a car that has just gone by', () => {
  // As it was seen in the right Kiln game on 2026-12-23: the frog in row 8, a car of row 7 twelve pixels to the right of its middle and going on to the right.
  const thing = (colour: Patch['colour'], x: number, row: number, w: number, h: number): Patch => ({ colour, x, y: 40 + 40 * row - h / 2, w, h, area: w * h, cx: x + w / 2, cy: 40 + 40 * row });
  const frog = thing('green', 325, 8, 30, 30), row8 = [158, 488, 828].map((x) => thing('red', x, 8, 70, 28)), v = new Map([[7, 1.25], [8, -1.25]]);
  const to = (x: number): string | undefined => way({ all: [frog, ...row8, thing('red', x, 7, 70, 28)] }, v, frog, 6);
  assert.equal(to(500), 'Up', 'the way is free');
  assert.notEqual(to(352), 'Up');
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

test('versus3: the workflow spends money for fake=no alone, and does then', () => {
  // GitHub's && and || give back a side, and '' is false, as in JavaScript: `x && '' || 'y'` is always 'y' (12-23: a paid run that was a rehearsal).
  const yml = readFileSync(root('.github/workflows/versus3.yml'), 'utf8'), said = (name: string, inputs: object): unknown => new Function('inputs', `return ${new RegExp(`^  ${name}: \\$\\{\\{ (.*) \\}\\}$`, 'm').exec(yml)![1]}`)(inputs);
  assert.equal(said('FAKE', { fake: 'no' }), ''); for (const fake of ['yes', '', undefined, 'No', 'false']) assert.equal(said('FAKE', { fake }), '--rehearse', String(fake));
  assert.deepEqual([said('PLANT', { fake: 'no' }), said('PLANT', { fake: 'yes' }), said('FIRST', { first: 'yes' }), said('FIRST', { first: 'no' }), said('SET', {}), said('REP', { rep: '2' })], ['5', '1', '--first', '', 'step', '2']);
  assert.doesNotMatch(yml, /\$\{\{[^}]*&& ''[^}]*\}\}/);
});

test('versus3: a run ends with its last answer; what it left running is ended and is nobody\'s time', { skip: process.platform !== 'linux' && 'reads /proc' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'versus3-agent-')), agent = join(dir, 'agent.mjs');
  // It answers, is called back once by a command of its own, answers again, and stays open behind a server that never ends.
  writeFileSync(agent, `import { spawn } from 'node:child_process';
const say = (o) => console.log(JSON.stringify({ usage: { a: { b: 1 } }, ...o, timestamp: new Date().toISOString() })), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
spawn('sleep', ['300'], { detached: true, stdio: 'inherit' }).unref();
say({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5' }); await wait(1100); say({ type: 'assistant', message: { id: 'a', content: [] } }); say({ type: 'result', subtype: 'success', result: 'first', total_cost_usd: 0.01 });
await wait(1500); say({ type: 'assistant', message: { id: 'b', content: [] } }); say({ type: 'result', subtype: 'success', result: 'last', total_cost_usd: 0.02 }); setInterval(() => {}, 1000);`);
  try {
    const r = await runAgent({ claude: process.execPath, args: [agent], cwd: dir, log: join(dir, 'log.jsonl'), seconds: 60, env: process.env, name: `test-${process.pid}`, linger: 3 });
    assert.equal(r.reply, 'last'); assert.ok(r.seconds >= 2 && r.seconds <= 4, `${r.seconds} s`); assert.ok(r.wall >= r.seconds + 2, `${r.wall} s in all`);
    assert.deepEqual([r.cut, r.lingered, r.broke], [false, true, undefined]); assert.equal(endAll(`test-${process.pid}`), 0, 'nothing is left');
    // Three of the provider's or the program's failures are none of a way's.
    writeFileSync(agent, 'console.log(JSON.stringify({ type: "result", subtype: "success", is_error: true, api_error_status: 429, result: "rate limit" }))');
    assert.match((await runAgent({ claude: process.execPath, args: [agent], cwd: dir, log: join(dir, 'log.jsonl'), seconds: 60, env: process.env, name: 'test' })).broke ?? '', /limit/);
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
});

test('versus3: a machine that dies in a run leaves the money counted, and the runs go on where they stopped', { skip: process.platform !== 'linux' && 'the agent is a shell file' }, () => {
  const out = mkdtempSync(join(tmpdir(), 'versus3-go-on-')), run = (...a: string[]): string => { const r = spawnSync(process.execPath, ['--no-warnings', root('bench/versus3/run.ts'), 'run', '--out', out, '--fake', '--set', 'step', '--way', 'web', ...a], { encoding: 'utf8', timeout: 120000 }); return `${r.stdout}${r.stderr}`; };
  try {
    mkdirSync(join(out, 'snake-web-1', 'run'), { recursive: true }); appendFileSync(join(out, 'spent.jsonl'), '{"name":"snake-web-1","begun":true}\n');
    assert.equal(spentOf(out, 1.5), 1.5, 'begun and never ended: as if all of it was spent');
    const said = run('--only', 'snake'); assert.match(said, /VERSUS lost snake-web-1/); assert.match(said, /spent \$1\.51/);
    assert.ok(existsSync(join(out, 'snake-web-1', 'run.json')) && existsSync(join(out, 'snake-web-1.lost1')));
    assert.doesNotMatch(run('--only', 'snake'), /VERSUS-LEDGER/, 'what is done is not done again');
    // A third of $20 is $6.67: with $4.67 spent a run of $1.5 and the half dollar kept back still fit, with a cent more they do not.
    appendFileSync(join(out, 'spent.jsonl'), '{"name":"x","usd":3.17}\n'); assert.match(run('--only', 'frogger'), /stopped before frogger-web-1: \$4\.68 spent/);
  } finally { rmSync(out, { recursive: true, force: true, maxRetries: 3 }); }
});

test('versus3: with few pairs apart nothing is said to win', () => {
  assert.deepEqual([sign(5, 0), sign(6, 0), sign(0, 6), sign(12, 4), sign(13, 4), sign(9, 9), sign(0, 0)], ['cannot tell', 'wins', 'loses', 'cannot tell', 'wins', 'cannot tell', 'cannot tell']);
  assert.deepEqual([sign(6, 0, LOOKS[0]), sign(7, 1, LOOKS[0]), sign(11, 1, LOOKS[1]), sign(10, 2, LOOKS[1]), sign(15, 3, LOOKS[2]), sign(14, 4, LOOKS[2])], ['wins', 'cannot tell', 'wins', 'cannot tell', 'wins', 'cannot tell'], 'read after each step');
  const row = (game: string, way: string, usd: number, kept: number): Row => ({ run: { game, way, rep: 1, usd, seconds: 100, wall: 700, turns: 1, output: 1, cacheRead: 0, cut: false, peeked: false, model: 'm' }, score: { starts: true, kept, of: 8, checks: [], errors: [], playable: kept ? 50 : null, verify: 'ok' } }) as unknown as Row;
  const rows = 'abcdef'.split('').flatMap((g) => [row(g, 'kiln', 1, 8), row(g, 'godot', 1.05, 7), row(g, 'web', 0.5, 8)]), v = verdict(rows, []), of = (value: string, against: string): string => v.find((x) => x.value === value && x.against === against)!.says;
  assert.equal(of('dollars', 'web'), 'loses'); assert.equal(of('dollars', 'godot'), 'cannot tell', '5% apart is the same');
  assert.equal(of('share of the request kept', 'godot'), 'wins'); assert.equal(of('share of the request kept', 'web'), 'cannot tell');
  assert.match(report(rows, []), /\| kiln \| 6\.00 \| 6\/6 \|/);
  assert.equal(verdict(rows.map((r) => ({ ...r, run: { ...r.run, peeked: r.run.way === 'web' } })), []).find((x) => x.value === 'dollars' && x.against === 'web')!.says, 'cannot tell', 'a run that saw the checkers is no run');
  assert.match(report(rows, [], 0.05, [{ game: 'g', way: 'godot', rep: 1 }]), /Not run, or not scored: g-godot-1/);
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
  for (const { game } of draw()) {
    const n = (await checksOf(game)).length, broke = (way?: string): number => new Set(BROKEN.filter((b) => b.game === game && (!way || b.way === way)).map((b) => b.breaks)).size;
    assert.ok(n >= 8, game); for (const w of WAYS) assert.ok(existsSync(join(refDir(game, w), 'verify')), `${game} ${w}`);
    assert.equal(broke(), n, `${game}: every check has a game that must fail it`);
    if (['frogger', 'first-person-maze'].includes(game)) for (const w of WAYS) assert.equal(broke(w), n, `${game} ${w}`);
  }
  for (const b of BROKEN) { const c = breakIt(b); c.drop(); assert.ok((await checksOf(b.game))[b.breaks - 1], b.says); }
  for (const a of ALIKE) writeIt(a).drop();
});

test('versus3: the right Snake keeps every part of the request, as a page and in Kiln; a broken one does not', { skip }, async () => {
  for (const way of ['web', 'kiln'] as const) { const r = await score('snake', way, refDir('snake', way)); assert.equal(r.kept, 8, JSON.stringify(r.checks.filter((c) => c.v !== 'pass'))); }
  for (const b of BROKEN.filter((x) => x.game === 'snake' && x.way !== 'godot' && [5, 6, 8].includes(x.breaks))) { const c = breakIt(b); try { const r = await score(b.game, b.way, c.dir, { only: [1, b.breaks] }); assert.deepEqual(r.checks.map((k) => k.v === 'pass'), [true, false], b.says); } finally { c.drop(); } }
});

test('versus3: what chance does while a check looks on is no fault of the game', { skip }, async () => {
  // One right game in 119 begins so, and was called wrong (#537's CI, 2026-12-23); and one in 236 of those has the next food right behind the first (#545).
  for (const cells of [[11], [12], [11, 12]]) {
    const c = breakIt({ game: 'snake', way: 'web', file: 'rules.js', from: 'function feed(g, random) {', to: `function feed(g, random) {\n  g.first ??= ${JSON.stringify(cells)}; if (g.first.length) { g.food = [g.first.shift(), 6]; return; }`, breaks: 5, says: '' });
    try { for (const k of (await score('snake', 'web', c.dir, { only: [2, 5] })).checks) assert.equal(k.v, 'pass', `${cells}: ${k.n} ${k.why}`); } finally { c.drop(); }
  }
  // Pairs side by side, one deal in fifteen: looking at the cards ended the first game, and "the end screen comes at once".
  for (const [order, only] of [['001122', 7], ['001220', 5]] as const) {
    const c = breakIt({ game: 'memory-cards', way: 'web', file: 'deck.js', from: 'return shuffled([...some, ...some], random).map(', to: `if (!globalThis.dealt) { globalThis.dealt = true; return '${order}'.split('').map((i) => ({ colour: some[i], up: false })); }\n  return shuffled([...some, ...some], random).map(`, breaks: only, says: '' });
    try { for (const k of (await score('memory-cards', 'web', c.dir, { only: [only] })).checks) assert.equal(k.v, 'pass', `${order}: ${k.n} ${k.why}`); } finally { c.drop(); }
  }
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
