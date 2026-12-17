// The Standard proof game an isolated agent is to build (proof/standard-agent): the spec keeps the
// form a later test reads (lettered checks under the heading the prompt names, the file it hands
// over, PROOF.md), and the run script's dry run gives the agent what proof/lite's agent got and
// spends nothing. No game is needed: the run has not been made.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { classify, PROMPT } from '../scripts/agentrun.ts';
import { contract, HERO, kept, main, SPEC } from '../proof/standard-agent/run.ts';
import { copy, edit, judge, type Names } from '../proof/standard-agent/judge.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const text = readFileSync(SPEC, 'utf8');
const CHECKS = 'ABCDEFGHIJK'.split('');

test('standard agent spec: the checks A to K, each once, under the heading the prompt names', () => {
  assert.match(PROMPT, /"What done means"/);
  const done = text.split(/^## What "done" means$/m)[1];
  assert.ok(done, 'no "What done means" section');
  for (const c of CHECKS) assert.equal(done.match(new RegExp(`^- \\*\\*${c}\\. `, 'gm'))?.length, 1, `check ${c}`);
  assert.doesNotMatch(done, /^- \*\*L\. /m);
  assert.match(done, /`game\/PROOF\.md`: one line per check, `A` to `K`/);
  for (const words of ['title, level 1, level 2, level 3, end screen', 'Standard edition', '2 ms', 'the folder `game/`']) assert.ok(done.includes(words), words);
});

test('standard agent spec: 3D, three levels, and the Standard parts Lite does not have', () => {
  assert.equal(classify(text), '3d-physics');
  for (const words of ['in 3D', 'Level 3', 'physical object', 'moves back and forth', 'lamps', 'around the walls', 'carry over']) assert.ok(text.includes(words), words);
  // It names no engine feature: the same text goes to Godot.
  assert.doesNotMatch(text, /\b(Kiln|Godot|kiln|expect|solve|rapier|prefab|entity)\b/);
});

test('standard agent spec: the character it hands over exists, with the clips it names', () => {
  assert.ok(existsSync(root(HERO)), HERO);
  for (const clip of ['idle', 'run', 'jump']) assert.match(text, new RegExp(`\`${clip}\``));
  const glb = readFileSync(root(HERO));
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + glb.readUInt32LE(12))));
  assert.deepEqual(json.animations.map((a: { name: string }) => a.name).sort(), ['idle', 'jump', 'run']);
});

test('standard agent run: the contract gives the spec, kiln new and hero.glb, one model, the comparison ceilings', () => {
  const c = contract({ out: '/o', engine: '/o/engine-x', fresh: '/nowhere', hero: '/o/given/hero.glb', models: 'sonnet:medium', repeat: 3, budget: 8, timeout: 3600 }) as Record<string, unknown>;
  assert.equal(c.spec, SPEC);
  assert.deepEqual(Object.keys(c.files as object).sort(), ['game/.mcp.json', 'game/AGENTS.md', 'game/CLAUDE.md', 'game/game.kiln', 'game/hero.glb', 'game/kiln.json']);
  assert.equal((c.files as Record<string, string>)['game/hero.glb'], '/o/given/hero.glb');
  assert.deepEqual([c.engine, c.models, c.repeat, c.budget, c.timeout], ['/o/engine-x', 'sonnet:medium', 3, 8, 3600]);
});

test('standard agent run: without --go it only says what would run (agentrun --dry), proof/ out of the engine copy', async () => {
  const lines: string[] = [];
  assert.equal(await main(['--out', '/nonexistent/standard-agent'], (s) => lines.push(s)), 0);
  const out = lines.join('\n');
  assert.match(out, /rm -rf (\w:)?[\\/]nonexistent[\\/]standard-agent[\\/]engine-\w+[\\/]proof/); // a drive and backslashes on Windows
  assert.match(out, /class 3d-physics; .*3 run\(s\), 1 at a time; at most 1 step\(s\) of \$8 and 3600 s each/);
  assert.equal(out.match(/^ {2}step 1: claude -p /gm)?.length, 3);
  assert.match(out, /--tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln/);
  assert.match(out, /--setting-sources "" --strict-mcp-config/);
  assert.ok(!existsSync('/nonexistent/standard-agent'), 'a dry run made the folder');
});

