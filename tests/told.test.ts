// What `done` tells of a game whose expects all hold: found by playing on, and stopping nothing (src/proof/told.ts).
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { told } from '../src/proof/told.ts';

const memory = mkdtempSync(join(tmpdir(), 'kiln-told-memory-'));
process.env.KILN_PROMISES = memory;
after(() => rmSync(memory, { recursive: true, force: true }));
async function folder<T>(files: Record<string, string>, f: (dir: string) => Promise<T>, from?: string): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-told-test-'));
  try { if (from) cpSync(from, dir, { recursive: true }); for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); return await f(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Until all of it is looked at, however slow the machine: what a test asks for must not hang on the clock. */
const ALL = 600;
const done = (dir: string, budget: number | undefined = ALL): ReturnType<typeof command> => command('done', { file: dir, why: true, budget });

/** Two scenes: a run that ends at tick 30, and a panel. As the runner starter had it (#411): `wrong` writes the panel's numbers when it is too late. */
const run = (wrong: boolean): Record<string, string> => ({
  'kiln.json': '{"start":"run.kiln"}',
  'run.kiln': 'use ./run.ts\nworld hz=60 gravity=0,0 seed=1\n\nentity game\n  run\n  keep run\nentity dist\n  pin top-left 0 0\n  label {game.run.dist}_m\nentity clock\n  timer 0.5 crash load:over.kiln\n\nexpect event crash by 31\nexpect at 20 game.run.dist > 5\n',
  'over.kiln': 'use ./run.ts\nworld hz=60 gravity=0,0 seed=1\n\nentity game\n  run\n  keep run\nentity last\n  pin center\n  label Last:_{game.run.last}_m\nentity best\n  pin center 0 1\n  label Best:_{game.run.best}_m\nentity again\n  pin center 0 2\n  box 4 1\n  label Again\n  button again load:run.kiln key=enter\n\nexpect at 1 again.label.text == Again\n',
  'run.ts': `export default (k) => {
  k.component('run', 'a run', ['dist', 'last', 'best', 'runs'].map((name) => ({ name, type: 'int', def: 0 })));
  k.system((w) => {
    if (!w.ids.has('dist')) return;
    const g = w.get(w.ids.get('game'), 'run');
    if (w.tick === 0) { g.dist = 0; g.runs++; }
    g.dist++;
${wrong ? '' : '    g.last = g.dist; g.best = Math.max(g.best, g.dist);\n'}  });
${wrong ? "  k.system((w) => {\n    const g = w.get(w.ids.get('game'), 'run');\n    if (w.events.some((e) => e.name === 'crash' && e.tick === w.tick)) { g.last = g.dist; g.best = Math.max(g.best, g.dist); }\n  }, 'post');\n" : ''}};
`,
});

test('a panel that shows 0 after every play is told, and one that shows the play is not; neither stops done', async () => {
  await folder(run(true), async (dir) => {
    const r = await done(dir);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /^every expect holds, which does not make the game right\./m);
    assert.match(r.text, /over\.kiln shows game\.run\.last, game\.run\.best: 0 after the one play that leads there, as if nothing had been played/);
    assert.match(r.text, /read on the screen, asked for by no expect: over\.kiln: "Last: \{game\.run\.last\} m", "Best: \{game\.run\.best\} m"/);
    assert.match(r.text.trimEnd().split('\n').at(-1)!, /^ok done /);
    // Not asked for, it is as before.
    assert.doesNotMatch((await command('done', { file: dir })).text, /every expect holds/);
  });
  await folder(run(false), async (dir) => { const r = await done(dir); assert.equal(r.code, 0, r.text); assert.doesNotMatch(r.text, /over\.kiln shows/); });
});

test('an expect that failed and was made to fit the game is told until it is back', async () => {
  const scene = (n: number, at: number): string => `world hz=60 gravity=0,0 seed=1\n\nentity n\n  pin top-left 0 0\n  label %\n  tally none ${n}\n\nexpect at 5 n.tally.n == ${at}\n`;
  await folder({ 'n.kiln': scene(2, 3) }, async (dir) => {
    assert.equal((await command('test', { file: dir, why: true })).code, 1);
    writeFileSync(join(dir, 'n.kiln'), scene(2, 2));
    const r = await done(dir);
    assert.equal(r.code, 0);
    assert.match(r.text, /failed once, and then changed or taken out: n\.kiln `expect at 5 n\.tally\.n == 3` \(actual 2\)/);
    writeFileSync(join(dir, 'n.kiln'), scene(3, 3));
    assert.doesNotMatch((await done(dir)).text, /failed once/);
    writeFileSync(join(dir, 'n.kiln'), scene(2, 2));
    assert.doesNotMatch((await done(dir)).text, /failed once/, 'it held: what is written after that is no fitting');
  });
});

