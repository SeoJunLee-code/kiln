// Versions of the scene grammar (`kiln N`) and of the script API (`export const api = N`), and the
// steps that bring an older one to the current form (src/scene.ts and src/api.ts, N8). Today there is one
// grammar and one API, so the steps here are made up for the test: they check the chain, not a
// real change. The first real change adds its step to SCENE_STEPS and a frozen old scene here.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { API, API_STEPS, apiFor, useScript } from '../src/api.ts';
import type { ApiStep, Kiln } from '../src/api.ts';
import { loadMods } from '../src/load.ts';
import { run } from '../src/run.ts';
import { KILN, KilnFail, SCENE_STEPS, headOf, migrate, parseScene, upgrade } from '../src/scene.ts';
import type { SceneStep } from '../src/scene.ts';
import { hash } from '../src/sim.ts';

const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const diags = (text: string): string[] => {
  try { parseScene(text, 's.kiln'); return []; } catch (e) { return (e as KilnFail).diags.map((d) => `${d.code} ${d.line} ${d.msg}`); }
};

test('a scene that names the current grammar runs as the same scene without the line', async () => {
  for (const f of ['level1.kiln', 'bounce.kiln', 'patrol.kiln']) {
    const text = readFileSync(ex(f), 'utf8'), input = readFileSync(ex(f.replace('.kiln', '.input')), 'utf8');
    const a = run(text, { input, file: f, mods: await loadMods(text, ex(f)) });
    const marked = `# a comment first is fine\n\nkiln ${KILN}\n${text}`;
    const b = run(marked, { input, file: f, mods: await loadMods(marked, ex(f)) });
    assert.equal(b.hash, a.hash, f);
    assert.equal(b.ok, true, f);
  }
});

test('the kiln line: newer, malformed or out of place is an error on its own line; other lines keep their numbers', () => {
  assert.deepEqual(diags(`kiln ${KILN + 1}\nentity a\n  pos 0 0`), [`K112 1 kiln ${KILN + 1}: this engine reads kiln ${KILN} to ${KILN}; update kiln`]);
  assert.deepEqual(diags('kiln one\nentity a'), [`K112 1 expected 'kiln N', N a whole number`]);
  assert.deepEqual(diags('kiln\nentity a'), [`K112 1 expected 'kiln N', N a whole number`]);
  assert.deepEqual(diags(`entity a\nkiln ${KILN}`), [`K108 2 unknown directive 'kiln'`]);
  assert.deepEqual(diags(`# head\nkiln ${KILN}\nentity a\n  pos 0\n`), [`K105 4 'pos' is missing 'y'`]);
  assert.deepEqual(diags('kiln 0\nentity a'), [`K112 1 kiln 0: this engine reads kiln ${KILN} to ${KILN}`]);
  assert.equal(headOf('\n# x\r\nkiln 3\n'.split(/(\r?\n)/)), 4);
  assert.equal(headOf('entity a\nkiln 3\n'.split(/(\r?\n)/)), -1);
  assert.deepEqual(diags('kiln 1 2\nentity a'), [`K112 1 expected 'kiln N', N a whole number`]);
});

// Made-up history: kiln 1 called it `place`, kiln 2 `spot`, kiln 3 (now) `pos`.
const STEPS: SceneStep[] = [
  { from: 1, what: 'place is spot', up: (t) => t.replace(/^(\s+)place\b/gm, '$1spot') },
  { from: 2, what: 'spot is pos', up: (t) => t.replace(/^(\s+)spot\b/gm, '$1pos') },
];

test('an older scene goes through each step to the current form and reaches the same state as that form', () => {
  const now = 'world hz=60\nentity a\n  pos 1 2\n  vel 3 0\n  box 1 1\n';
  const frozen = 'kiln 1\nworld hz=60\nentity a\n  place 1 2\n  vel 3 0\n  box 1 1\n';
  const u = upgrade(frozen, STEPS, 3);
  assert.deepEqual(u, { text: `\n${now}`, from: 1 });
  assert.deepEqual(migrate(frozen, STEPS, 3).steps, ['kiln 1 -> 2: place is spot', 'kiln 2 -> 3: spot is pos']);
  assert.equal(hash(parseScene(u.text).world), hash(parseScene(now).world));
  assert.equal(upgrade('kiln 2\nentity a\n  spot 0 0\n', STEPS, 3).text, '\nentity a\n  pos 0 0\n');
  // Without a line the text is already the current form; with the current version, no step runs.
  assert.deepEqual(upgrade(now, STEPS, 3), { text: now, from: 3 });
  assert.deepEqual(migrate(`kiln 3\r\n${now}`, STEPS, 3).steps, []);
  assert.equal(upgrade(`kiln 3\r\nentity a\r\n`, STEPS, 3).text, '\r\nentity a\r\n');
  // migrate writes the current version on the line where the old one was, or adds one.
  assert.equal(migrate(frozen, STEPS, 3).text, `kiln 3\n${now}`);
  assert.equal(migrate(now, STEPS, 3).text, `kiln 3\n${now}`);
  assert.match(upgrade('kiln 0\n', STEPS, 3).bad!.msg, /^kiln 0: this engine reads kiln 1 to 3$/);
  assert.throws(() => upgrade('kiln 1\n', [{ from: 1, what: 'x', up: (t) => `${t}\nmore` }], 2), /keep every line/);
});

