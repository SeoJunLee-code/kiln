import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ONE, div, fmtFx, fx, mul, parseFx } from '../src/fx.ts';
import { run, view } from '../src/run.ts';
import { KilnFail, kept, parseScene, serialize, take } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';

const maze = readFileSync(new URL('../examples/maze.kiln', import.meta.url), 'utf8');
const mazeInput = readFileSync(new URL('../examples/maze.input', import.meta.url), 'utf8');
const codes = (fn: () => unknown): string[] => {
  try { fn(); } catch (e) { if (e instanceof KilnFail) return e.diags.map((d) => d.code); throw e; }
  return [];
};

test('fx: arithmetic matches exact results', () => {
  assert.equal(mul(fx(1.5), fx(2)), fx(3));
  assert.equal(mul(fx(-1.5), fx(2)), fx(-3));
  assert.equal(mul(fx(200), fx(100)), fx(20000));
  assert.equal(div(fx(3), fx(2)), fx(1.5));
  assert.equal(div(fx(-7), fx(2)), fx(-3.5));
  assert.throws(() => div(ONE, 0));
});

test('fx: fmtFx writes what the shortest toFixed that reads back gives (the tools work it out another way)', () => {
  const loop = (a: number): string => {
    for (let d = 0; d <= 5; d++) { const s = String(+(a / ONE).toFixed(d)); if (fx(Number(s)) === a) return s; }
    return String(a / ONE);
  };
  let seed = 12345, bad = '';
  const vals = [0, -0, 1, -1, 32768, -32768, ONE / 2, -ONE / 2, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, 0.5, -1.25, NaN];
  for (let a = -100000; a <= 100000; a++) vals.push(a);
  for (let i = 0; i < 100000; i++) { seed = (Math.imul(seed, 1103515245) + 12345) | 0; vals.push(seed, seed >> 8, seed >> 16); }
  for (const a of vals) if (fmtFx(a) !== loop(a)) { bad = `${a}: ${fmtFx(a)} against ${loop(a)}`; break; }
  assert.equal(bad, '');
});

test('fx: text round-trips for every representable step', () => {
  for (const v of [0, 1, -1, 65535, 65537, fx(4.6), fx(-0.1), fx(123.456), 2 ** 31 - 1, -(2 ** 31)]) {
    assert.equal(parseFx(fmtFx(v)), v, `value ${v} via '${fmtFx(v)}'`);
  }
  assert.equal(parseFx('1e3'), null);
  assert.equal(parseFx('abc'), null);
  assert.equal(parseFx('40000'), null);
});

test('scene: serialize then parse is a fixed point', () => {
  const s = parseScene(maze);
  const a = serialize(s.world, s.expects);
  const s2 = parseScene(a);
  assert.equal(serialize(s2.world, s2.expects), a);
  assert.equal(hash(s2.world), hash(s.world));
});