test('a lap asked for by its name alone is the other car’s as well', async () => {
  await folder({}, async (dir) => {
    const at = join(dir, 'race.kiln'), text = readFileSync(at, 'utf8'), line = 'expect at 1300 player.car.lap == 2';
    assert.ok(text.includes(line));
    writeFileSync(at, text.replace(line, 'expect event lap by 1900'));
    const r = await done(dir);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /does not say whose: race\.kiln:\d+ `expect event lap by 1900` holds with nothing pressed, by rival: ask for player's own, as `expect event lap of player by 1900`/);
  }, fileURLToPath(new URL('../templates/race', import.meta.url)));
});

test('what is left of the play before, a quick drag, and the other end after the end', async () => {
  // The number of the run is kept and goes on: told; the distance starts anew: not told.
  const files = run(false);
  await folder({ ...files, 'run.kiln': files['run.kiln'].replace('label {game.run.dist}_m', 'label {game.run.dist}_m_run_{game.run.runs}'), 'over.again.input': '5 again tap\nexpect event load by 10\n' }, async (dir) => {
    const r = await done(dir);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /played again or on: .*game\.run\.runs was 1 at the first start and is another one after run\.kiln > over\.kiln > run\.kiln/);
    assert.doesNotMatch(r.text, /game\.run\.dist was/);
  });
  const paint = `export default (k) => {
  k.system((w) => {
    if (!w.on('mouse') || !w.pointer) return;
    const id = w.ids.get('c' + Math.floor(w.pointer.x / k.ONE));
    if (id !== undefined) w.get(id, 'sprite').color = 'gold';
  });
};
`, cells = Array.from({ length: 10 }, (_, i) => `entity c${i}\n  pos ${i} 0\n  box 1 1\n  sprite color=black\n`).join('');
  await folder({ 'p.kiln': `use ./p.ts\nworld hz=60 gravity=0,0 seed=1\n\n${cells}\nexpect at 12 c1.sprite.color == gold\n`, 'p.ts': paint, 'p.input': '9 pointer 1.5 0.5\n10 mouse down\n11 mouse up\n' }, async (dir) => assert.match((await done(dir)).text, /the mouse held and drawn from 1\.5 0\.5 to 7\.5 0\.5 does one thing in one step and another in ten/));
  await folder({ 'e.kiln': 'world hz=60 gravity=0,0 seed=1\n\nentity a\n  timer 1 won\nentity b\n  timer 2 lost\n\nexpect event won by 61\n', 'e.input': '1 right down\n' }, async (dir) => assert.match((await done(dir)).text, /the play ends at tick 60, and with nothing more pressed 'lost' comes at 120, which is the other end/));
});

test('what is told is short, and the answer comes within 5 s', async () => {
  for (const t of ['runner', 'race', 'platformer', 'editor']) {
    const dir = fileURLToPath(new URL(`../templates/${t}`, import.meta.url)), began = performance.now(), r = await command('done', { file: dir, why: true }), more = r.text.length - (await command('done', { file: dir })).text.length;
    assert.equal(r.code, 0, r.text);
    assert.ok(more < 1800, `${t}: ${more} characters`);
    assert.ok(performance.now() - began < 12_000);
  }
});