test('the steps the engine carries follow on, one version each, up to the current one', () => {
  for (const [steps, now] of [[SCENE_STEPS, KILN], [API_STEPS, API]] as const) {
    steps.forEach((s, i) => assert.equal(s.from, now - steps.length + i, s.what));
  }
});

test('a script gets the API it was written for: the current one unless it says, an older one through the steps', () => {
  type K = { v: number; old?: boolean };
  const steps: ApiStep<K>[] = [
    { from: 1, what: '', down: (k) => ({ ...k, v: 1, old: true }) },
    { from: 2, what: '', down: (k) => ({ ...k, v: 2 }) },
  ];
  assert.deepEqual(apiFor({ v: 3 }, undefined, steps, 3), { v: 3 });
  assert.deepEqual(apiFor({ v: 3 }, 3, steps, 3), { v: 3 });
  assert.deepEqual(apiFor({ v: 3 }, 2, steps, 3), { v: 2 });
  assert.deepEqual(apiFor({ v: 3 }, 1, steps, 3), { v: 1, old: true });
  assert.match(apiFor({ v: 3 }, 4, steps, 3) as string, /^api 4: this engine reads api 1 to 3; update kiln$/);
  assert.match(apiFor({ v: 3 }, 0, steps, 3) as string, /^api 0: this engine reads api 1 to 3$/);
  assert.match(apiFor({ v: 3 }, '1', steps, 3) as string, /expected 'api N', N a whole number/);
  let got: Kiln | undefined;
  assert.equal(useScript({ default: (k: Kiln) => { got = k; }, api: API }, { pre: [], post: [] }), undefined);
  assert.equal(typeof got?.system, 'function');
  assert.match(useScript({ default: () => {}, api: API + 1 }, { pre: [], post: [] })!, /update kiln/);
});

test('loadMods names the line of a script whose api the engine cannot give', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-api-'));
  const scene = 'use s.js\nentity a\n  pos 0 0\n';
  writeFileSync(join(dir, 's.js'), `// a script\nexport const api = ${API + 1};\nexport default (k) => {};\n`);
  await assert.rejects(loadMods(scene, join(dir, 'a.kiln')), (e: KilnFail) => {
    assert.deepEqual(e.diags.map((d) => `${d.code} ${d.file}:${d.line}`), ['K134 s.js:2']);
    return true;
  });
  writeFileSync(join(dir, 't.js'), `export const api = ${API};\nexport default (k) => { k.system(() => {}); };\n`);
  assert.equal((await loadMods(scene.replace('s.js', 't.js'), join(dir, 'a.kiln'))).pre.length, 1);
});

test('kiln migrate prints the current form, or writes it with --write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-migrate-'));
  const f = join(dir, 'a.kiln');
  writeFileSync(f, 'entity a\n  pos 0 0\n');
  const env = { ...process.env, NO_COLOR: '1' };
  const shown = spawnSync(process.execPath, [cli, 'migrate', f], { encoding: 'utf8', env });
  assert.equal(shown.stdout, `kiln ${KILN}\nentity a\n  pos 0 0\n`);
  assert.equal(shown.status, 0);
  const wrote = spawnSync(process.execPath, [cli, 'migrate', f, '--write'], { encoding: 'utf8', env });
  assert.equal(wrote.stdout, `ok migrate from=kiln ${KILN} to=kiln ${KILN} steps=0 wrote=${f}\n`);
  assert.equal(readFileSync(f, 'utf8'), `kiln ${KILN}\nentity a\n  pos 0 0\n`);
  writeFileSync(f, `kiln ${KILN + 1}\n`);
  const newer = spawnSync(process.execPath, [cli, 'migrate', f], { encoding: 'utf8', env });
  assert.equal(newer.status, 2);
  assert.match(newer.stdout, /^E K112 .*:1 kiln \d+: this engine reads/);
});