test('standard agent run: what each run built is kept in the repository, in the next free runN', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-kept-')), runs = join(dir, 'runs'), home = join(dir, 'home');
  for (const r of ['standard-agent-1', 'standard-agent-2']) {
    mkdirSync(join(runs, r, 'game'), { recursive: true });
    writeFileSync(join(runs, r, 'game', 'game.kiln'), `entity ${r}\n`);
    writeFileSync(join(runs, r, 'log.jsonl'), '{}\n');
  }
  mkdirSync(join(runs, 'standard-agent-3'));
  mkdirSync(join(home, 'run1'), { recursive: true });
  assert.deepEqual(kept(runs, home), [join(home, 'run2'), join(home, 'run3')]);
  assert.equal(readFileSync(join(home, 'run3', 'game', 'game.kiln'), 'utf8'), 'entity standard-agent-2\n');
  assert.ok(existsSync(join(home, 'run2', 'log.jsonl')));
});

// Run 1 as kept (proof/standard-agent/run1, judged in JUDGE.md). The game's own expects are thin
// (JUDGE.md "Thin expects"), so these hold the parts the spec asks for: each is taken out of a
// copy of the level, and the recorded input must then fail where it passed.
const RUN1 = root('proof/standard-agent/run1/game');
const scene = (name: string): string => readFileSync(join(RUN1, name), 'utf8');
const without = (text: string, entity: string): string => text.replace(new RegExp(`^entity ${entity}\\n(  .*\\n|\\s*\\n)*`, 'm'), '');
const play = (name: string, input: string, text = scene(name)): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-run1-'));
  writeFileSync(join(dir, name), text);
  for (const f of ['hero.glb', input]) copyFileSync(join(RUN1, f), join(dir, f));
  return execFileSync(process.execPath, [root('src/cli.ts'), 'run', join(dir, name), '--input', join(dir, input)], { encoding: 'utf8' }).trim().split('\n').at(-1)!;
};

test('standard agent run 1: the hero is the skinned hero.glb, level 2 has a moving lift and a rigid crate, level 3 an enemy that paths', () => {
  for (const l of ['level1.kiln', 'level2.kiln', 'level3.kiln']) assert.match(scene(l), /sprite mesh=hero\.glb/, l);
  const lift = /^  pace z (-?[\d.]+) (-?[\d.]+) /m.exec(scene('level2.kiln'));
  assert.ok(lift && Math.abs(+lift[2] - +lift[1]) >= 4, 'a lift that travels at least 4');
  assert.match(scene('level2.kiln'), /^entity crate\n(  .*\n)*  rigid box/m);
  assert.match(scene('level3.kiln'), /^  nav hero /m);
});

test('standard agent run 1: the recorded inputs end where the spec says, and each part they lean on is needed', () => {
  assert.match(play('level2.kiln', 'level2.input'), /load=level3\.kiln$/);
  // Without the crate the ledge is out of reach; without the lift the gap is a fall.
  assert.doesNotMatch(play('level2.kiln', 'level2.input', without(scene('level2.kiln'), 'crate')), /load=level3/);
  assert.match(play('level2.kiln', 'level2.input', without(scene('level2.kiln'), 'lift')), /load=gameover\.kiln$/);
  // Three lives lost is game over; the exit with 3 gems of 4 stays shut.
  assert.match(play('level1.kiln', 'level1.lose.input'), /load=gameover\.kiln$/);
  assert.doesNotMatch(play('level1.kiln', 'level1.closed.input'), /load=/);
});