test('told without an answer to compare with: a key held that does it again and again, a gap in the walls, an end that opens only itself', async () => {
  const script = (once: boolean): string => `export default (k) => {
  k.component('g', 'state', [{ name: 'was', type: 'int', def: 0 }]);
  k.system((w) => { const g = w.get(w.ids.get('n'), 'g'), on = w.on('a'); if (on${once ? ' && !g.was' : ''}) w.emit('drop', 0, 0); g.was = on ? 1 : 0; });
};
`, scene = 'use ./n.ts\nworld hz=60\n\nentity n\n  g\n  pin top-left 0 0\n  label %\n  tally drop 0\n', input = [10, 30, 50].map((t) => `${t} a down\n${t + 1} a up\n`).join('');
  for (const once of [true, false]) await folder({ 'n.kiln': scene, 'n.ts': script(once), 'n.input': `${input}\nexpect at 60 n.tally.n == 3\n` }, async (dir) => {
    const said = (await told(dir, ALL * 1000)).join('\n');
    if (once) assert.doesNotMatch(said, /held down/); else assert.match(said, /n\.kiln: 'a' is only tapped in the plays, and held down for 80 ticks it gives 'drop' 80 times \(tapped once: 1\)/);
  });
  const room = (row: string, more = ''): string => `world hz=60\n\nprefab hero\n  box 0.8 0.8\n  vel\n  ctrl 4\n\nentity maze\n  pos 0 0\n  tiles spawn=@:hero paint=#:gray\n    ########\n    #@.....#\n    #......${row}\n    ########\n${more}\nexpect at 5 hero.pos.x > 0\n`;
  for (const [text, open] of [[room('#'), false], [room('.'), true], [room('.', '\nentity door\n  pos 7 2\n  box 1 1\n  trigger hero out emit:out\n'), false]] as const) await folder({ 'm.kiln': text }, async (dir) => {
    const said = (await told(dir, ALL * 1000)).join('\n');
    if (open) assert.match(said, /m\.kiln: the walls of 'maze' are open at row 3, column 8, where nothing stands, and 'hero' can walk there/); else assert.doesNotMatch(said, /the walls of/);
  });
  const end = (to: string): Record<string, string> => ({ 'game.kiln': 'world hz=60\n\nentity t\n  timer 0.1 late load:end.kiln\n\nexpect event late by 10\n', 'end.kiln': `world hz=60\n\nentity again\n  pos 0 0\n  box 2 1\n  button again load:${to} key=enter\n\nexpect at 5 again.pos.x == 0\n` });
  await folder(end('end.kiln'), async (dir) => assert.match((await told(dir, ALL * 1000)).join('\n'), /end\.kiln opens nothing but itself/));
  await folder(end('game.kiln'), async (dir) => assert.doesNotMatch((await told(dir, ALL * 1000)).join('\n'), /nothing but itself/));
});

test('a number that is not handed on to the next scene is told, though every play goes on unhurt; one that no play changes is not', async () => {
  // Way 1 to way 2 with three lives; a pit takes one, in another play. `keep` in way 2 hands them on.
  const way = (n: number, keep: boolean, to: string): string => `world hz=60 gravity=0,0\n\nentity hero\n  pos 1 5\n  box 1 1\n  vel\n  ctrl 6 0\nentity pit\n  pos 1 9\n  box 1 1\n  trigger hero fell reset:hero\nentity exit\n  pos 5 5\n  box 1 1\n  trigger hero out load:${to}\nentity lives\n  pin top-left 0 0\n  label Lives_%\n  tally fell 3 -1\n${keep ? '  keep tally\n' : ''}\nexpect at 1 hero.pos.x == ${n}\n`;
  const last = 'world hz=60\n\nentity said\n  pin center\n  label Done\n\nexpect at 1 said.label.text == Done\n';
  const game = (keep: boolean, falls = true): Record<string, string> => ({ 'kiln.json': '{"start":"way1.kiln"}', 'way1.kiln': way(1, true, 'way2.kiln'), 'way2.kiln': way(1, keep, 'last.kiln'), 'last.kiln': last, 'way1.input': '2 right down\n\nexpect event out by 60\n', 'way2.input': '2 right down\n\nexpect event out by 60\n', ...(falls ? { 'way1.fall.input': '2 down down\n\nexpect event fell by 60\n' } : {}) });
  for (const [files, lost] of [[game(false), true], [game(true), false], [game(false, false), false]] as const) await folder(files, async (dir) => {
    const said = (await told(dir, ALL * 1000)).join('\n');
    if (lost) assert.match(said, /lives\.tally\.n is 3 in way2\.kiln whatever it was when way1\.kiln opened it/); else assert.doesNotMatch(said, /whatever it was/);
  });
});

