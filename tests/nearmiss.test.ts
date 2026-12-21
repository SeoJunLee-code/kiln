// A small miss is said as one, with how much and at which tick (src/nearmiss.ts); a large one is
// not. Each kind is tried a little off, and far off.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import type { CmdArgs } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { smallLength, smallNumber, smallTicks } from '../src/nearmiss.ts';
import { misses } from '../scripts/nearmiss.ts';

const RIGHT = '0 right down\n';
const hero = (y = '1', h = '1'): string => `world hz=60
entity hero
  pos 1 ${y}
  box 1 ${h}
  vel
  ctrl 4
`;
// The coin is touched at tick 151 with right held from the start.
const coin = `${hero()}entity coin
  pos 12 1
  box 1 1
  trigger hero coin despawn-self
`;
const thing = (name: string, pos: string, box: string, more = ''): string => `entity ${name}\n  pos ${pos}\n  box ${box}\n${more}`;

/** The near misses of a test of this scene, and the reply. */
async function played(scene: string, input = RIGHT, more: CmdArgs = {}): Promise<{ near: NonNullable<CmdArgs['nears']>; text: string }> {
  const nears: NonNullable<CmdArgs['nears']> = [];
  const r = await command('test', { scene, input, nears, ...more });
  assert.equal(r.code, 1, r.text);
  return { near: nears, text: r.text };
}
const kinds = (p: { near: { kind: string; miss: number; tick: number }[] }): [string, number, number][] => p.near.map((n) => [n.kind, n.miss, n.tick]);

test('what is small: a length, a number, a deadline', () => {
  assert.equal(smallLength(0), ONE / 4);
  assert.equal(smallLength(10 * ONE), ONE / 2);
  assert.equal(smallLength(100 * ONE), ONE);
  assert.equal(smallNumber(100, 100), 5);
  assert.deepEqual([4, 12, 40, 200, 600, 6000].map((by) => smallTicks(by, 60)), [1, 3, 3, 10, 30, 30]);
});

test('late: gone, event, reach and count met a few ticks after the deadline', async () => {
  for (const goal of ['gone coin by 148', 'event coin by 148', 'reach hero coin by 148', 'count coin == 1 at 148']) {
    const p = await played(`${coin}expect ${goal}\n`);
    assert.deepEqual(kinds(p), [['late', 3, 151]], goal);
    assert.match(p.text, /^FAIL scene:11 .* -- .*; near: (met|true) at tick 151, 3 ticks late$/m);
  }
  // Seven ticks are few of 144; eight of 143 are not, and the coin is then too far as well.
  assert.deepEqual(kinds(await played(`${coin}expect event coin by 144\n`)), [['late', 7, 151]]);
  for (const goal of ['gone coin by 100', 'event coin by 100', 'reach hero coin by 100', 'count coin == 1 at 100']) {
    const p = await played(`${coin}expect ${goal}\n`);
    assert.deepEqual(p.near, [], goal);
    assert.doesNotMatch(p.text, /near:/);
  }
});

test('early: a line that was true until a few ticks before', async () => {
  assert.deepEqual(kinds(await played(`${coin}expect count coin == 0 at 153\n`)), [['early', 3, 150]]);
  assert.deepEqual(kinds(await played(`${coin}expect count coin == 0 at 300\n`)), []);
});

test('amount: a value a little off, with how much; far off, nothing', async () => {
  const at = (line: string): Promise<{ near: { kind: string; miss: number; tick: number }[]; text: string }> => played(`${coin}expect ${line}\n`);
  // At tick 60 the hero is at 5.
  const low = await at('at 60 hero.pos.x == 5.2');
  assert.deepEqual(kinds(low), [['amount', 0.2, 60], ['late', 3, 63]]);
  assert.match(low.text, /-- actual 5; near: 0\.2 too low; or true at tick 63, 3 ticks late$/m);
  assert.match((await at('at 60 hero.pos.x == 4.9')).text, /near: 0\.1 too high/);
  assert.deepEqual(kinds(await at('at 60 hero.pos.x == 9')), []);
  // As much as is asked for, and more is needed.
  assert.deepEqual(kinds(await at('at 60 hero.pos.x > 5')), [['amount', 0, 60], ['late', 1, 61]]);
  // != and a text have no amount.
  assert.deepEqual(kinds(await at('at 60 hero.vel.y != 0')), []);
});

