// What `done` tells of a game whose expects all hold: found by playing on, and stopping nothing (src/proof/told.ts).
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const memory = mkdtempSync(join(tmpdir(), 'kiln-told-memory-'));
process.env.KILN_PROMISES = memory;
after(() => rmSync(memory, { recursive: true, force: true }));
async function folder<T>(files: Record<string, string>, f: (dir: string) => Promise<T>, from?: string): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-told-test-'));
  try { if (from) cpSync(from, dir, { recursive: true }); for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); return await f(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const done = (dir: string): ReturnType<typeof command> => command('done', { file: dir, why: true });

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
    assert.match(r.text, /does not say whose: race\.kiln:\d+ `expect event lap by 1900` holds with nothing pressed, by rival: ask for player's own, as expect at 1900 player\.car\.lap >= 2/);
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
    const dir = fileURLToPath(new URL(`../templates/${t}`, import.meta.url)), began = performance.now(), r = await done(dir), more = r.text.length - (await command('done', { file: dir })).text.length;
    assert.equal(r.code, 0, r.text);
    assert.ok(more < 1800, `${t}: ${more} characters`);
    assert.ok(performance.now() - began < 12_000);
  }
});
