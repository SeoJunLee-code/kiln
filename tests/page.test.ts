// Games of one file (src/page): the file read as words, the same game on every machine, what the judge finds, the page, the one tool.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/chrome.ts';
import { buildPage, backendOf } from '../src/page/build.ts';
import { mathOf } from '../src/page/exact.ts';
import { Eyes, go } from '../src/page/go.ts';
import { GUIDE } from '../src/page/guide.ts';
import { gameOf, judge, missed, Player } from '../src/page/judge.ts';
import { stateOf } from '../src/page/kit.ts';
import { Pen, spots, same, SOLID } from '../src/page/pen.ts';
import { ready, slips, words } from '../src/page/words.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url)), GAMES = root('bench/page'), games = readdirSync(GAMES).filter((g) => existsSync(join(GAMES, g, 'game.js')));
const source = (g: string): string => readFileSync(join(GAMES, g, 'game.js'), 'utf8');
const physics = async (src: string) => { const n = backendOf(src); return n ? (await import(`../backends/${n}/index.ts`)).default : undefined; };
const run = (src: string): { kit: Record<string, unknown>; out: { new(): void; fn: Record<string, () => unknown>; get(): Record<string, unknown> } } => { const kit = { __go: () => true, __at: [], check: () => {} }; return { kit, out: new Function(...Object.keys(kit), ready(src, true).body)(...Object.values(kit)) }; };

test('page: a file runs again from its top for each new game, its functions the same ones', () => {
  const src = 'let a = 1, b\nconst [x, y] = [3, 4], { z } = { z: 5 }\nlet f = v => v * 2\nfor (let i = 0; i < 3; i++) a += i\nconst g = () => { a++; return a }\nif (a > 100)\n  b = 1\nelse b = 2\nfunction h() { while (a < 10) a++; return `${a}` }\nvar last = /[/]x/.test("/x") ? 1 : 2';
  const { out } = run(src); out.new(); const s = out.get();
  assert.deepEqual([s.a, s.b, s.x, s.y, s.z, s.last], [4, 2, 3, 4, 5, 1]);
  assert.equal(out.fn.h(), '10'); (s.g as () => number)(); assert.equal(out.get().a, 11); out.new(); assert.equal(out.get().a, 4);
});

test('page: a power is worked out by the game, wherever it stands, and is what JavaScript says it is', () => {
  const kit = { __go: () => true, __at: [], check: () => {}, __pow: (x: number, y: number) => { n++; return x ** y; } }; let n = 0;
  const values = ['2 ** 3 ** 2', '(1 + 2) ** 2 * 3', 'o.a[1].b ** -o.f(2)', 'f(3)(2) ** .5 + 1', '[1, 2][1] ** 2', '-(2 ** 2)', 'o?.a[0] ** o.a[1].b', 'c ? 2 ** 3 : 3 ** 2', '((d => d ** 2)(5) ** 1.5) - 2 ** o.f(1)', 'Math.max(2, 3) ** 2 / 2 ** 2', '`${o.f(1)}`.length ** 2'];
  const src = `const o = { a: [3, { b: 2 }], f: x => x }, c = 0, f = a => b => a * b\nconst v = [${values.join(', ')}]\nlet z = 0, y = 7\nfor (let i = 0; i ** 2 < 50; i++) z += i ** 2\nwhile (z ** 2 > 9) z--\nfunction draw() { return z ** 2 }`;
  const out = new Function(...Object.keys(kit), ready(src, true).body)(...Object.values(kit)); out.new(); const s = out.get(), o = { a: [3, { b: 2 }], f: (x: number) => x }, f = (a: number) => (b: number) => a * b;
  assert.deepEqual(s.v, values.map((v) => new Function('o', 'c', 'f', `return ${v}`)(o, 0, f))); assert.deepEqual([s.z, s.y, out.fn.draw()], [3, 7, 9]); assert.doesNotMatch(ready(src, true).body, /\*\*/); assert.ok(n > 30);
});

