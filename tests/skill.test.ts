// SKILL.md is the one page an agent may read before making a Kiln game. What it shows must work as
// written: the whole game in it checks, solves and passes `kiln test` with the input solve writes,
// and every command the page tells an agent to run is a command the CLI has. A change to the engine
// that breaks the page fails here, not in an agent's session.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'src', 'cli.ts');
const skill = readFileSync(join(root, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
const kiln = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('SKILL.md: front matter names the skill and says when to use it', () => {
  const m = /^---\nname: (\S+)\ndescription: (.+)\n---\n/.exec(skill);
  assert.ok(m, 'front matter with name and description');
  assert.equal(m[1], 'kiln');
  assert.ok(m[2].length > 40 && m[2].length < 1024);
});

test('SKILL.md: the whole game on the page checks, solves and passes kiln test', () => {
  const blocks = [...skill.matchAll(/```kiln\n([\s\S]*?)```/g)].map((b) => b[1]);
  assert.equal(blocks.length, 1, 'one kiln block: the game');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-skill-'));
  try {
    mkdirSync(join(dir, 'hop'));
    const scene = join(dir, 'hop', 'hop.kiln');
    const input = join(dir, 'hop', 'hop.input');
    writeFileSync(scene, blocks[0]);
    const check = kiln('check', scene);
    assert.equal(check.status, 0, check.stdout);
    const solve = kiln('solve', scene, '--out', input);
    assert.equal(solve.status, 0, solve.stdout);
    const t = kiln('test', scene, '--input', input);
    assert.equal(t.status, 0, t.stdout);
    // the page quotes the line test prints
    const said = /It prints `(ok tick=\d+) \.\.\. (passed=\d+ failed=0)`/.exec(skill);
    assert.ok(said, 'the page says what test prints');
    assert.ok(t.stdout.includes(said[1]) && t.stdout.includes(said[2]), t.stdout);
    const done = kiln('done', join(dir, 'hop'));
    assert.equal(done.status, 0, done.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('SKILL.md: every `kiln CMD` it names is a command, every component in its table is built in', () => {
  const help = execFileSync(process.execPath, [cli], { encoding: 'utf8' }).toString();
  const cmds = new Set([...skill.matchAll(/(?:^|[`\s])kiln ([a-z]+)\b/gm)].map((m) => m[1]));
  for (const c of cmds) assert.ok(new RegExp(`^  ${c}\\b`, 'm').test(help), `kiln ${c} is not in the CLI's help`);
  const schema = kiln('schema').stdout;
  const comps = [...skill.matchAll(/^\| `([a-z]+)[ `]/gm)].map((m) => m[1]);
  assert.ok(comps.length >= 10);
  for (const c of comps) assert.match(schema, new RegExp(`^${c}\\b`, 'm'), `${c} is not a component`);
});