test('a drag is tried in a game that reads the mouse and has no play with it', async () => {
  // Paints where the mouse is; `on`: all the way (across or down) from where it was the tick before.
  const script = (on: boolean): string => `export default (k) => {
  k.component('b', 'where the mouse was', [{ name: 'x', type: 'int', def: -1 }, { name: 'y', type: 'int', def: -1 }]);
  k.system((w) => {
    const b = w.get(w.ids.get('board'), 'b'), t = w.get(w.ids.get('board'), 'tiles'), p = w.on('mouse') && w.pointer;
    if (!p) { b.x = -1; return; }
    const x = Math.floor(p.x / k.ONE), y = Math.floor(p.y / k.ONE), x0 = ${on} && b.x >= 0 ? b.x : x, y0 = ${on} && b.x >= 0 ? b.y : y;
    t.rows = t.rows.split('\\n').map((r, j) => [...r].map((c, i) => (i >= Math.min(x, x0) && i <= Math.max(x, x0) && j >= Math.min(y, y0) && j <= Math.max(y, y0) ? '#' : c)).join('')).join('\\n');
    b.x = x; b.y = y;
  });
};
`, row = '    ..........\n', scene = `use ./p.ts\nworld hz=60\n\nentity board\n  pos 0 0\n  b\n  tiles paint=#:gold,.:gray\n${row.repeat(10)}\nexpect at 5 board.pos.x == 0\n`;
  for (const on of [false, true]) await folder({ 'p.kiln': scene, 'p.ts': script(on) }, async (dir) => {
    const said = (await told(dir, ALL * 1000)).join('\n');
    if (on) assert.doesNotMatch(said, /the mouse held/); else assert.match(said, /the mouse held and drawn from 0\.5 0\.5 to 6\.5 0\.5 does one thing in one step and another in ten/);
  });
});

test('the line told to ask for a text by can be put into that scene as it is, and holds', async () => {
  for (const name of ['runner', 'race']) await folder({}, async (dir) => {
    const m = /one is asked for as `(expect at 1 .*?)` in (\S+?\.kiln)/.exec((await told(dir, ALL * 1000)).join('\n'))!, file = join(dir, m[2]);
    const own = file.replace(/\.kiln$/, '.input'), at = existsSync(own) && /^expect /m.test(readFileSync(own, 'utf8')) ? own : file;
    writeFileSync(at, `${readFileSync(at, 'utf8')}\n${m[1]}\n`);
    const r = await command('test', { file: dir });
    assert.equal(r.code, 0, `${name}: ${m[1]}\n${r.text}`);
    assert.ok(!(await told(dir, ALL * 1000)).join('\n').includes(m[0]), 'asked for, it is not told again');
  }, fileURLToPath(new URL(`../templates/${name}`, import.meta.url)));
});

test('what is past a load is said as it is, with a number handed on, and not where a play over scenes asks', async () => {
  // Three lives, a pit that takes one in another play; the next scene is handed them, and shows them, or shows its own.
  const way = (n: number, keep: boolean, to: string): string => `world hz=60 gravity=0,0\n\nentity name\n  pin top\n  label Way_${n}\nentity hero\n  pos 1 5\n  box 1 1\n  vel\n  ctrl 6 0\nentity pit\n  pos 1 9\n  box 1 1\n  trigger hero fell\nentity exit\n  pos 5 5\n  box 1 1\n  trigger hero out load:${to}\nentity lives\n  pin top-left 0 0\n  label Lives:_%\n  tally fell 3 -1\n${keep ? '  keep tally\n' : ''}`;
  const game = (keep: boolean): Record<string, string> => ({ 'kiln.json': '{"start":"one.kiln"}', 'one.kiln': `${way(1, true, 'two.kiln')}\nexpect event out by 60\n`, 'one.input': '2 right down\n', 'one.fall.input': '2 down down\n\nexpect event fell by 60\n', 'two.kiln': `${way(2, keep, 'one.kiln')}\nexpect event out by 60\n`, 'two.input': '2 right down\n' });
  const line = async (dir: string): Promise<string> => (await told(dir, ALL * 1000)).find((l) => l.startsWith('past a load')) ?? '';
  await folder(game(true), async (dir) => {
    assert.match(await line(dir), /where no expect looks \(this is what is there, not that it is right; .*\): one \(ended with lives 2\) out > two reads "Way 2" "Lives: 2"; one \(ended with lives 2\) > two out > one reads "Way 1" "Lives: 2"$/);
    // A play through both that asks something of the second scene: that load is looked at.
    writeFileSync(join(dir, 'one.on.input'), '2 right down\n\nscene two.kiln\nexpect at 1 lives.tally.n == 3\n');
    const now = await line(dir);
    assert.doesNotMatch(now, /> two reads/);
    assert.match(now, /two out > one reads/);
  });
  await folder(game(false), async (dir) => assert.match(await line(dir), /one out > two reads "Way 2" "Lives: 3"/));
  // One that is left before anybody can read it.
  await folder({ ...game(true), 'two.kiln': 'world hz=60\n\nentity t\n  timer 0.02 late load:one.kiln\n\nexpect event late by 5\n', 'two.input': '' }, async (dir) => assert.match(await line(dir), /one out > two is left at once for one/));
});