test('amount: 99 of 100 is near, 1 of 2 and 9 of 10 are not', async () => {
  const score = (n: number, want: string): string => `world hz=60\nentity score\n  tally none n=${n}\nexpect at 10 score.tally.n ${want}\n`;
  const p = await played(score(99, '== 100'), '');
  assert.deepEqual(kinds(p), [['amount', 1, 10]]);
  assert.match(p.text, /actual 99; near: 1 too low/);
  assert.deepEqual(kinds(await played(score(100, '> 100'), '')), [['amount', 1, 10]]);
  assert.deepEqual((await played(score(1, '== 2'), '')).near, []);
  assert.deepEqual((await played(score(9, '== 10'), '')).near, []);
  assert.deepEqual((await played(score(80, '== 100'), '')).near, []);
});

test('gap: how near they came, along which axis; a solid goal is said to be one', async () => {
  const by = await played(`${hero()}${thing('goal', '5 2.2', '1 1')}expect reach hero goal by 200\n`);
  assert.deepEqual(kinds(by), [['gap', 0.2, 45]]);
  assert.match(by.text, /near: hero came within 0\.2 along y of goal at tick 45$/m);
  assert.deepEqual((await played(`${hero()}${thing('goal', '5 4', '1 1')}expect reach hero goal by 200\n`)).near, []);
  // An event: the trigger that emits it.
  const event = await played(`${hero()}${thing('goal', '5 2.2', '1 1', '  trigger hero won\n')}expect event won by 200\n`);
  assert.deepEqual(kinds(event), [['gap', 0.2, 45]]);
  assert.match(event.text, /of goal \(the trigger\) at tick 45/);
  const wall = await played(`${hero()}${thing('goal', '5 1', '1 1', '  solid\n')}expect reach hero goal by 200\n`);
  assert.deepEqual(kinds(wall), [['gap', 0, 45]]);
  assert.match(wall.text, /has to overlap it, but goal is solid/);
});

test('opening: a door a little too small, of boxes and of tiles; one far too small is not said', async () => {
  const door = (y: string, h: string): string => `${hero(y, h)}${thing('lintel', '5 -4', '1 5', '  solid\n')}${thing('floor', '0 2', '20 1', '  solid\n')}${thing('way', '9 1', '1 1')}expect reach hero way by 200\n`;
  const p = await played(door('0.95', '1.05'));
  assert.deepEqual(kinds(p), [['opening', 0.05, 45]]);
  assert.match(p.text, /near: hero is 1\.05 high and the opening between lintel and floor is 1: 0\.05 too big for it \(tick 45\)/);
  assert.deepEqual((await played(door('0.5', '1.5'))).near, []);
  assert.equal((await command('test', { scene: door('1', '1'), input: RIGHT })).code, 0);
  const map = `${hero('1.95', '1.05')}entity map\n  pos 0 0\n  tiles\n    ########\n    .....#..\n    ........\n    ########\n${thing('way', '7 2', '1 1', '  trigger hero won\n')}expect event won by 200\n`;
  const t = await played(map);
  assert.deepEqual(kinds(t), [['opening', 0.05, 45]]);
  assert.match(t.text, /between a wall tile and a wall tile is 1/);
});

test('graze: a never broken by a touch at the edge; one passed through, or fallen into, is not near', async () => {
  const p = await played(`${hero()}${thing('spike', '5 1.9', '1 1')}expect never hero spike\nexpect at 100 hero.pos.x > 2\n`);
  assert.deepEqual(kinds(p).map(([k, n]) => [k, n]), [['graze', 0.1]]);
  assert.match(p.text, /near: hero is only 0\.1 into spike along y/);
  assert.deepEqual((await played(`${hero()}${thing('spike', '5 1', '0.1 1')}expect never hero spike\nexpect at 100 hero.pos.x > 2\n`)).near, []);
  // It has only just begun to touch when the run ends: along the way it came, that says nothing.
  assert.deepEqual((await played(`${hero()}${thing('spike', '5 1', '1 1')}expect never hero spike\nexpect at 46 hero.pos.x > 2\n`)).near, []);
});

