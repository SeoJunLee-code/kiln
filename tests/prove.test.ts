// kiln prove without a browser: the player model (keys, the page's own keys, clicks, scene
// loads), the screen it reads, witness search, verdicts and evidence that replays.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Game, KEYS_V2, NAMED, Player, colorDistance, prove, proveCommand, reachesPast, replay } from '../src/prove.ts';
import { run } from '../src/run.ts';
import { at, screenOf, boundsOf, toneOf } from '../src/screen.ts';
import { parseScene } from '../src/scene.ts';

const TITLE = `# title
entity name
  pin top 0 2.5
  label Demo gold

entity start
  pin center
  box 4 1.2
  sprite color=teal
  label Start
  button start load:level.kiln
`;
const LEVEL = `world hz=60
prefab hero
  box 0.8 0.8
  vel
  ctrl 4
  sprite @
prefab coin
  box 0.5 0.5
  tag coin
  trigger hero coin despawn-self
  sprite o gold

entity map
  pos 0 0
  tiles spawn=@:hero,o:coin
    #########
    #@..o...#
    #.......#
    #########

entity score
  pos 7 0.9
  label Coins:_% gold
  tally coin
`;
const BOARD = `world hz=60
prefab cell
  box 0.9 0.9
  sprite color=#203040
  button cell
entity board
  pos 0 0
  tiles spawn=o:cell
    oooo
    oooo
    oooo
entity note
  pin top-left 0.2 0.2
  label Board
`;
const SPACE = `world hz=60
entity floor
  pos -5 1 -5
  box 10 1 10
  solid
  sprite color=#808080
entity crate
  pos -0.5 -1 -0.5
  box 1 1 1
  sprite color=red
entity eye
  pos 0 0 0
  box 0.1 0.1 0.1
  eye 0 -2 6 fov=60
entity hud
  pin top-left 0.2 0.2
  label Lap_1/3
entity loose
  pos 3 -2 0
  label in_the_world
`;

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-prove-'));
  for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
  return dir;
}