test('page: a loop that never ends is stopped and its line said; words, strings and expressions are told apart', () => {
  const j = judge('let n = 0\nfunction step() {\n  while (n >= 0) n = 0\n}\nfunction draw() {}\ncheck("it goes", p => { p.wait(1) })', undefined, 1000);
  assert.match(j.checks[0].why!, /goes on and on/); assert.equal(j.checks[0].at, 3);
  assert.deepEqual(words('a / b / c; x = /a\\/b/g; `t${ {a:1}.a }` "q\\"r" 0x1F .5 1e3').map((w) => w.k).join(''), 'npnpnpnprpssddd');
});

test('page: the mathematics is the machine\'s to the last few bits, and the same bits everywhere', () => {
  const m = mathOf(() => 0) as unknown as Record<string, (...a: number[]) => number>, near = (a: number, b: number): boolean => Object.is(a, b) || Math.abs(a - b) <= 4e-15 * Math.max(1, Math.abs(b));
  for (let x = -20; x <= 20; x += 0.37) { for (const f of ['sin', 'cos', 'atan', 'tanh']) assert.ok(near(m[f](x), (Math as never)[f](x)), `${f}(${x}) ${m[f](x)}`); assert.ok(Math.abs(m.exp(x) / Math.exp(x) - 1) < 1e-14); if (x > 0) { assert.ok(near(m.log(x), Math.log(x))); assert.ok(Math.abs(m.pow(x, 1.7) / x ** 1.7 - 1) < 1e-13); } for (const y of [-3, 0, 2.5]) assert.ok(near(m.atan2(y, x), Math.atan2(y, x)), `atan2(${y}, ${x})`); }
  let h = 0; for (let i = 0; i < 2000; i++) h = (h * 31 + Math.floor((m.sin(i) + m.exp(m.cos(i)) + m.atan2(i, 7)) * 2 ** 40)) % 9007199254740881;
  assert.equal(h, 5821386081856008);
});

test('page: what is seen is what lies on top, by its colour', () => {
  const pen = new Pen(), c = pen as unknown as CanvasRenderingContext2D, see = (color: string) => spots(pen.look([], undefined, new Map()), (i) => i > 0 && i < SOLID && same(pen.colors[i - 1], color, false));
  pen.reset(); c.fillStyle = '#ff0000'; c.fillRect(10, 20, 100, 40); c.fillStyle = '#222'; c.fillRect(50, 0, 10, 100); c.save(); c.translate(300, 300); c.rotate(Math.PI / 2); c.fillStyle = 'rgb(255, 0, 0)'; c.fillRect(0, 0, 50, 20); c.restore(); c.globalAlpha = 0.2; c.fillStyle = '#00f'; c.fillRect(0, 0, 900, 500);
  assert.deepEqual(see('#f00').map((s) => [s.x, s.y, s.w, s.h]), [[10, 20, 40, 40], [60, 20, 50, 40], [280, 300, 20, 50]]); assert.equal(see('#00f').length, 0);
  c.globalAlpha = 1; c.fillStyle = '#0f0'; c.beginPath(); c.arc(600, 200, 50, 0, 7); c.fill(); pen.stale(); const [o] = see('#0f0'); assert.deepEqual([o.w, o.h], [100, 100]); assert.ok(Math.abs(o.n - Math.PI * 2500) < 60);
});

for (const g of games) test(`page: ${g} holds its checks, and slips in it are noticed`, async () => {
  const src = source(g), b = await physics(src), j = judge(src, b, 20000);
  assert.equal(j.broken, undefined); assert.deepEqual([...j.checks, ...j.own].filter((c) => !c.ok), []);
  if (process.platform === 'linux') { const m = missed(src, b, j, 0, 1, 60000, 8); assert.equal(m.tried, 8); assert.ok(m.caught > 0); }
});