// The spec's own checks, measured by proof/standard-agent/judge.ts from runs of the game, not from
// its expects (JUDGE.md "Not done"): B carried to the end, C touching the shut exit, D every gem
// back, G a fresh level 1 after game over, and spec item 3 (P) a pit in every level. Run 1 is
// held to what it does: it fails B (the end screen writes 12 itself) and P in level 3 (a closed
// floor). Each check is also shown to turn: a change to a copy makes it pass or fail.
const NAMES = JSON.parse(readFileSync(root('proof/standard-agent/run1/judge.json'), 'utf8')) as Names;
const verdicts = (game: string, only?: string): Record<string, boolean> => Object.fromEntries(judge(game, NAMES, only).map((v) => [v.check, v.ok]));

test('standard agent run 1, judged by the spec: B and the level 3 pit fail, C, D, G and the other pits pass', () => {
  assert.deepEqual(verdicts(RUN1), { B: false, C: true, D: true, G: true, 'P level1.kiln': true, 'P level2.kiln': true, 'P level3.kiln': false });
});

test('standard agent judge: what run 1 lacks, put in a copy, passes', () => {
  const dir = copy(RUN1);
  edit(dir, 'win.kiln', 'tally gem n=12', 'tally gem');
  // Carried now, but still played with one input per scene: not one recording.
  assert.deepEqual(verdicts(dir, 'B'), { B: false });
  assert.match(judge(dir, NAMES, 'B')[0].note, /not one recording: game\.input, then level1\.input, level2\.input, level3\.input, win\.input by --follow/);
  // The same inputs joined into one, as the player's copy gives it: `scene NAME` before each scene's part.
  const scenes = [NAMES.title, ...NAMES.levels, NAMES.end], inputs = (f: string): string => readFileSync(join(dir, f.replace(/\.kiln$/, '.input')), 'utf8');
  writeFileSync(join(dir, NAMES.inputs.B), scenes.map((f, i) => `${i ? `scene ${f}\n` : ''}${inputs(f)}`).join(''));
  assert.match(judge(dir, NAMES, 'B')[0].note, /one recorded input, 5 part\(s\)/);
  // A part left over, or one for a scene the game does not load there, is no way to the end.
  const good = readFileSync(join(dir, NAMES.inputs.B), 'utf8');
  writeFileSync(join(dir, NAMES.inputs.B), `${good}scene ${NAMES.end}\n`);
  assert.deepEqual(verdicts(dir, 'B'), { B: false });
  writeFileSync(join(dir, NAMES.inputs.B), good.replace(`scene ${NAMES.levels[1]}`, `scene ${NAMES.levels[2]}`));
  assert.match(judge(dir, NAMES, 'B')[0].note, /E K137 /);
  writeFileSync(join(dir, NAMES.inputs.B), good);
  // A one-cell hole in level 3's floor at x 3, z 7, away from the winning path, over a fall.
  edit(dir, 'level3.kiln', 'entity floor\n  pos 0 0 0\n  box 15 1 9\n', 'entity floor\n  pos 0 0 0\n  box 15 1 7\n');
  writeFileSync(join(dir, 'level3.kiln'), readFileSync(join(dir, 'level3.kiln'), 'utf8') + '\n' +
    ['0 0 8|15 1 1', '0 0 7|3 1 1', '4 0 7|11 1 1'].map((s, i) => `entity floor${i}\n  pos ${s.split('|')[0]}\n  box ${s.split('|')[1]}\n  solid\n`).join('') +
    'entity pit\n  pos -60 9 -80\n  box 120 1 120\n  trigger hero fell\n');
  assert.deepEqual(verdicts(dir, 'BP'), { B: true, 'P level1.kiln': true, 'P level2.kiln': true, 'P level3.kiln': true });
});

test('standard agent judge: C, D and G fail when what they measure is taken out of a copy', () => {
  const dir = copy(RUN1);
  // The hero stops walking before it reaches the door; it still has its three gems.
  edit(dir, 'level1.closed.input', '500 up up', '332 up up');
  edit(dir, 'level1.kiln', 'when fell reset:all', 'when fell reset:hero');
  edit(dir, 'gameover.kiln', 'load:level1.kiln', 'load:level2.kiln');
  assert.deepEqual(verdicts(dir, 'CDG'), { C: false, D: false, G: false });
});
