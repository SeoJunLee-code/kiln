// One input for a game played through its scenes (`scene NAME.kiln` lines, src/commands.ts
// segments): test --follow goes on in the next part of the same file when the game loads the next
// scene, instead of in that scene's own NAME.input. The example game (title, two levels) is played
// from one file in a folder that holds no per-scene inputs, so only the one file can reach the end.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command, segments } from '../src/commands.ts';

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const SCENES = ['title.kiln', 'level1.kiln', 'level2.kiln'];
const own = (s: string): string => readFileSync(ex(s.replace(/\.kiln$/, '.input')), 'utf8');

// The three scenes and their sounds, without their inputs.
const game = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-seg-'));
  for (const f of [...SCENES, 'coin.wav', 'door.wav', 'tune.wav']) copyFileSync(ex(f), join(dir, f));
  return dir;
};
// The per-scene inputs joined, as the player's copy button gives them: the first scene's lines, then
// `scene NAME` and the next scene's lines, its ticks from 0 again.
const ONE = `${own('title.kiln')}scene level1.kiln\n${own('level1.kiln')}scene level2.kiln\n${own('level2.kiln')}`;
const follow = async (dir: string, input: string, file = 'title.kiln') => {
  writeFileSync(join(dir, 'game.input'), input);
  return command('test', { file: join(dir, file), inputFile: join(dir, 'game.input'), follow: true });
};

test('one input: title to the end of level 2 from one file, the same hash on every machine', async () => {
  const r = await follow(game(), ONE);
  assert.equal(r.code, 0, r.text);
  // Pinned: CI runs this on Linux, macOS and Windows. The same as each scene with its own input.
  assert.equal(r.text, [
    'scene title.kiln tick=11 hash=c66f1a6f passed=2 load=level1.kiln',
    'scene level1.kiln tick=187 hash=3104e5da passed=3 load=level2.kiln',
    'ok tick=600 hash=0cdb16a2 passed=1 failed=0 path=title.kiln>level1.kiln>level2.kiln',
    '',
  ].join('\n'));
  // A scene line first names the scene the input starts in; comments are allowed on scene lines.
  const named = await follow(game(), `# the whole game\nscene title.kiln\n${ONE.replace('scene level2.kiln', 'scene level2.kiln # the last level')}`);
  assert.match(named.text, /^ok tick=600 hash=0cdb16a2 .* path=title\.kiln>level1\.kiln>level2\.kiln$/m);
});

test('one input: the part for another scene than the one loaded is E K137', async () => {
  const r = await follow(game(), ONE.replace('scene level1.kiln', 'scene level2.kiln'));
  assert.equal(r.code, 2, r.text);
  assert.match(r.text, /^E K137 the input goes on in 'level2\.kiln' \(line 2\), but title\.kiln loads 'level1\.kiln' at tick 11 /m);
  const first = await follow(game(), `scene level1.kiln\n${ONE}`);
  assert.match(first.text, /^E K137 the input starts in 'level1\.kiln' \(line 1\), but the run starts in title\.kiln/m);
  const bad = await follow(game(), ONE.replace('scene level2.kiln', 'scene level2'));
  assert.match(bad.text, /^E K137 .*game\.input:\d+ a scene line is 'scene NAME\.kiln', got 'scene level2'$/m);
});

test('one input: parts left over when the game has ended are E K137', async () => {
  const r = await follow(game(), `${ONE}scene level3.kiln\n0 right down\n`);
  assert.equal(r.code, 2, r.text);
  assert.match(r.text, /^E K137 the input goes on in 'level3\.kiln' \(line \d+\), but the game ended in level2\.kiln/m);
  // Not followed: a run of one scene plays its part and leaves the rest.
  const dir = game();
  writeFileSync(join(dir, 'game.input'), ONE);
  const one = await command('test', { file: join(dir, 'title.kiln'), inputFile: join(dir, 'game.input') });
  assert.match(one.text, /^ok tick=11 hash=c66f1a6f .* load=level1\.kiln$/m);
});

test('one input: going round a game again with more of the input to play is not the end', async () => {
  // title > play > won > title loads on its own; the input goes round twice, then runs out, and the
  // third time round is the end (round). Without the part count in the state the second time round
  // would be taken for the end, with two parts left over.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-seg-ring-'));
  const room = (next: string): string => ['world hz=60 gravity=0,0', 'entity hero', '  pos 0 0', '  box 1 1', 'entity door', '  pos 0 0', '  box 1 1', `  trigger hero out load:${next}`, 'expect event out by 10', ''].join('\n');
  writeFileSync(join(dir, 'title.kiln'), room('play.kiln'));
  writeFileSync(join(dir, 'play.kiln'), room('won.kiln'));
  writeFileSync(join(dir, 'won.kiln'), room('title.kiln'));
  const twice = Array.from({ length: 2 }, () => 'scene title.kiln\n0 a down\nscene play.kiln\nscene won.kiln\n').join('');
  const r = await follow(dir, `0 a up\n${twice}`, 'won.kiln');
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^round title\.kiln > play\.kiln > won\.kiln > title\.kiln: back where it was/m);
  assert.match(r.text, /path=won\.kiln(>title\.kiln>play\.kiln>won\.kiln){3}$/m);
});

test('one input: an input without scene lines is one scene\'s, as before', () => {
  assert.equal(segments('0 right down\n10 right up\n'), undefined);
  assert.deepEqual(segments('0 a down\nscene b.kiln\n3 a up\n'), [
    { scene: '', line: 0, text: '0 a down\n\n\n' },
    { scene: 'b.kiln', line: 2, text: '\n\n3 a up\n' },
  ]);
});