test('page: the same keys give the same game, bit for bit, on every system', async () => {
  const said: Record<string, string> = {};
  for (const g of ['breakout', 'pinball', 'marble']) { const src = source(g), p = new Player(gameOf(src, await physics(src), false), 5); p.press('enter'); for (const [k, n] of [['space', 1], ['right', 40], ['up', 60], ['left', 90], ['down', 30]] as const) { p.hold(k, n); p.wait(20); } let h = 0x811c9dc5; for (const c of stateOf(p.kit)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; said[g] = h.toString(16); p.free(); }
  assert.deepEqual(said, { breakout: '65ee7661', pinball: '201ee71c', marble: 'a691ea46' });
});

test('page: what is wrong is said with its line, and nothing is called right', () => {
  const bad = judge('let n = 0\nfunction step() { n++; if (n > 30) nope() }\nfunction draw() { rect(0, 0, 10, 10, "#f00") }\ncheck("two red squares", p => { p.eq(p.see("#f00").length, 2) })', undefined, 1000);
  assert.match(bad.checks[0].why!, /is 1, should be 2/); assert.equal(bad.own[0].line, 2); assert.match(bad.own[0].why, /nope is not defined/);
  assert.match(judge('function draw() { rect(1, 2 }', undefined, 100).broken!.why, /SyntaxError/);
  const wide = judge('function title() { text("a title that is much too long to be read by anyone at all", 480, 100, 80) }\nfunction draw() {}', undefined, 1000); assert.match(wide.own[0].why!, /over the edge/); assert.equal(wide.own[0].note, 'look');
  // No time to finish a check is not the game's fault.
  const slow = judge('let n = 0\nfunction step() { for (let i = 0; i < 1e6; i++) n++ }\nfunction draw() {}\ncheck("c", p => { p.wait(100000) })', undefined, 1); assert.equal(slow.checks[0].note, 'late');
});

test('page: a check that only looks as if it asked is made to ask, or said to ask nothing', () => {
  const of = (body: string, draw = 'text("Coins " + n, 480, 100, 30)'): { ok: boolean; why?: string; note?: string }[] => { const j = judge(`let n = 100, x = 0\nfunction step() { x += 2 }\nfunction draw() { ${draw}; rect(x, 200, 20, 20, "#f00"); if (on("a")) rect(500, 300, 20, 20, "#0f0") }\n${body}`, undefined, 3000); assert.equal(j.broken, undefined); return j.checks; };
  // Standing alone, `p.says(..)` threw its answer away: 46 of the 72 of ten games made by an AI did (docs/PAGE-2026-12-23.ko.md, 5).
  const [alone, line, own, branch, part, whole, until, idle] = of("check('a', p => { p.says('Coins 7'); p.ok(true) })\ncheck('b', p => {\n  p.wait(1)\n  p.says('Coins 7')\n  p.ok(true)\n})\ncheck('c', p => p.ok(!p.says('Coins 7')))\ncheck('d', p => { if (n) p.says('no'); else p.says('Coins') })\ncheck('e', p => { p.says('10') })\ncheck('f', p => { p.says('100'); p.says('coins 100') })\ncheck('g', p => { p.until(() => p.says('100')); const v = p.says('7'); p.eq(v, false) })\ncheck('h', p => { p.wait(3); p.see('#f00') })");
  assert.match(alone.why!, /'Coins 7': the screen says "Coins 100"/); for (const c of [line, branch, part]) assert.equal(c.ok, false); for (const c of [own, whole, until]) assert.equal(c.ok, true, c.why); assert.match(idle.why!, /asks nothing/); assert.ok(idle.note);
  assert.deepEqual(of("check('a', p => { p.says('Coins') })", 'text("Coins " + n, 1400, 100, 30)').map((c) => c.ok), [false]); assert.deepEqual(of("check('a', p => { p.says('Coins') })", 'text("Coins " + n, 480, 100, 30); rect(300, 60, 400, 80, "#333")').map((c) => c.ok), [false]);
  // Words that no game means, keys held while something is done, and a speed that is of now though the thing goes faster and faster.
  assert.match(of("check('a', p => { p.wait(2); p.see('#f00'); p.ok(true) })", 'text("Coins " - n, 480, 100, 30)')[0].why!, /NaN/);
  assert.deepEqual(of("check('a', p => { p.hold('a', () => { p.wait(2); p.eq(p.see('#0f0').length, 1) }); p.wait(1); p.eq(p.see('#0f0').length, 0) })\ncheck('b', p => { p.near(p.speed('#f00').x, 120, .01) })").map((c) => c.ok), [true, true]);
  const fall = judge("let y = 0, v = 0\nfunction step() { v += 1 / 6; y += v }\nfunction draw() { rect(50, y, 20, 20, '#f00'); rect(100, Math.round(page.t * 1.7), 20, 20, '#00f') }\ncheck('a', p => { p.wait(60); p.near(p.speed('#f00').y, 635, 6); p.near(p.speed('#00f').y, 102, 2.1) })", undefined, 3000); assert.equal(fall.checks[0].ok, true, fall.checks[0].why);
});

test('page: the speed of a thing that is only coming in, or that something else is drawn onto', () => {
  const j = judge("let y = -60\nfunction step() { y += 2 }\nfunction draw() { rect(100, y, 40, 40, '#f00'); circle(500.25, y + 70, 9, '#0f0'); if (page.t % 6 < 3) poly([[495, y + 60], [505, y + 60], [500, y + 66]], '#fff') }\ncheck('a', p => { p.wait(12); p.near(p.speed('#f00').y, 120, 1) })\ncheck('b', p => { p.wait(9); p.near(p.speed('#0f0').y, 120, 6) })", undefined, 3000);
  assert.deepEqual(j.checks.map((c) => c.why), [undefined, undefined]);
});

test('page: slips are single, and none is put into a check', () => {
  const src = 'let a = 1\nfunction step() { if (a < 3 && !on("x")) a += 2 }\nfunction draw() {}\ncheck("c", p => { p.eq(a, 9) })', r = ready(src, true);
  for (const s of slips(src, r)) { assert.ok(s.line < 4); assert.doesNotThrow(() => ready(src.slice(0, s.at) + s.to + src.slice(s.end), true)); } assert.ok(slips(src, r).length >= 7);
});

test('page: the manual is what the tool carries into every request, and stays short', () => { assert.ok(GUIDE.length < 4600, `${GUIDE.length} letters`); });

test('page: one, none, card and record: what a page says and what a check may ask in a word', () => {
  const src = "const RED = '#ff2020', CYAN = '#20d0ff'\nlet n = 0\nfunction step() { if (hit('a')) { n = pick([5]); go('over') } }\nfunction draw() { sky('#203040'); rect(100, 100, 40, 20, RED) }\nfunction title() { card('A name that is long enough to be made smaller', CYAN, 'one', 'two') }\nfunction over() { card('Done', '', 'Score ' + n, 'Least ' + record(n, true)) }\n";
  const of = (c: string): string[] => judge(`${src}check('title', p => { ${c} })`, undefined, 3000).checks.map((v) => v.why ?? 'ok');
  assert.deepEqual(of("p.one(CYAN, { w: 340, h: 44 }); p.none(RED, '#ffff00'); p.says('one'); p.says('Press Enter to start'); p.press('enter'); const a = p.one(RED, { x: 100, w: [30, 50], cy: 110 }); p.eq(a.h, 20)"), ['ok']);
  assert.match(of("p.press('enter'); p.one(RED, { x: 104 })")[0], /x is 100, should be 104, give or take 2/); assert.match(of("p.press('enter'); p.one(RED, { w: [50, 60] })")[0], /w is 40, should be 50 to 60/); assert.match(of('p.one(RED)')[0], /0 patches of #ff2020, should be one/); assert.match(of('p.none([CYAN])')[0], /is on the screen/); assert.match(of('p.one(CYAN, { width: 3 })')[0], /no width/);
  // The least is kept from one game to the next, and is 0 before there is one.
  assert.deepEqual(of("p.eq(record(), 0); p.press('enter'); p.press('a'); p.wait(1); p.says('Least 5'); p.press('enter'); p.eq(record(9, true), 5); p.eq(record(3, true), 3); p.reopen(); p.eq(record(), 3)"), ['ok']);
});

test('page: what an earlier look at a game kept in the browser is no part of the next', { skip: findChrome() ? false : 'no Chrome', timeout: 120000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'kiln-page-')), eyes = new Eyes();
  try {
    writeFileSync(join(t, 'game.js'), "let best = Number(localStorage.getItem('b') || 0), n = 0\nfunction step() { if (++n > 100) localStorage.setItem('b', n) }\nfunction draw() { text('best ' + best, 480, 100) }\ncheck('it counts', p => { p.wait(5); p.eq(n, 5) })");
    eyes.start(); for (let i = 0; i < 2; i++) { const r = await go(t, { eyes, slips: 0 }); assert.equal(r.code, 0, r.text); }
  } finally { await eyes.end(); rmSync(t, { recursive: true, force: true, maxRetries: 3 }); }
});