test('prove: the key tables are the player page\'s, and the page takes no key for itself', () => {
  const src = readFileSync(fileURLToPath(new URL('../web/player.ts', import.meta.url)), 'utf8');
  const table = (name: string): Record<string, string> => {
    const body = new RegExp(`const ${name}: Record<string, string> = \\{([^}]*)\\}`).exec(src)![1];
    return Object.fromEntries([...body.matchAll(/(?:'([^']+)'|(\w+)):\s*'(\w+)'/g)].map((m) => [m[1] ?? m[2], m[3]]));
  };
  assert.deepEqual(table('KEYS'), KEYS_V2);
  assert.deepEqual(table('NAMED'), NAMED);
  assert.match(src, /named = \(key: string\): string \| undefined => NAMED\[key\] \?\? \(\/\^\[c-z0-9\]\$\/\.test\(key\)/);
  assert.doesNotMatch(src, /e\.key === 'p'/);
});

test('prove: a click reaches a button, a scene opens 0.1 s after its button is pressed, and each stretch replays with run', async () => {
  const dir = folder({ 'title.kiln': TITLE, 'level.kiln': LEVEL });
  const g = await Game.open(dir);
  assert.equal(g.entry, 'title.kiln');
  const p = Player.open(g);
  assert.ok(p.screen().has('Demo') && p.screen().has('Start'));
  p.click(10, 10); // nothing there
  p.wait(0.1);
  p.click('Start');
  p.wait(0.05);
  assert.ok(p.screen().has('Start'), 'the old scene is still shown for a moment');
  p.wait(0.1);
  assert.ok(p.screen().has('Coins: 0'), p.screen().read());
  const ev = p.evidence();
  assert.equal(ev.segments.length, 2);
  assert.equal(ev.segments[0].scene, 'title.kiln');
  assert.match(ev.segments[0].input, /^6 start tap\n$/);
  const r = run(TITLE, { input: ev.segments[0].input, ticks: ev.segments[0].ticks });
  assert.equal(r.hash, ev.segments[0].hash);
  const again = await replay(ev, dir);
  assert.ok(again.ok, again.lines.join('\n'));
});

test('prove: what is not a button shows its scene 0.6 s longer, and a key held on is pressed in the next scene once the keyboard repeats it', async () => {
  const g = await Game.open(folder({
    'a.kiln': 'world hz=60\nentity go\n  pos 0 0\n  box 2 1\n  label A\n  button on load:b.kiln key=enter\n',
    'b.kiln': 'world hz=60\nentity word\n  pin center\n  label B\nentity go\n  pos 0 2\n  box 2 1\n  button on emit:end key=enter\nentity out\n  when end load:c.kiln\n',
    'c.kiln': 'world hz=60\nentity word\n  pin center\n  label C\n',
    'kiln.json': '{"start":"a.kiln"}',
  }));
  const p = Player.open(g);
  p.tap('Enter').wait(0.5);
  assert.ok(p.screen().has('B'), `one press goes on by one scene: ${p.screen().read()}`);
  p.tap('Enter').wait(0.3);
  assert.ok(p.screen().has('B'), 'time to see why');
  p.wait(0.3);
  assert.ok(p.screen().has('C'));
  const q = Player.open(g);
  q.keyDown('Enter').wait(0.4);
  assert.ok(q.screen().has('B') && !q.evidence().segments.at(-1)!.input, 'not repeated yet');
  q.wait(0.2);
  assert.match(q.evidence().segments.at(-1)!.input, /enter down/);
});

test('prove, page v1 (before #146): P pauses the page (the game is not told), R starts the scene again, keys off the table send nothing', async () => {
  const g = await Game.open(folder({ 'level.kiln': LEVEL }));
  const p = Player.open(g, undefined, 'v1');
  p.wait(0.5);
  const t = p.world.tick;
  p.tap('p');
  p.wait(1);
  assert.ok(p.world.tick - t <= 7, `paused: ${p.world.tick - t} ticks went by`);
  p.tap('p');
  p.wait(0.5);
  assert.ok(p.world.tick > t + 20);
  for (const k of ['n', 'c', 'Escape', '-', '+']) p.tap(k);
  p.move(100, 100);
  assert.equal(p.evidence().segments.at(-1)!.input, '', 'nothing reached the game');
  p.tap('r');
  assert.ok(p.world.tick < 10, 'R started the scene again');
});

test('prove: search finds a play that shows a goal, and the witness replays to the same hash', async () => {
  const dir = folder({ 'level.kiln': LEVEL });
  const g = await Game.open(dir);
  const p = Player.open(g);
  const r = p.search({ goal: (s) => s.has('Coins: 1'), keys: ['ArrowRight', 'ArrowLeft', 'ArrowDown'], step: 0.25, seconds: 5, budget: 10 });
  assert.ok(r.found, r.why);
  assert.ok(r.found!.screen().has('Coins: 1'));
  const again = await replay(r.found!.evidence(), dir);
  assert.ok(again.ok, again.lines.join('\n'));
  // A goal out of reach in the range: none, and why says what was tried.
  const none = Player.open(g).search({ goal: (s) => s.has('Coins: 5'), keys: ['ArrowRight'], step: 0.5, seconds: 2, budget: 5 });
  assert.equal(none.found, null);
  assert.match(none.why, /none|no play/);
});

test('prove: the screen finds a board, buttons with their labels, colours', async () => {
  const g = await Game.open(folder({ 'board.kiln': BOARD }));
  const s = Player.open(g).screen();
  const b = s.lattice()!;
  assert.equal(b.cols, 4);
  assert.equal(b.rows, 3);
  assert.equal(s.buttons().length, 12);
  assert.equal(s.colorAt(...b.middle(1, 1)), '#203040');
  assert.ok(colorDistance('#203040', s.background) > 20);
  assert.ok(s.has('Board'));
  assert.equal(s.number(/Board/), undefined);
});

test('prove: in 3D the boxes are projected, rays find the nearest, and the text that stands in the scene is listed with its depth', () => {
  const w = parseScene(SPACE).world;
  const s = screenOf(w, boundsOf(w));
  assert.equal(s.mode, '3d');
  const crate = s.items.find((i) => i.color === '#ff0000')!;
  assert.ok(crate && crate.depth! > 0);
  assert.equal(at(s, crate.x + crate.w / 2, crate.y + crate.h / 2)?.color, '#ff0000');
  assert.equal(at(s, crate.x + crate.w / 2, s.height - 5)?.color, '#808080', 'the floor below it');
  const texts = s.items.filter((i) => i.kind === 'text').map((i) => [i.text, i.depth !== undefined]);
  assert.deepEqual(texts, [['in the world', true], ['Lap 1/3', false]]);
  assert.equal(toneOf('coin'), toneOf('coin'));
});

test('prove: rows pass, fail, are left to a person, or fail on what the screen does not show', async () => {
  const dir = folder({ 'title.kiln': TITLE, 'level.kiln': LEVEL });
  const checks = join(dir, 'checks.ts');
  writeFileSync(checks, `export default (c) => {
  c.row(1, (p) => p.screen().has('Demo') ? p.pass('title') : p.fail(p.screen().read()));
  c.row(2, (p) => { p.click('Start').wait(1); return p.screen().has('Coins: 3') ? p.pass('three') : p.fail(p.screen().read()); });
  c.row(3, (p) => { p.click('Quit'); return p.pass('never'); });
  c.human(4, 'a person listens');
};
`);
  const r = await prove(dir, checks);
  assert.deepEqual(r.rows.map((x) => x.v), ['pass', 'fail', 'fail', 'human']);
  assert.match(r.rows[2].why, /no text Quit/);
  assert.ok(r.rows[1].evidence!.segments.length === 2);
});

test('prove: a check that reaches past the keys and the screen is not run', async () => {
  assert.deepEqual(reachesPast(`import type { Checks } from '../../../src/prove.ts';\n// p.world is not for checks\nexport default (c) => c.row(1, (p) => p.screen().has('x') ? p.pass('') : p.fail(p.errors.length ? 'threw' : ''));`), []);
  for (const src of ["import { readFileSync } from 'node:fs';", 'c.row(1, (p) => p.world.tick);', "const m = await import('../game/x.ts');", 'p.game.dir', 's.raw.solids.length', 'p.evidence().segments[0].input']) assert.ok(reachesPast(src).length, src);
  const dir = folder({ 'level.kiln': LEVEL });
  writeFileSync(join(dir, 'peek.ts'), 'export default (c) => c.row(1, (p) => p.world.tick > 0 ? p.pass("") : p.fail(""));\n');
  const r = await prove(dir, join(dir, 'peek.ts'));
  assert.match(r.error!, /reach past/);
  assert.equal(r.rows.length, 0);
});

const POINTER = `export default (k) => { k.component('seen', 'where the pointer was', [{ name: 'x', type: 'fx', default: 0 }, { name: 'down', type: 'int', default: 0 }]);
  k.system((w) => { for (const id of w.query('seen')) { const s = w.get(id, 'seen'); if (w.pointer) s.x = w.pointer.x; if (w.on('mouse')) s.down++; } }); };
`;

test('prove, page v2 (since #146): every key reaches the game by name, a quick tap is seen, the pointer and the button reach a game that reads them', async () => {
  const g = await Game.open(folder({ 'level.kiln': LEVEL }));
  const p = Player.open(g);
  p.wait(0.2).keyDown('p').keyUp('p');
  p.tap('Escape').tap(' ').tap('n');
  p.wait(0.2);
  const input = p.evidence().segments.at(-1)!.input;
  assert.match(input, /^12 p down\n13 p up\n/, 'down and up in one tick: up at the next');
  assert.match(input, /escape down/);
  assert.match(input, /a down\n\d+ space down/);
  assert.match(input, /n down/);
  assert.ok(p.world.tick > 20, 'P did not pause the page');
  // A game whose script reads the pointer gets it, in world units, and the button as `mouse`.
  const dir = folder({ 'board.kiln': BOARD.replace('world hz=60', 'world hz=60\nuse ./seen.ts') + 'entity eye\n  seen 0 0\n', 'seen.ts': POINTER });
  const q = Player.open(await Game.open(dir));
  const b = q.screen().lattice()!;
  q.wait(0.1).move(...b.middle(2, 1)).wait(0.1);
  q.drag([b.middle(0, 0), b.middle(3, 2)], 0.3).wait(0.1);
  const ev = q.evidence(), text = ev.segments.at(-1)!.input;
  assert.match(text, /pointer 2\.\d+ 1\.\d+/);
  assert.match(text, /mouse down[\s\S]*mouse up/);
  assert.match(text, /cell\d* tap/);
  const again = await replay(ev, dir);
  assert.ok(again.ok, again.lines.join('\n'));
  // A game that does not read it gets neither.
  const r = Player.open(await Game.open(folder({ 'board.kiln': BOARD })));
  r.move(100, 100).drag([[50, 50], [80, 80]]);
  assert.doesNotMatch(r.evidence().segments.at(-1)!.input, /pointer|mouse/);
});

test('prove: the tick the button goes down in keeps the place it went down at; a move after it in that tick is the next tick\'s', async () => {
  const seen = POINTER.replace('s.down++; }', 's.down++; s.log = (s.log ? s.log + " " : "") + w.tick + (w.on("mouse") ? "down" : "up") + (w.pointer ? Math.floor(w.pointer.x / 65536) : "none"); }').replace("default: 0 }]);", "default: 0 }, { name: 'log', type: 'str', default: '' }]);");
  const g = await Game.open(folder({ 'board.kiln': BOARD.replace('world hz=60', 'world hz=60\nuse ./seen.ts') + 'entity eye\n  seen 0 0 at\n', 'seen.ts': seen }));
  const at = (p: Player): string => { const id = p.world.ids.get('eye')!; return String((p.world.get(id, 'seen') as { log: string }).log); };
  const open = (): { p: Player; b: NonNullable<ReturnType<ReturnType<Player['screen']>['lattice']>> } => { const p = Player.open(g); return { p, b: p.screen().lattice()! }; };
  const input = (p: Player): string[] => p.evidence().segments.at(-1)!.input.trim().split('\n').filter((l) => /pointer|mouse/.test(l)).map((l) => l.replace(/(\d+)\.\d+ .*/, '$1'));
  const T = 6, press = (go: (p: Player, m: (c: number) => [number, number]) => void): Player => { const { p, b } = open(); p.wait(0.05).move(...b.middle(1, 0)).wait(0.05); go(p, (c) => b.middle(c, 0)); p.wait(0.1); return p; };
  // Down at 0, on to 2 and 3 in the same tick: down at 0, then at 3.
  let p = press((q, m) => q.mouseDown(...m(0)).move(...m(2)).move(...m(3)));
  assert.deepEqual(input(p).slice(1, 4), [`${T} pointer 0`, `${T} mouse down`, `${T + 1} pointer 3`]);
  assert.match(at(p), / 5up1 6down0 7down3( |$)/, 'the game sees the press where it was');
  // Back to where the pointer was before the press: that is a move too.
  p = press((q, m) => q.mouseDown(...m(0)).move(...m(1)));
  assert.deepEqual(input(p).slice(1, 4), [`${T} pointer 0`, `${T} mouse down`, `${T + 1} pointer 1`]);
  // Down where it already is, then away: the press stays there.
  p = press((q, m) => q.mouseDown(...m(1)).move(...m(3)));
  assert.deepEqual(input(p).slice(1, 3), [`${T} mouse down`, `${T + 1} pointer 3`]);
  // Down, away and up in one tick: up at the next, at the place it was let go.
  p = press((q, m) => q.mouseDown(...m(0)).move(...m(3)).mouseUp(...m(3)));
  assert.deepEqual(input(p).slice(1, 5), [`${T} pointer 0`, `${T} mouse down`, `${T + 1} pointer 3`, `${T + 1} mouse up`]);
  // Nothing waits when nothing went down: a move is this tick's, also one before the press and one a tick after it.
  p = press((q, m) => q.move(...m(2)).move(...m(3)));
  assert.deepEqual(input(p).slice(1), [`${T} pointer 3`]);
  p = press((q, m) => { q.move(...m(3)).mouseDown(...m(0)); q.frame(); q.move(...m(2)); });
  assert.deepEqual(input(p).slice(1, 4), [`${T} pointer 0`, `${T} mouse down`, `${T + 1} pointer 2`]);
});

test('prove: running out of wall clock is unknown, never a verdict; a search is bounded by counts; --page takes v1 or v2', async () => {
  const dir = folder({ 'level.kiln': LEVEL });
  writeFileSync(join(dir, 'slow.ts'), `import { OutOfTime } from '${new URL('../src/prove.ts', import.meta.url).href}';
export default (c) => {
  c.row(1, (p) => { p.search({ goal: () => false, keys: ['ArrowRight', 'ArrowDown'], step: 0.1, seconds: 60, states: 1e9, budget: 0.05 }); return p.fail('never'); });
  c.row(2, () => { throw new OutOfTime('my own loop hit its cap'); });
};
`);
  const r = await prove(dir, join(dir, 'slow.ts'));
  assert.deepEqual(r.rows.map((x) => x.v), ['unknown', 'unknown']);
  assert.match(r.rows[0].why, /out of time: a search ran past its 0.05 s safety cap/);
  // The same search with a count gives the same answer twice.
  const g = await Game.open(dir);
  const a = Player.open(g).search({ goal: (s) => s.has('Coins: 1'), keys: ['ArrowRight', 'ArrowDown'], states: 40, seconds: 5 });
  const b = Player.open(g).search({ goal: (s) => s.has('Coins: 1'), keys: ['ArrowRight', 'ArrowDown'], states: 40, seconds: 5 });
  assert.equal(a.tried, b.tried);
  assert.equal(a.found?.evidence().end.hash, b.found?.evidence().end.hash);
  const bad = await proveCommand([dir, join(dir, 'slow.ts'), '--page', 'V1']);
  assert.equal(bad.code, 2);
  assert.match(bad.text, /--page takes v1 or v2/);
});

test('the S1 checks: a climb that gets faster and then holds a top speed is not called wrong, and one that never gets faster is', async () => {
  const at = (x: string): string => fileURLToPath(new URL(`../proof/${x}`, import.meta.url)), made = at('ttvg/v12/S1-kiln-1/run/game'), script = readFileSync(join(made, 'game.ts'), 'utf8'), push = '      g.vy += Math.trunc(acc / w.hz);';
  assert.ok(script.includes(push));
  const row = async (text: string): Promise<{ v: string; why: string }> => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-prove-s1-'));
    cpSync(made, dir, { recursive: true });
    writeFileSync(join(dir, 'game.ts'), text);
    return (await prove(dir, at('prove/checks/S1.ts'), { only: [3] })).rows[0];
  };
  const as = await row(script);
  assert.equal(as.v, 'unknown', as.why);
  assert.match(as.why, /rises faster for 0\.27 s, then holds a top speed/);
  assert.equal((await row(script.replace('if (g.vy < -F(6)) g.vy = -F(6);', ''))).v, 'pass');
  for (const wrong of ['      g.vy = acc > 0 ? F(6) : -F(6);', '      if (acc < 0) g.vy += Math.trunc(acc / w.hz); else if (g.vy < 0) g.vy = 0;']) assert.equal((await row(script.replace(push, wrong))).v, 'fail', wrong);
});

test('the S1 checks: a game drawn in a part of the page, that keeps what was picked up at its side, passes; its bugs do not', async () => {
  const at = (x: string): string => fileURLToPath(new URL(`../proof/${x}`, import.meta.url)), made = at('ttvg/v12/S1-kiln-2/run/game'), script = readFileSync(join(made, 'run.ts'), 'utf8');
  const fails = async (was: string, now: string, only: number[]): Promise<number[]> => {
    assert.ok(script.includes(was), was);
    const dir = mkdtempSync(join(tmpdir(), 'kiln-prove-s1-'));
    cpSync(made, dir, { recursive: true });
    writeFileSync(join(dir, 'run.ts'), script.replace(was, () => now));
    return (await prove(dir, at('prove/checks/S1.ts'), { only })).rows.filter((r) => r.v !== 'pass').map((r) => r.n);
  };
  assert.deepEqual(await fails('g.coins++;', 'g.coins++;', [4, 5, 7, 10, 11]), []);
  assert.deepEqual(await fails('{ g.coins++; park(w, id); }', '{ if (!o.dir) { g.coins++; o.dir = 1; } }', [5]), [5]);
  assert.deepEqual(await fails('g.dist = 0; g.coins = 0;', 'g.dist = g.best ? k.fx(40) : 0; g.coins = 0;', [7]), [7]);
});

test('the S1 checks: a game whose end is another scene (the runner starter) is read as one that ends where it was played', async () => {
  const at = (x: string): string => fileURLToPath(new URL(`../${x}`, import.meta.url)), made = at('templates/runner');
  const [bar, again, same, pause] = (await prove(made, at('proof/prove/checks/S1.ts'), { only: [6, 7, 8, 9] })).rows.map((r) => `${r.n} ${r.v} ${r.why}`);
  assert.match(bar, /^6 pass touching nothing, the run ended on a bar .*Run over \| 17 m/);
  assert.match(again, /^7 pass .*new run from 0 m, 0 coins/);
  assert.match(same, /^8 pass both runs ended at 17 m against the same obstacle/);
  assert.match(pause, /^9 pass P at 12 m: "Paused/);
  // A panel with another distance than the run's: that is the reason given, not what follows from it.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-prove-runner-')), script = readFileSync(join(made, 'runner.ts'), 'utf8'), was = 'g.last = g.dist;';
  assert.ok(script.includes(was));
  cpSync(made, dir, { recursive: true });
  writeFileSync(join(dir, 'runner.ts'), script.replace(was, 'g.last = 0;'));
  for (const r of (await prove(dir, at('proof/prove/checks/S1.ts'), { only: [6, 7] })).rows) {
    assert.equal(r.v, 'fail');
    assert.match(r.why, /the panel says 0 m, and the run had shown \d\d m when it ended/);
  }
});