test('solve: how late the best answer is, or how near the furthest attempt came', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-nearmiss-')), file = join(dir, 'a.kiln');
  const solved = async (scene: string, more: CmdArgs = {}): Promise<{ near: NonNullable<CmdArgs['nears']>; lines: string[] }> => {
    writeFileSync(file, scene);
    const nears: NonNullable<CmdArgs['nears']> = [], r = await command('solve', { file, nears, ...more });
    assert.equal(r.code, 1, r.text);
    return { near: nears, lines: r.text.trimEnd().split('\n') };
  };
  const late = await solved(`${coin}expect gone coin by 148\n`);
  assert.deepEqual(kinds(late), [['late', 3, 151]]);
  const at = late.lines.findIndex((l) => l === 'near: gone coin by 148 -- an input meets it at tick 151, 3 ticks late');
  assert.ok(at > 0 && late.lines[at + 1] === 'why=unreachable', late.lines.join('\n'));
  assert.match(late.lines.at(-1)!, /^fail tick=\d+ states=\d+$/);
  assert.equal(late.near[0].line, 11);
  // Goes on from an input, where the scene is another text: the line is still the file's.
  const on = await solved(`${coin}expect gone coin by 148\n`, { input: '0 right down\n60 right up\n' });
  assert.deepEqual(on.near.map((n) => [n.kind, n.line]), [['late', 11]]);
  // No key moves it: it paces past a goal that lies 0.2 beside its way.
  const beside = await solved(`${hero().replace('  ctrl 4\n', '  pace x 1 9 4\n  ctrl 0\n')}${thing('goal', '5 2.2', '1 1')}expect reach hero goal by 200\n`);
  assert.deepEqual(beside.near.map((n) => [n.kind, n.miss]), [['gap', 0.2]]);
  for (const far of [`${coin}expect gone coin by 20\n`, `${coin}expect gone coin by 100\n`]) {
    const p = await solved(far);
    assert.deepEqual(p.near, []);
    assert.doesNotMatch(p.lines.join('\n'), /near:/);
  }
});

test('a passing test is as it was; --ticks that stop short, and a changed run, are not near misses', async () => {
  const pass = await command('test', { scene: `${coin}expect gone coin by 200\n`, input: RIGHT });
  assert.equal(pass.code, 0);
  assert.doesNotMatch(pass.text, /near:/);
  assert.deepEqual((await played(`${coin}expect gone coin by 153\n`, RIGHT, { ticks: 148 })).near, []);
  // --set is played again with the run.
  assert.deepEqual(kinds(await played(`${coin}expect gone coin by 118\n`, RIGHT, { set: '10 hero pos x=3.6667' })), [['late', 2, 120]]);
});

test('kiln test --json, and a folder, done and apply carry the note', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-nearmiss-'));
  writeFileSync(join(dir, 'a.kiln'), `${coin}expect gone coin by 148\n`);
  writeFileSync(join(dir, 'a.input'), RIGHT);
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const r = spawnSync(process.execPath, [cli, 'test', join(dir, 'a.kiln'), '--input', join(dir, 'a.input'), '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, false);
  assert.deepEqual(j.near.map((n: { line: number; expect: string; kind: string; miss: number; tick: number }) => [n.line, n.expect, n.kind, n.miss, n.tick]), [[11, 'gone coin by 148', 'late', 3, 151]]);
  for (const [cmd, a] of [['test', { file: dir }], ['done', { file: dir }], ['apply', { file: dir, files: [] }]] as [string, CmdArgs][]) {
    assert.match((await command(cmd, a)).text, /FAIL \S+:11 gone coin by 148 .*near: met at tick 151, 3 ticks late/, cmd);
  }
});

test('scripts/nearmiss.ts reads the misses of a reply', () => {
  assert.deepEqual(misses('test a.kiln FAIL game/a.kiln:4 gone c by 9 -- still alive; near: met at tick 10, 1 tick late\nfail gave up after 3 s; best run met 0/1, still open: event x by 5 (events so far: none)\n'),
    [{ key: 'a.kiln:4 gone c by 9', near: 'met at tick 10, 1 tick late' }, { key: 'solve event x by 5', near: '' }]);
});