test('page: build writes a page, and the tool answers with words and a picture', { skip: findChrome() ? false : 'no Chrome', timeout: 120000 }, async () => {
  const t = mkdtempSync(join(tmpdir(), 'kiln-page-'));
  try {
    cpSync(join(GAMES, 'breakout'), join(t, 'g'), { recursive: true }); const files = buildPage(join(t, 'g'), join(t, 'out')); assert.ok(files.includes('index.html') && files.includes('engine/web/page.js')); assert.ok(!files.some((f) => /backends/.test(f)));
    // With 3D physics too: the page itself runs, and is where the checks are after the same keys (go says so if not).
    const three = spawnSync(process.execPath, [root('src/cli.ts'), 'go', join(GAMES, 'marble'), '--verify'], { encoding: 'utf8', timeout: 60000 }); assert.equal(three.status, 0, three.stdout + three.stderr); assert.doesNotMatch(three.stdout, /NOT CHECKED: whether the page runs/);
    const cli = root('src/cli.ts'), r = spawnSync(process.execPath, [cli, 'go', join(t, 'g'), '--picture', join(t, 'p.png')], { encoding: 'utf8', timeout: 60000 }); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /Nothing wrong found: 9 checks/); assert.match(r.stdout, /slips/); assert.ok(readFileSync(join(t, 'p.png')).length > 5000);
    // A slip in the game: verify says so.
    writeFileSync(join(t, 'g', 'game.js'), source('breakout').replace('score += 10', 'score += 20')); const v = spawnSync(process.execPath, [cli, 'go', join(t, 'g'), '--verify'], { encoding: 'utf8' }); assert.equal(v.status, 1); assert.match(v.stdout, /WRONG {2}a brick that is hit/);
    const s = spawn(process.execPath, [cli, 'mcp', '--page'], { stdio: ['pipe', 'pipe', 'ignore'] }); let said = ''; s.stdout.on('data', (d: Buffer) => { said += d; });
    const ask = (o: object): void => { s.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`); }, code = source('snake');
    ask({ id: 1, method: 'tools/list' }); ask({ id: 2, method: 'tools/call', params: { name: 'game', arguments: { dir: join(t, 'n'), code } } }); ask({ id: 3, method: 'tools/call', params: { name: 'game', arguments: { dir: join(t, 'n'), edits: [{ old: 'nowhere', new: '' }] } } });
    const gone = new Promise((ok) => { s.once('exit', ok); }); s.stdin.end(); await gone;
    const [a, b, c] = said.trim().split('\n').map((l) => JSON.parse(l)); assert.equal(a.result.tools.length, 1); assert.equal(b.result.content[1].type, 'image'); assert.match(b.result.content[0].text, /8 checks hold/); assert.ok(existsSync(join(t, 'n', 'verify'))); assert.ok(c.result.isError);
  } finally { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); }
});
