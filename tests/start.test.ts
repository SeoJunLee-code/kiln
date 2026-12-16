// The scene a game folder starts in (src/gamemap.ts startScene): kiln.json names it, and every
// command given the folder opens that one. S2 2026-12-10: three games of three scenes each could
// not be started in the engine's ordinary way ("which scene starts the game?").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { sceneOf, startScene } from '../src/gamemap.ts';
import { build } from '../src/build.ts';

const TITLE = 'entity prompt\n  pin center\n  box 6 1.5\n  label Press_Enter\n  button start load:race.kiln key=enter\nexpect at 1 prompt.pin.dx == 0\n';
const RACE = 'entity hero\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 4\nexpect at 10 hero.pos.y == 0\n';

function game(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-start-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

test('start scene: kiln.json names it; else the only scene; else a scene nothing loads, by the usual names', () => {
  const declared = game({ 'title.kiln': TITLE, 'race.kiln': RACE, 'main.kiln': RACE, 'kiln.json': '{"start": "title.kiln"}' });
  const guessed = game({ 'title.kiln': TITLE, 'race.kiln': RACE });
  const one = game({ 'race.kiln': RACE });
  const wrong = game({ 'race.kiln': RACE, 'kiln.json': '{"start": "title.kiln"}' });
  const broken = game({ 'race.kiln': RACE, 'kiln.json': '{start: title}' });
  try {
    assert.deepEqual(startScene(declared), { scene: 'title.kiln', declared: true });
    assert.deepEqual(startScene(guessed), { scene: 'title.kiln', declared: false });
    assert.deepEqual(startScene(one), { scene: 'race.kiln', declared: false });
    assert.match(startScene(wrong).error!, /'title\.kiln', which is not a scene of the folder \(hint: race\.kiln\)/);
    assert.match(startScene(broken).error!, /^kiln\.json: /);
    assert.equal(sceneOf(declared), join(declared, 'title.kiln'));
    assert.equal(sceneOf(join(declared, 'race.kiln')), join(declared, 'race.kiln'));
    assert.throws(() => sceneOf(wrong), /not a scene of the folder/);
  } finally {
    for (const d of [declared, guessed, one, wrong, broken]) rmSync(d, { recursive: true, force: true });
  }
});

test('start scene: run, check, map, done and build given the folder start where kiln.json says', async () => {
  const dir = game({ 'title.kiln': TITLE, 'race.kiln': RACE, 'main.kiln': RACE, 'kiln.json': '{"start": "title.kiln"}' });
  const out = mkdtempSync(join(tmpdir(), 'kiln-start-out-'));
  try {
    const run = await command('run', { file: dir });
    assert.equal(run.code, 0, run.text);
    // The title's button, not main.kiln's walker: the run is of title.kiln.
    assert.equal((await command('run', { file: dir, observe: true })).text.includes('prompt'), true);
    assert.match((await command('map', { file: dir })).text, /^title\.kiln \(first, kiln\.json\)/m);
    const done = await command('done', { file: dir });
    assert.match(done.text, /first=title\.kiln|from title\.kiln/, done.text);
    build(sceneOf(dir), out);
    assert.equal(JSON.parse(readFileSync(join(out, 'config.json'), 'utf8')).scene, 'title.kiln');
    // kiln.json is the game's: it goes out with the build.
    assert.equal(readFileSync(join(out, 'game', 'kiln.json'), 'utf8'), '{"start": "title.kiln"}');

    writeFileSync(join(dir, 'kiln.json'), '{"start": "menu.kiln"}');
    const checked = await command('check', { file: dir });
    assert.equal(checked.code, 2);
    assert.match(checked.text, /^E K001 kiln\.json starts the game in 'menu\.kiln', which is not a scene of the folder/m);
    assert.match((await command('run', { file: dir })).text, /^E K001 kiln\.json starts the game in 'menu\.kiln'/);
    assert.match((await command('done', { file: dir })).text, /FAIL start: kiln\.json starts the game in 'menu\.kiln'/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('start scene: without kiln.json map says the first is a guess and how to make it sure', async () => {
  const dir = game({ 'title.kiln': TITLE, 'race.kiln': RACE });
  mkdirSync(join(dir, 'sub'));
  try {
    assert.match((await command('map', { file: dir })).text, /first=title\.kiln \(a guess: kiln\.json \{"start":"title\.kiln"\} makes it so\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
