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
