// Every example is won by `solve` from nothing (its recorded input is not read). The README's
// solve table is `node scripts/solveall.ts`; this test keeps what that table says from going
// back. A scene that names the physics backend is skipped when the backend is not installed.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const dir = fileURLToPath(new URL('../examples/', import.meta.url));
const rapier = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url)));

test('solve: every example is won from nothing', { timeout: 300000 }, async () => {
  const lost: string[] = [];
  let tried = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.kiln')).sort()) {
    if (!rapier && /physics=rapier/.test(readFileSync(dir + f, 'utf8'))) continue;
    tried++;
    const r = await command('solve', { file: dir + f });
    const last = r.text.trim().split('\n').at(-1) ?? '';
    if (r.code !== 0 || !last.startsWith('ok solved ')) lost.push(`${f}: ${last}`);
  }
  assert.ok(tried >= 30, `only ${tried} examples tried`);
  assert.deepEqual(lost, []);
});

test('the READMEs say how many examples there are', () => {
  const n = readdirSync(dir).filter((x) => x.endsWith('.kiln')).length;
  const en = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const ko = readFileSync(new URL('../README.ko.md', import.meta.url), 'utf8');
  const enSaid = [...en.matchAll(/All (\d+) examples/g)].map((m) => Number(m[1]));
  const koSaid = [...ko.matchAll(/예제 (\d+)개/g)].map((m) => Number(m[1]));
  assert.ok(enSaid.length > 0 && koSaid.length > 0, 'the count sentence is gone from a README');
  for (const said of [...enSaid, ...koSaid]) assert.equal(said, n, `a README says ${said} examples, examples/ has ${n}`);
});
