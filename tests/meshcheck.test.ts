// `kiln check part.glb`: each broken shape caught by its own code, a whole one by none.
// The parts are made here, from a unit cube, so the fixtures are the code below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { checkMesh, num, validatorInstalled } from '../src/meshcheck.ts';
import { CASES, CUBE, P, glb } from './meshparts.ts';

const codes = (lines: string): string[] => [...new Set([...lines.matchAll(/^[EW] (K37[1-6]) /gm)].map((m) => m[1]))].sort();

test('meshcheck: a whole cube has no codes and measures as a unit cube', async () => {
  const m = await checkMesh(CASES[0].glb, 'whole.glb', async () => { throw new Error('none'); });
  assert.deepEqual(m.errors, []);
  assert.deepEqual(m.warnings.filter((w) => w.code !== 'K379'), []);
  assert.equal(m.stats.triangles, 12);
  assert.equal(m.stats.vertices, 8);
  assert.equal(m.stats.shells, 1);
  assert.equal(m.stats.watertight, true);
  assert.equal(num(m.stats.volume), "1");
  assert.equal(num(m.stats.area), "6");
  assert.deepEqual([m.stats.lo, m.stats.hi], [[0, 0, 0], [1, 1, 1]]);
});

test('meshcheck: each broken cube is caught by its own code, and only that one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mesh-'));
  for (const c of CASES) {
    const file = join(dir, `${c.name}.glb`);
    writeFileSync(file, c.glb);
    const r = await command('check', { file });
    assert.deepEqual(codes(r.text), c.want, `${c.name}:\n${r.text}`);
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /^mesh triangles=\d+ /m);
    if (validatorInstalled()) assert.doesNotMatch(r.text, /K377/, `${c.name}: the validator finds no error in a well-formed file\n${r.text}`);
  }
});

test('meshcheck: the stats line and the codes are the same bytes on every run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mesh-'));
  const file = join(dir, 'two.glb');
  writeFileSync(file, CASES[5].glb);
  const a = await command('check', { file }), b = await command('check', { file });
  assert.equal(a.text, b.text);
  assert.match(a.text, /^mesh triangles=24 vertices=16 shells=2 watertight=yes volume=2 area=12 box=4x1x1 min=0,0,0 degenerate=0$/m);
});

test('meshcheck: a broken GLB fails with K377 (index past the vertices, file cut short)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mesh-'));
  for (const [name, bytes] of [['index', glb(P, CUBE, { badIndex: true })], ['cut', glb(P, CUBE, { truncate: true })]] as const) {
    const file = join(dir, `${name}.glb`);
    writeFileSync(file, bytes);
    const r = await command('check', { file });
    assert.equal(r.code, 2, `${name}:\n${r.text}`);
    assert.match(r.text, /^E K377 /m, `${name}:\n${r.text}`);
    assert.match(r.text, /^fail errors=\d+/m);
  }
});

test('meshcheck: without the validator, check says so (K379) and still checks the shape', { skip: validatorInstalled() ? 'the validator is installed here' : false }, async () => {
  const m = await checkMesh(CASES[1].glb, 'hole.glb', async () => { throw new Error('none'); });
  assert.ok(m.warnings.some((w) => w.code === 'K379'));
  assert.ok(m.warnings.some((w) => w.code === 'K371'));
});

test('meshcheck: the validator names a GLB that breaks the spec with K377', { skip: validatorInstalled() ? false : 'npm ci --prefix tools/gltf-validator' }, async () => {
  const m = await checkMesh(glb(P, CUBE, { badIndex: true }), 'index.glb', async () => { throw new Error('none'); });
  assert.ok(m.errors.some((e) => e.code === 'K377' && /glTF-Validator ACCESSOR_INDEX_OOB/.test(e.msg)), JSON.stringify(m.errors));
  assert.match(m.validator ?? '', /^2\.0\.0-dev\.3\.10$/);
});

test('meshcheck: MCP check of a GLB answers with the same lines as the command line', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mesh-'));
  const file = join(dir, 'turned.glb');
  writeFileSync(file, CASES[4].glb);
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const reply = new Promise<any>((ok) => child.stdout.on('data', (d) => {
    buf += d;
    const i = buf.indexOf('\n');
    if (i >= 0) ok(JSON.parse(buf.slice(0, i)));
  }));
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'check', file } } }) + '\n');
  const m = await reply;
  child.kill();
  assert.equal(m.result.content[0].text.trimEnd(), (await command('check', { file })).text.trimEnd());
  assert.match(m.result.content[0].text, /^W K374 /m);
});

test('meshcheck: an example part read from its file gives the same numbers on every OS', async () => {
  const file = fileURLToPath(new URL('../examples/rock.glb', import.meta.url));
  const r = await command('check', { file });
  assert.match(r.text, /^mesh triangles=4992 vertices=2498 shells=1 watertight=yes volume=0\.419941 area=3\.13464 box=1\.09257x0\.916631x1\.08149 min=-0\.593157,-0\.449307,-0\.488463 degenerate=0$/m);
  // Godot's exporter wrote the bar of bend.glb wound the other way (its front faces are clockwise).
  assert.match((await command('check', { file: fileURLToPath(new URL('../examples/bend.glb', import.meta.url)) })).text, /^W K376 bend\.glb 1 closed piece is inside out/m);
});