test('scene: a text value with spaces, #, = or quotes is handed on and saved whole; plain text is written as it is', () => {
  // `race.times` holds the laps with spaces: the finish scene that keeps `race` had only the first.
  const scene = 'world hz=60\nentity race\n  race laps=3\n  keep race\n';
  const a = parseScene(scene, 'a.kiln').world;
  const r = a.get(a.ids.get('race')!, 'race')!;
  r.times = '10.7 10.1 10.0'; r.over = 1;
  const b = parseScene(scene, 'b.kiln').world;
  take(b, kept(a));
  assert.equal(b.get(b.ids.get('race')!, 'race')!.times, '10.7 10.1 10.0');
  assert.equal(b.get(b.ids.get('race')!, 'race')!.over, 1);
  // serialize: parsing it back gives the same world, whatever the text holds.
  const w = parseScene('entity a\n  label hi\nentity b\n  label hi color=red\n').world;
  const odd = ['two words', 'a  b\tc\nd', 'x #y', '# z', 'color=red', 'say "%41" %', '"q%20"', 'end ', ' '];
  for (const t of odd) {
    w.get(w.ids.get('a')!, 'label')!.text = t;
    w.get(w.ids.get('b')!, 'label')!.color = t;
    const text = serialize(w), back = parseScene(text).world;
    assert.equal(back.get(back.ids.get('a')!, 'label')!.text, t, text);
    assert.equal(back.get(back.ids.get('b')!, 'label')!.color, t, text);
    assert.equal(hash(back), hash(w));
    assert.equal(serialize(back), text);
  }
  // What has none of those is written as before, and what a scene author writes reads as before.
  w.get(w.ids.get('a')!, 'label')!.text = 'Score:_%';
  w.get(w.ids.get('b')!, 'label')!.color = '#4caf50';
  assert.match(serialize(w), /^ {2}label Score:_%$/m);
  assert.match(serialize(w), /^ {2}label hi #4caf50$/m);
  assert.equal(parseScene('entity a\n  label "hi"\n').world.get(0, 'label')!.text, '"hi"');
  assert.equal(parseScene('entity a\n  label "two%20words"\n').world.get(0, 'label')!.text, 'two words');
});

test('scene: reports every error at once, with codes and hints', () => {
  let fail: KilnFail | undefined;
  try {
    parseScene('entity p\n  boxx 1 1\n  pos 1\n  vel 1 2 3 4\n  ctrl sped=4\n  pos x\nentity p\nsolid\n  box 1 1\n', 'bad.kiln');
  } catch (e) { fail = e as KilnFail; }
  assert.ok(fail);
  assert.deepEqual(fail.diags.map((d) => `${d.code}:${d.line}`), ['K102:2', 'K105:3', 'K107:4', 'K103:5', 'K104:6', 'K101:7', 'K108:8', 'K106:9']);
  assert.match(fail.diags[0].hint!, /did you mean 'box'/);
  assert.match(fail.diags[3].hint!, /did you mean 'speed'/);
  assert.match(fail.message, /^E K102 bad\.kiln:2 /);
});

test('scene: comments and #tag references coexist', () => {
  const s = parseScene('entity a # trailing comment\n  tag foe\n  pos 0 0\n  box 1 1\n  trigger #foe hit\n');
  assert.equal(s.world.get(0, 'trigger')!.target, '#foe');
  assert.deepEqual(s.world.match('#foe'), [0]);
});

test('determinism: same scene + input gives the same hash, different input does not', () => {
  const a = run(maze, { input: mazeInput });
  const b = run(maze, { input: mazeInput });
  const c = run(maze, { input: mazeInput.replace('60 right down', '61 right down') });
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
});

test('determinism: saving mid-run and resuming reaches the same state', () => {
  const script = parseInput(mazeInput);
  const full = parseScene(maze).world;
  for (let i = 0; i < 200; i++) step(full, script);

  const half = parseScene(maze).world;
  for (let i = 0; i < 90; i++) step(half, script);
  assert.ok(half.pressed.size > 0, 'a key is held at the save point');
  const resumed = parseScene(serialize(half)).world;
  for (let i = 90; i < 200; i++) step(resumed, script);
  assert.equal(hash(resumed), hash(full));
});

test('maze example: all expectations pass with the recorded input', () => {
  const r = run(maze, { input: mazeInput });
  assert.deepEqual(r.expects.filter((e) => !e.ok).map((e) => `${e.text} -- ${e.note}`), []);
  assert.deepEqual(r.world.events.map((e) => e.name), ['coin', 'win']);
});

test('maze example: without input the failures explain what happened', () => {
  const r = run(maze);
  assert.equal(r.ok, false);
  const reach = r.expects.find((e) => e.kind === 'reach')!;
  assert.equal(reach.ok, false);
  assert.match(reach.note, /closest gap [\d.]+ at tick 0, player at 1,1/);
  assert.match(r.expects.find((e) => e.kind === 'gone')!.note, /still alive/);
});

test('collision: a mover stops flush against a solid on each side', () => {
  const scene = (vx: number, vy: number) => `entity m\n  pos 5 5\n  box 1 1\n  vel ${vx} ${vy}\n` +
    'entity l\n  pos 2 0\n  box 1 20\n  solid\nentity r\n  pos 9 0\n  box 1 20\n  solid\n' +
    'entity t\n  pos 0 2\n  box 20 1\n  solid\nentity b\n  pos 0 9\n  box 20 1\n  solid\n';
  const end = (vx: number, vy: number) => {
    const w = run(scene(vx, vy), { ticks: 120 }).world;
    const p = w.get(0, 'pos')!;
    return [fmtFx(p.x as number), fmtFx(p.y as number)];
  };
  assert.deepEqual(end(7, 0), ['8', '5']);
  assert.deepEqual(end(-7, 0), ['3', '5']);
  assert.deepEqual(end(0, 7), ['5', '8']);
  assert.deepEqual(end(0, -7), ['5', '3']);
});

test('platformer: gravity grounds the body and up jumps only when grounded', () => {
  const scene = 'world gravity=0,30\nentity p\n  pos 2 0\n  box 1 1\n  vel\n  body\n  ctrl 4 10\n' +
    'entity floor\n  pos 0 5\n  box 10 1\n  solid\n';
  const landed = run(scene, { ticks: 120 }).world;
  assert.equal(fmtFx(landed.get(0, 'pos')!.y as number), '4');
  assert.equal(landed.get(0, 'body')!.grounded, 1);
  assert.equal(landed.get(0, 'body')!.ride, 'floor');

  const jumped = run(scene, { ticks: 130, input: '120 up down\n121 up up\n' }).world;
  assert.ok((jumped.get(0, 'pos')!.y as number) < fx(3.5), 'left the floor');
  assert.equal(jumped.get(0, 'body')!.grounded, 0);

  const midair = run(scene, { ticks: 10, input: '5 up down\n' }).world;
  assert.ok((midair.get(0, 'vel')!.y as number) > 0, 'no jump while falling');
});

test('trigger: fires once per entry and despawn-other removes the target', () => {
  const scene = 'entity p\n  pos 0 0\n  box 1 1\n  vel 2 0\n  tag hero\n' +
    'entity zone\n  pos 2 0\n  box 1 1\n  trigger #hero enter\n' +
    'entity pit\n  pos 6 0\n  box 1 1\n  trigger p fell despawn-other\n';
  const w = run(scene, { ticks: 400 }).world;
  assert.deepEqual(w.events.map((e) => `${e.name}:${e.a}:${e.b}`), ['enter:zone:p', 'fell:pit:p']);
  assert.deepEqual(w.match('p'), []);
});

test('expect: bad references and syntax are diagnosed before running', () => {
  assert.deepEqual(codes(() => run('entity a\n  pos 0 0\nexpect reach a bb by 10\n')), ['K110']);
  assert.deepEqual(codes(() => run('entity a\n  pos 0 0\nexpect at 5 a.pos.q > 1\nexpect reach a\n')), ['K111', 'K111']);
  assert.deepEqual(codes(() => parseInput('0 jump down\nx\n')), ['K200', 'K200']);
});

test('expect: at-tick comparisons read live state', () => {
  const scene = 'entity a\n  pos 0 0\n  vel 6 0\nexpect at 30 a.pos.x == 3\nexpect at 30 a.pos.x < 2\n';
  const r = run(scene);
  assert.deepEqual(r.expects.map((e) => [e.ok, e.note]), [[true, 'actual 3'], [false, 'actual 3']]);
});

test('view: draws solids, glyphs and names', () => {
  const v = view(run(maze, { input: mazeInput }).world);
  assert.equal(v, [
    'origin 0,0',
    '##########',
    '#...#..@.#',
    '#...#....#',
    '#...#....#',
    '#........#',
    '#........#',
    '##########',
    '',
  ].join('\n'));
});

test('collision: a fast mover does not tunnel through a thin wall', () => {
  const scene = (vx: number, vy: number) => `entity m\n  pos 10 10\n  box 1 1\n  vel ${vx} ${vy}\n` +
    'entity r\n  pos 14 0\n  box 0.25 30\n  solid\nentity l\n  pos 6 0\n  box 0.25 30\n  solid\n' +
    'entity d\n  pos 0 14\n  box 30 0.25\n  solid\nentity u\n  pos 0 6\n  box 30 0.25\n  solid\n';
  const end = (vx: number, vy: number) => {
    const p = run(scene(vx, vy), { ticks: 3 }).world.get(0, 'pos')!;
    return [fmtFx(p.x as number), fmtFx(p.y as number)];
  };
  assert.deepEqual(end(900, 0), ['13', '10']);
  assert.deepEqual(end(-900, 0), ['6.25', '10']);
  assert.deepEqual(end(0, 900), ['10', '13']);
  assert.deepEqual(end(0, -900), ['10', '6.25']);
});

test('scene: held keys and trigger overlaps survive a save', () => {
  const w = parseScene(maze).world;
  const script = parseInput(mazeInput);
  for (let i = 0; i < 200; i++) step(w, script);
  const text = serialize(w);
  assert.match(text, /^state pressed=up overlaps=exit:player$/m);
  assert.equal(hash(parseScene(text).world), hash(w));
});

const cave = readFileSync(new URL('../examples/cave.kiln', import.meta.url), 'utf8');
const caveInput = readFileSync(new URL('../examples/cave.input', import.meta.url), 'utf8');

test('tiles: rows round-trip, including # which is otherwise a comment', () => {
  const s = parseScene(cave);
  const text = serialize(s.world, s.expects);
  assert.match(text, /^  tiles\n    ############\n    #\.\.\.\.#\.\.\.\.\.#$/m);
  assert.equal(serialize(parseScene(text).world, s.expects), text);
  assert.deepEqual(codes(() => parseScene('entity m\n  pos 0 0\n  tiles\nentity b\n  pos 1 1\n')), ['K105']);
});

test('tiles: solid cells stop movers flush on every side, other cells do not', () => {
  const scene = (vx: number, vy: number) =>
    `entity map\n  pos 0 0\n  tiles 2\n    #####\n    #.~.#\n    #...#\n    #####\nentity m\n  pos 4.5 4\n  box 1 1\n  vel ${vx} ${vy}\n`;
  const end = (vx: number, vy: number) => {
    const p = run(scene(vx, vy), { ticks: 120 }).world.get(1, 'pos')!;
    return [fmtFx(p.x as number), fmtFx(p.y as number)];
  };
  assert.deepEqual(end(900, 0), ['7', '4']);
  assert.deepEqual(end(-900, 0), ['2', '4']);
  assert.deepEqual(end(0, 900), ['4.5', '5']);
  assert.deepEqual(end(0, -900), ['4.5', '2']);
});

test('cave example: solved by the recorded input, and the view shows the map', () => {
  const r = run(cave, { input: caveInput });
  assert.deepEqual(r.expects.filter((e) => !e.ok).map((e) => `${e.text} -- ${e.note}`), []);
  assert.equal(view(r.world), [
    'origin 0,0',
    '############',
    '#....#.....#',
    '#.##.#.###.#',
    '#.#....#...#',
    '#.####.#.#.#',
    '#......#.#@#',
    '############',
    '',
  ].join('\n'));
});

const dungeon = readFileSync(new URL('../examples/dungeon.kiln', import.meta.url), 'utf8');

test('prefab: spawn characters become centred entities and the saved scene is plain', () => {
  const s = parseScene(dungeon);
  const w = s.world;
  assert.deepEqual([...w.ids.keys()], ['map', 'hero', 'coin1', 'coin2', 'door', 'coin3']);
  const p = w.get(w.ids.get('hero')!, 'pos')!;
  // Centred in cell (1,1): the cell origin plus half of what the 0.8 box leaves free.
  assert.deepEqual([p.x, p.y], [ONE + ((ONE - fx(0.8)) >> 1), ONE + ((ONE - fx(0.8)) >> 1)]);
  assert.equal(w.get(0, 'tiles')!.spawn, '');
  assert.doesNotMatch(w.get(0, 'tiles')!.rows as string, /[@oD]/);

  const text = serialize(w, s.expects);
  assert.doesNotMatch(text, /^prefab |spawn=/m);
  const again = parseScene(text);
  assert.equal(serialize(again.world, again.expects), text);
  assert.equal(hash(again.world), hash(w));
});

test('prefab: mistakes are reported once, at the line that caused them', () => {
  const scene = 'prefab coin\n  boxx 1 1\n  pos 0 0\nprefab coin\nentity map\n  pos 0 0\n  tiles spawn=o:coin,x:nope,bad\n    oo.x\n';
  let fail: KilnFail | undefined;
  try { parseScene(scene, 's'); } catch (e) { fail = e as KilnFail; }
  assert.deepEqual(fail!.diags.map((d) => `${d.code}:${d.line}`), ['K109:3', 'K101:4', 'K110:7', 'K104:7', 'K102:2']);
});

test('scene: a default-empty string before a set field is saved by name', () => {
  const w = parseScene('entity a\n  pos 0 0\n  sprite color=gold\n').world;
  const text = serialize(w);
  assert.match(text, /^  sprite color=gold$/m);
  assert.equal(parseScene(text).world.get(0, 'sprite')!.color, 'gold');
});

const arena = readFileSync(new URL('../examples/arena3d.kiln', import.meta.url), 'utf8');

test('3d: z is a real axis for movement, collision and triggers', () => {
  const scene = 'world gravity=0,30\n' +
    'entity m\n  pos 1 -1 1\n  box 1 1 1\n  vel 0 0 6\n  body\n' +
    'entity floor\n  pos 0 0 0\n  box 10 1 10\n  solid\n' +
    'entity wall\n  pos 0 -3 5\n  box 10 3 1\n  solid\n' +
    'entity near\n  pos 1 -1 3\n  box 1 1 0.5\n  trigger m near\n' +
    'entity aside\n  pos 4 -1 3\n  box 1 1 0.5\n  trigger m aside\n';
  const w = run(scene, { ticks: 120 }).world;
  const p = w.get(0, 'pos')!;
  assert.deepEqual([fmtFx(p.x as number), fmtFx(p.y as number), fmtFx(p.z as number)], ['1', '-1', '4']);
  assert.equal(w.get(0, 'body')!.grounded, 1);
  assert.deepEqual(w.events.map((e) => e.name), ['near']);
});

test('3d: a scene without z behaves exactly as before and saves without z', () => {
  const text = serialize(parseScene('world gravity=0,20\nentity a\n  pos 1 2\n  box 1 1\n  vel 3 0\n').world);
  assert.equal(text, 'world hz=60 gravity=0,20\nentity a\n  pos 1 2\n  vel 3\n  box 1 1\n');
  const w3 = parseScene('world gravity=0,30,2\nentity a\n  pos 1 2 3\n  box 1 1 4\n').world;
  assert.match(serialize(w3), /^world hz=60 gravity=0,30,2\nentity a\n  pos 1 2 3\n  box 1 1 4\n$/);
});

test('3d: the floor plan view looks down on x/z', () => {
  const v = view(parseScene(arena).world, 'xz');
  const rows = v.split('\n');
  assert.equal(rows[0], 'origin -4,-4');
  assert.equal(rows[1], '~'.repeat(20), 'the pit lies below everything, so it only shows around the floor');
  assert.equal(rows[6], '~~~~.@...#....E.~~~~', 'floor is ground, the wall is a wall');
  assert.equal(rows[14], '~~~~........#*#.~~~~', 'the gem sits on the raised step');
});

test('trigger: despawn:REF removes another entity, so a key can open a door', () => {
  const scene = 'entity p\n  pos 0 0\n  box 1 1\n  vel 3 0\n' +
    'entity key\n  pos 2 0\n  box 0.5 0.5\n  trigger p key despawn-self+despawn:#door\n' +
    'entity door1\n  pos 5 0\n  box 1 1\n  solid\n  tag door\n' +
    'entity door2\n  pos 5 3\n  box 1 1\n  solid\n  tag door\n';
  const opened = run(scene, { ticks: 180 }).world;
  assert.deepEqual([...opened.ids.keys()], ['p']);
  assert.equal(fmtFx(opened.get(0, 'pos')!.x as number), '9');

  const locked = run(scene.replace('despawn-self+despawn:#door', 'none'), { ticks: 180 }).world;
  assert.equal(fmtFx(locked.get(0, 'pos')!.x as number), '4', 'stopped flush against the door');
  assert.deepEqual(codes(() => parseScene('entity a\n  pos 0 0\n  box 1 1\n  trigger a x despawn-slef\n')), ['K104']);
});

test('pace: turns at both ends on any axis, and a bad axis is an error', () => {
  const scene = 'entity g\n  pos 2 0 0\n  box 1 1\n  vel\n  pace z 0 3 6\n';
  const at = (ticks: number) => fmtFx(run(scene, { ticks }).world.get(0, 'pos')!.z as number);
  assert.deepEqual([at(15), at(30), at(60), at(90)], ['1.5', '3', '0', '3']);
  assert.deepEqual(codes(() => parseScene('entity g\n  pos 0 0\n  vel\n  pace w 0 3 6\n')), ['K104']);
});

test('push: a crate is shoved until something stops it, and a second crate does', () => {
  const scene = (extra: string) => 'entity p\n  pos 0 0\n  box 1 1\n  vel 3 0\n' +
    'entity c\n  pos 2 0\n  box 1 1\n  solid\n  push\n' +
    'entity wall\n  pos 8 0\n  box 1 1\n  solid\n' + extra;
  const end = (extra: string) => {
    const w = run(scene(extra), { ticks: 300 }).world;
    return ['p', 'c'].map((n) => fmtFx(w.get(w.ids.get(n)!, 'pos')!.x as number));
  };
  assert.deepEqual(end(''), ['6', '7'], 'crate against the wall, pusher behind it');
  assert.deepEqual(end('entity c2\n  pos 5 0\n  box 1 1\n  solid\n  push\n'), ['3', '4'], 'no chain pushing');
  // Not in the path sideways: the crate does not move when the mover only slides past it.
  assert.deepEqual(end('').length, 2);
  const beside = run('entity p\n  pos 0 0\n  box 1 1\n  vel 3 0\nentity c\n  pos 2 1.5\n  box 1 1\n  solid\n  push\n', { ticks: 120 }).world;
  assert.equal(fmtFx(beside.get(1, 'pos')!.x as number), '2');
});

test('push: results are the same run to run', () => {
  const sokoban = readFileSync(new URL('../examples/sokoban.kiln', import.meta.url), 'utf8');
  const input = readFileSync(new URL('../examples/sokoban.input', import.meta.url), 'utf8');
  const a = run(sokoban, { input }), b = run(sokoban, { input });
  assert.equal(a.hash, b.hash);
  assert.ok(a.ok, a.expects.map((e) => `${e.text} ${e.ok} ${e.note}`).join('; '));
});

test('ride: a body standing on a moving solid goes with it, and stays put when it steps off', () => {
  const scene = 'world gravity=0,30\n' +
    'entity rider\n  pos 2.5 3\n  box 1 1\n  vel\n  body\n' +
    'entity lift\n  pos 2 4\n  box 2 0.5\n  solid\n  vel\n  pace x 2 8 3\n' +
    'entity ground\n  pos -5 8\n  box 30 1\n  solid\n';
  const at = (ticks: number) => {
    const w = run(scene, { ticks }).world;
    return [fmtFx(w.get(0, 'pos')!.x as number), fmtFx(w.get(1, 'pos')!.x as number), w.get(0, 'body')!.ride];
  };
  // The first tick is spent landing; from then on the rider keeps its place on the lift.
  const [rx, lx, on] = at(100);
  assert.equal(on, 'lift');
  assert.ok(Math.abs(Number(rx) - Number(lx) - 0.5) < 0.1, `rider ${rx} lift ${lx}`);
  const turned = at(260);
  assert.equal(turned[2], 'lift');
  assert.ok(Math.abs(Number(turned[0]) - Number(turned[1]) - 0.5) < 0.1, `after the turn: rider ${turned[0]} lift ${turned[1]}`);
});

test('view: an entity that covers no cell centre is still shown', () => {
  const w = parseScene('entity floor\n  pos 0 1\n  box 4 1\n  solid\nentity bug\n  pos 1.6 0.1\n  box 0.8 0.8\n  vel\n  sprite @\n').world;
  assert.equal(view(w), 'origin 0,0\n..@.\n####\n');
});

const crypt = readFileSync(new URL('../examples/crypt3d.kiln', import.meta.url), 'utf8');

test('tiles plane=xz: a floor plan becomes walls along z, and spawns stand on the floor', () => {
  const w = parseScene(crypt).world;
  const hero = w.get(w.ids.get('hero')!, 'pos')!, box = w.get(w.ids.get('hero')!, 'box')!;
  // The map sits at y=-1 with walls 1 high, so the walls' feet and the hero's feet are at y=0.
  assert.equal((hero.y as number) + (box.h as number), 0);
  assert.equal(fmtFx(hero.z as number).slice(0, 3), '1.0');

  const scene = (vx: number, vz: number) =>
    `entity map\n  pos 0 -2 0\n  tiles depth=2 plane=xz\n    #####\n    #...#\n    #...#\n    #####\nentity m\n  pos 2 -1 1.5\n  box 1 1 1\n  vel ${vx} 0 ${vz}\n`;
  const end = (vx: number, vz: number) => {
    const p = run(scene(vx, vz), { ticks: 120 }).world.get(1, 'pos')!;
    return [fmtFx(p.x as number), fmtFx(p.y as number), fmtFx(p.z as number)];
  };
  assert.deepEqual(end(9, 0), ['3', '-1', '1.5']);
  assert.deepEqual(end(-9, 0), ['1', '-1', '1.5']);
  assert.deepEqual(end(0, 9), ['2', '-1', '2']);
  assert.deepEqual(end(0, -9), ['2', '-1', '1']);
  // Above the walls there is nothing to hit.
  const over = run(scene(9, 0).replace('pos 2 -1 1.5', 'pos 2 -4 1.5'), { ticks: 120 }).world.get(1, 'pos')!;
  assert.equal(fmtFx(over.x as number), '20');
  assert.deepEqual(codes(() => parseScene('entity m\n  pos 0 0\n  tiles plane=yz\n    #\n')), ['K104']);
});

test('tiles plane=xz: the floor plan view shows the map, the side view does not', () => {
  const w = parseScene(crypt).world;
  assert.match(view(w, 'xz'), /^origin 0,0\n#{11}\n#@/);
  assert.doesNotMatch(view(w, 'xy'), /#@\.\.#/, 'the side view does not draw the floor plan');
});

test('fx: sin and cos come from integers, and stay within one unit of the true value', async () => {
  const { isqrt, sinCos, wrapDeg } = await import('../src/fx.ts');
  assert.deepEqual([0, 90, 180, 270, 360, -90].map((d) => sinCos(fx(d))), [[0, ONE], [ONE, 0], [0, -ONE], [-ONE, 0], [0, ONE], [-ONE, 0]]);
  assert.deepEqual(sinCos(fx(30)), [32768, 56756]);
  let worst = 0;
  for (let a = -fx(400); a < fx(400); a += 7919) {
    const [s, c] = sinCos(a), r = (a / ONE) * (Math.PI / 180);
    worst = Math.max(worst, Math.abs(s - Math.sin(r) * ONE), Math.abs(c - Math.cos(r) * ONE));
  }
  assert.ok(worst < 1, `worst error ${worst} units`);
  assert.equal(wrapDeg(fx(-30)), fx(330));
  assert.deepEqual([0, 1, 15, 16, 17, 2 ** 40, 2 ** 40 - 1].map(isqrt), [0, 1, 3, 4, 4, 2 ** 20, 2 ** 20 - 1]);
});

test('rot: spin adds up exactly, wraps at a full turn, and is part of the saved state', () => {
  const scene = 'entity a\n  pos 0 0\n  box 1 1\n  rot 350 spin=45\nentity b\n  pos 2 0\n  box 1 1\n  rot 30 axis=y\n';
  const w = run(scene, { ticks: 60 }).world;
  assert.equal(fmtFx(w.get(0, 'rot')!.angle as number), '35');
  assert.equal(fmtFx(w.get(1, 'rot')!.angle as number), '30');
  assert.match(serialize(w), /^  rot 35 45$/m);
  assert.match(serialize(w), /^  rot 30 0 y$/m);
  assert.equal(hash(parseScene(serialize(w)).world), hash(w));
  assert.notEqual(hash(w), hash(run(scene, { ticks: 59 }).world));
  // A spin that does not divide evenly into ticks still lands exactly after each whole second.
  const odd = run('entity a\n  pos 0 0\n  box 1 1\n  rot spin=100.7\n', { ticks: 180 }).world;
  assert.equal(odd.get(0, 'rot')!.angle, 3 * fx(100.7));
  assert.deepEqual(codes(() => parseScene('entity a\n  pos 0 0\n  box 1 1\n  rot 10 axis=w\n')), ['K104']);
  assert.deepEqual(codes(() => parseScene('entity a\n  pos 0 0\n  box 1 1\n  quat 0 0 0 0\n')), ['K104']);
});

test('quat: turning stays a unit quaternion, comes back after a full turn, and gives pinned integers', () => {
  const scene = 'entity a\n  pos 0 0 0\n  box 1 1 1\n  quat sy=90\nentity b\n  pos 3 0 0\n  box 1 1 1\n  quat sx=40 sy=70 sz=15\n';
  const q = (w: ReturnType<typeof run>['world'], id: number): number[] => ['x', 'y', 'z', 'w'].map((f) => w.get(id, 'quat')![f] as number);
  // One second at 90 degrees/second about y: (0, sin 45, 0, cos 45).
  const one = run(scene, { ticks: 60 }).world;
  for (const [got, want] of [[q(one, 0)[1], Math.SQRT1_2], [q(one, 0)[3], Math.SQRT1_2]]) assert.ok(Math.abs(got / ONE - want) < 0.001, `${got / ONE}`);
  // Four seconds is a full turn: the quaternion is back at (0, 0, 0, 1), or its negative, which is the same orientation.
  const four = run(scene, { ticks: 240 }).world;
  assert.ok(Math.abs(Math.abs(q(four, 0)[3]) - ONE) < 4 && Math.abs(q(four, 0)[1]) < 40, `${q(four, 0)}`);
  const long = run(scene, { ticks: 6000 }).world;
  for (const id of [0, 1]) {
    const len = Math.hypot(...q(long, id)) / ONE;
    assert.ok(Math.abs(len - 1) < 0.001, `length ${len} after 6000 ticks`);
  }
  // The exact integers, so a machine that computes them differently fails here and not only in a hash.
  assert.deepEqual(q(one, 1), [20974, 36702, 7868, 49458]);
  assert.equal(hash(parseScene(serialize(long)).world), hash(long));
});

test('rot and quat: the matrix a renderer draws with turns the box about its centre', async () => {
  const { boxMatrix } = await import('../web/mesh.ts');
  const box = { p: [2, 3, 4], s: [4, 2, 6], color: [1, 1, 1] };
  const plain = new Float32Array(16), same = new Float32Array(16), turned = new Float32Array(16);
  boxMatrix(plain, 0, box);
  boxMatrix(same, 0, { ...box, q: [0, 0, 0, 1] });
  assert.deepEqual(Array.from(same, (v) => v + 0), Array.from(plain, (v) => v + 0), 'no turn is the matrix that was used before rotation existed');
  // A quarter turn about z. The centre stays put; the cube's corner (0,0,0), which sat at
  // the box's low corner, swings to the side. y is negated on the way out (the screen's up).
  boxMatrix(turned, 0, { ...box, q: [0, 0, Math.SQRT1_2, Math.SQRT1_2] });
  const at = (m: Float32Array, v: number[]): number[] => [0, 1, 2].map((r) => +(m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]).toFixed(4));
  assert.deepEqual(at(turned, [0.5, 0.5, 0.5]), [4, -4, 7]);
  assert.deepEqual(at(turned, [0, 0, 0]), [5, -2, 4]);
  assert.deepEqual(at(plain, [0, 0, 0]), [2, -3, 4]);
});

// --- Lifts, pushing walls, walking two ways, like, the plane check, face and sky (2026-12-02) ---

const AUDIT = (name: string): string => readFileSync(new URL(`./fixtures/audit-2026-12-01/${name}`, import.meta.url), 'utf8');
/** One field of one entity at every tick of a run, from tick 0, as text (fixed-point fields as numbers). */
const track = (scene: string, path: string, ticks: number, input?: string): string[] => {
  const [name, comp, field] = path.split('.'), out: string[] = [];
  run(scene, {
    input, ticks, each: (w) => {
      const v = w.get(w.ids.get(name)!, comp)?.[field];
      out.push(typeof v === 'number' && comp !== 'body' ? fmtFx(v) : String(v));
    },
  });
  return out;
};

test('lift: a body walks on a rising lift from where it stands, and jumps off it', () => {
  const lift = AUDIT('lift_walk.kiln');
  // Walking right from x=3: a fifteenth of a unit a tick, not a jump to the lift's edge.
  const x = track(lift, 'hero.pos.x', 13, AUDIT('lift_walk.input'));
  assert.deepEqual(x.slice(10, 14), ['3', '3.06667', '3.13333', '3.2']);
  // Jumping: the rider leaves the lift upwards (smaller y) at once.
  const y = track(lift, 'hero.pos.y', 20, AUDIT('lift_jump.input')).map(Number);
  assert.ok(y[11] < y[10] - 0.1 && y[20] < y[10] - 1, `y from tick 10: ${y.slice(10).join(' ')}`);
});

test('lift: a body on a sinking lift lands on it and is grounded on every tick after', () => {
  const lift = AUDIT('lift_down.kiln');
  const g = track(lift, 'hero.body.grounded', 120);
  const landed = g.indexOf('1');
  assert.ok(landed > 0 && landed <= 15, `landed at tick ${landed}`);
  assert.deepEqual([...new Set(g.slice(landed))], ['1'], `grounded from tick ${landed}: ${g.join('')}`);
  // Holding the jump key, it jumps as soon as it lands.
  const y = track(lift, 'hero.pos.y', 20, AUDIT('lift_down.input')).map(Number);
  assert.ok(y[16] < y[landed] - 0.3, `y from landing: ${y.slice(landed).join(' ')}`);
});

test('push: a moving wall pushes a body ahead of it along the floor, and does not lift it on top', () => {
  const at = (scene: string, ticks: number[]): string[] => {
    const x = track(scene, 'hero.pos.x', 240), y = track(scene, 'hero.pos.y', 240);
    return ticks.map((t) => `${x[t]},${y[t]}`);
  };
  assert.deepEqual(at(AUDIT('push_side.kiln'), [60, 90, 120, 180, 240]), ['5,9', '6,9', '7,9', '9,9', '9,9']);
  // With a fixed solid behind the body, it is held between the two, still on the floor.
  assert.deepEqual(at(AUDIT('push_stop.kiln'), [90, 120, 150, 180]), ['6,9', '6.2,9', '6.2,9', '6.2,9']);
});

test('ctrl: two arrow keys at once walk the diagonal at the speed, and a platformer is unchanged', () => {
  const vel = (scene: string): string[] => {
    const w = run(scene, { input: '1 right down\n1 down down\n', ticks: 10 }).world, v = w.get(w.ids.get('hero')!, 'vel')!;
    return [v.x, v.y, v.z].map((n) => fmtFx(n as number));
  };
  const diagonal = fmtFx(fx(5 * Math.SQRT1_2));
  assert.equal(diagonal, '3.53554');
  assert.deepEqual(vel('entity hero\n  pos 0 0 0\n  box 1 1 1\n  vel\n  ctrl 5 plane=xz\n'), [diagonal, '0', diagonal]);
  assert.deepEqual(vel('entity hero\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 5\n'), [diagonal, diagonal, '0']);
  assert.deepEqual(vel('world gravity=0,30\nentity hero\n  pos 0 -1 0\n  box 1 1 1\n  vel\n  body\n  ctrl 5 10 xz\nentity floor\n  pos -10 0 -10\n  box 40 1 40\n  solid\n'), [diagonal, '0', diagonal]);
  // Side view with gravity: down is not a direction, so right alone sets the pace.
  assert.deepEqual(vel('world gravity=0,30\nentity hero\n  pos 0 0\n  box 1 1\n  vel\n  body\n  ctrl 5 10\nentity floor\n  pos -10 1\n  box 40 1\n  solid\n'), ['5', '0', '0']);
});

test('like: an entity takes the components of a prefab it did not write itself, the prefab may come later', () => {
  const scene = 'entity a\n  like coin\n  pos 1 2\n  box 3 3\n' +
    'entity b\n  pos 5 2\n  like coin\n' +
    'prefab coin\n  box 0.5 0.5\n  sprite * gold\n  tag coin\n  trigger hero coin despawn-self\n' +
    'entity hero\n  pos 0 2\n  box 1 1\n  vel 6 0\n';
  const s = parseScene(scene), w = s.world;
  const a = w.ids.get('a')!, b = w.ids.get('b')!;
  assert.equal(fmtFx(w.get(a, 'box')!.w as number), '3', 'its own box line wins');
  assert.equal(fmtFx(w.get(b, 'box')!.w as number), '0.5');
  for (const id of [a, b]) {
    assert.equal(w.get(id, 'sprite')!.color, 'gold');
    assert.equal(w.get(id, 'tag')!.name, 'coin');
    assert.ok(w.has(id, 'trigger'));
  }
  assert.deepEqual(w.match('#coin'), [a, b]);
  // Saved, the scene is plain entities: no like, no prefab.
  const text = serialize(w, s.expects);
  assert.doesNotMatch(text, /^ {2}like |^prefab /m);
  assert.equal(hash(parseScene(text).world), hash(w));
  // And it plays: the hero runs through both coins.
  assert.deepEqual(run(scene, { ticks: 120 }).world.events.map((e) => `${e.name} ${e.a}`), ['coin a', 'coin b']);
});

test('like: a missing name, an unknown prefab and a prefab that is like another are errors at their line', () => {
  let fail: KilnFail | undefined;
  try { parseScene('prefab gem\n  box 1 1\nprefab big\n  like gem\nentity a\n  pos 0 0\n  like\nentity b\n  pos 0 0\n  like gme\n', 's'); } catch (e) { fail = e as KilnFail; }
  assert.ok(fail, 'no error');
  const lines = fail!.diags.map((d) => `${d.code}:${d.line} ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`);
  assert.ok(lines.some((l) => l.startsWith("K109:4 a prefab cannot have 'like'")), lines.join('\n'));
  assert.ok(lines.some((l) => l.startsWith("K100:7 expected 'like PREFAB'")), lines.join('\n'));
  assert.ok(lines.includes("K110:10 unknown prefab 'gme' (hint: did you mean 'gem'?)"), lines.join('\n'));
});

test('ctrl and drive: a plane other than xy or xz is an error', () => {
  let fail: KilnFail | undefined;
  try { parseScene('entity a\n  pos 0 0 0\n  box 1 1 1\n  vel\n  ctrl 5 plane=zx\nentity b\n  pos 3 0 0\n  box 1 1 1\n  rigid\n  drive 30 plane=yz\n', 's'); } catch (e) { fail = e as KilnFail; }
  assert.deepEqual(fail?.diags.map((d) => `${d.code}:${d.line} ${d.msg}`), ["K104:5 ctrl plane must be xy or xz, got 'zx'", "K104:10 drive plane must be xy or xz, got 'yz'"]);
  assert.deepEqual(codes(() => parseScene(AUDIT('h_plane.kiln'))), ['K104']);
  assert.deepEqual(codes(() => parseScene('entity a\n  pos 0 0 0\n  box 1 1 1\n  vel\n  ctrl 5 plane=xz\n')), []);
});

test('read: a scene error and an expect error come back in one failure; a name lost to the scene error is not blamed', async () => {
  const { read } = await import('../src/run.ts');
  const diags = (text: string): string[] => {
    try { read(text, 's'); } catch (e) { if (e instanceof KilnFail) return e.diags.map((d) => `${d.code}:${d.line}`); throw e; }
    return [];
  };
  // parseScene keeps what it could read, so expects can be read against it.
  let fail: KilnFail | undefined;
  try { parseScene('entity a\n  pos 0 0\n  glow 1\n', 's'); } catch (e) { fail = e as KilnFail; }
  assert.ok(fail?.scene?.world.ids.has('a'), 'the failure carries the scene read so far');
  assert.deepEqual(diags('entity a\n  pos 0 0\n  box 1 1\n  glow 1\nexpect gone\nexpect at 10 a.pos.q == 1\n'), ['K102:4', 'K111:5', 'K111:6']);
  // 'b' does not exist because its own line was wrong: only that line is reported, and the
  // expect that names it is not; 'nobody' alone, with no scene error, is.
  assert.deepEqual(diags('entity a\n  pos 0 0\nentity\n  pos 1 1\nexpect never a b\n'), diags('entity a\n  pos 0 0\nentity\n  pos 1 1\n'));
  assert.deepEqual(diags('entity a\n  pos 0 0\n  like nope\nexpect never a nobody\nexpect gone\n'), ['K110:3', 'K111:5']);
  assert.deepEqual(diags('entity a\n  pos 0 0\nexpect never a nobody\n'), ['K110:3']);
  assert.equal(read('entity a\n  pos 0 0\nexpect gone a by 9\n', 's').checks.length, 1);
});

test('face: turns rot one of eight ways after vel and plays idle, run or jump from the tick it changed', () => {
  const look = (vx: number, vz: number): string => {
    const w = run(`entity hero\n  pos 0 0 0\n  box 1 1 1\n  vel ${vx} 0 ${vz}\n  rot 33 axis=y\n  face\n  clip idle\n`, { ticks: 3 }).world;
    const c = w.get(0, 'clip')!;
    return `${fmtFx(w.get(0, 'rot')!.angle as number)} ${c.name} ${c.from}`;
  };
  const ways: [number, number, number][] = [[0, 1, 0], [1, 1, 45], [1, 0, 90], [1, -1, 135], [0, -1, 180], [-1, -1, -135], [-1, 0, -90], [-1, 1, -45]];
  for (const [x, z, angle] of ways) assert.equal(look(x, z), `${angle} run 1`, `vel ${x} 0 ${z}`);
  assert.equal(look(0, 0), '33 idle 0', 'standing still: the turn it had, and the clip it started with');
  // A body in the air jumps, lands to stand, and walks when a key is held; clip names by option.
  const scene = 'world gravity=0,30\nentity hero\n  pos 0 -3 0\n  box 1 1 1\n  vel\n  body\n  ctrl 4 10 xz\n  rot 0 axis=y\n  face idle=stand run=walk jump=leap\n  clip stand\n' +
    'entity floor\n  pos -10 0 -10\n  box 30 1 30\n  solid\n';
  const seen: string[] = [];
  run(scene, { input: '40 right down\n', ticks: 45, each: (w) => { const c = w.get(0, 'clip')!; seen.push(`${c.name}/${c.from}/${fmtFx(w.get(0, 'rot')!.angle as number)}`); } });
  assert.equal(seen[0], 'stand/0/0');
  assert.equal(seen[1], 'leap/1/0', 'off the ground from the start');
  const landed = seen.findIndex((s) => s.startsWith('stand/') && s !== seen[0]);
  assert.ok(landed > 1 && landed < 40, seen.join(' '));
  assert.equal(seen[landed], `stand/${landed}/0`);
  assert.equal(seen[41], 'walk/41/90');
  assert.equal(seen[45], 'walk/41/90', 'from stays the tick the clip began');
});

test('sky: parsed, saved and read back with its colour and light', () => {
  const w = parseScene('entity dusk\n  sky #0b1230 light=0.3\n').world;
  const s = w.get(0, 'sky')!;
  assert.deepEqual([s.color, fmtFx(s.light as number)], ['#0b1230', '0.3']);
  const text = serialize(w);
  assert.match(text, /^ {2}sky #0b1230 0\.3$/m);
  assert.equal(hash(parseScene(text).world), hash(w));
  assert.deepEqual([parseScene('entity d\n  sky\n').world.get(0, 'sky')!.color, fmtFx(parseScene('entity d\n  sky\n').world.get(0, 'sky')!.light as number)], ['#14161a', '1']);
});
