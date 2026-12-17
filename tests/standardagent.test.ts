// The Standard proof game an isolated agent is to build (proof/standard-agent): the spec keeps the
// form a later test reads (lettered checks under the heading the prompt names, the file it hands
// over, PROOF.md), and the run script's dry run gives the agent what proof/lite's agent got and
// spends nothing. No game is needed: the run has not been made.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