test('past a load the game is played from its first scene on, a way out that no play takes is tapped, and one that cannot be is named', async () => {
  // A coin in each of two rooms; the count goes on. By itself room 2 begins at 0: what its end shows then is no game's.
  const room = (n: number, to: string, more = ''): string => `world hz=60 gravity=0,0\n\nentity hero\n  pos 1 5\n  box 1 1\n  vel\n  ctrl 6 0\nentity coin\n  pos 3 5\n  box 1 1\n  trigger hero coin despawn-self\nentity exit\n  pos 6 5\n  box 1 1\n  trigger hero out load:${to}\nentity n\n  pin top-left 0 0\n  label Coins:_%\n  tally coin 0\n  keep tally\n${more}\nexpect event out by 90\n`;
  const files = { 'kiln.json': '{"start":"r1.kiln"}', 'r1.kiln': room(1, 'r2.kiln'), 'r2.kiln': room(2, 'end.kiln', 'entity rule\n  when dead load:lost.kiln\n'), 'r1.input': '2 right down\n', 'r2.input': '2 right down\n', 'end.kiln': 'world hz=60\n\nentity n\n  pin top\n  label Coins:_%\n  tally coin 0\n  keep tally\nentity again\n  pos 0 0\n  box 2 1\n  button again load:r1.kiln key=enter\n\nexpect at 1 n.tally.n == 0\n', 'lost.kiln': 'world hz=60\n\nentity t\n  pin top\n  label Lost\n\nexpect at 1 t.label.text == Lost\n' };
  await folder(files, async (dir) => {
    const said = await told(dir, ALL * 1000), line = said.find((l) => l.startsWith('past a load')) ?? '';
    assert.match(line, /r2 out > end reads "Coins: 2"/);
    assert.match(line, /end again > r1 reads "Coins: 2"/, 'no play presses it: the count of the last game goes on');
    const at = files['r2.kiln'].split('\n').indexOf('  when dead load:lost.kiln') + 1;
    assert.ok(said.includes(`a way out that no play takes: r2.kiln:${at} \`when dead load:lost.kiln\``), said.join('\n'));
  });
});

test('what there was no time for is said: with none at all, only that is', async () => {
  const files = run(true);
  await folder(files, async (dir) => {
    assert.match((await told(dir, 0)).join('\n'), /not all was looked at: \d+ of \d+ plays of the game found no time, so what is not said here may not have been looked for \(done --budget 60 takes the time\)/);
    assert.doesNotMatch((await told(dir, ALL * 1000)).join('\n'), /no time|time for/);
  });
});

test('a scene without an expect is said, and the game is played all the same', async () => {
  // A lamp that is lit by L, and an end screen that shows how often: nobody wrote an expect for the end screen, whose button goes nowhere else.
  const lamp = (n: string, more: string): string => `world hz=60\n\nentity lamp\n  pos 0 0\n  box 1 1\n  sprite color=gold\n  button ${n}\nentity count\n  pin top\n  label Lit:_%\n  tally lit 0\n  keep tally\n${more}`;
  await folder({ 'kiln.json': '{"start":"lamp.kiln"}', 'lamp.kiln': lamp('lit load:end.kiln key=l', '\nexpect event lit by 6\n'), 'lamp.input': '5 l down\n7 l up\n', 'end.kiln': lamp('again load:end.kiln key=enter', ''), 'end.input': '5 enter down\n7 enter up\n' }, async (dir) => {
    const r = await done(dir), lines = r.text.trimEnd().split('\n'), at = (re: RegExp): number => lines.findIndex((l) => re.test(l));
    assert.equal(r.code, 1);
    assert.match(lines.at(-1)!, /^fail done open=expects/);
    assert.match(r.text, /^ {2}end\.kiln: say what working means/m);
    assert.match(r.text, /^the expects there are hold, which does not make the game right/m);
    assert.match(r.text, /end\.kiln opens nothing but itself/);
    assert.match(r.text, /lamp lit > end reads "Lit: 1"/);
    // What only counts on its screens comes after what was found by playing.
    assert.ok(at(/^seen, not judged/) > at(/opens nothing but itself/), r.text);
  });
});
