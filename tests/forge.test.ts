// Kiln Forge F0 (scripts/forge.ts): parts made by Bob go through the glTF-Validator, kiln check,
// a rigid-body scene, solve and a state hash, in one command. Bob ships for Linux x86-64 only: where
// it is found (KILN_BOB; CI's Linux job fetches the pinned binary) it remakes the parts and they must
// be byte for byte the committed GLBs; everywhere else the chain starts from those GLBs. The hash at
// the end is forge/HASH on every OS.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BOB, DIR, findBob, forge, limited, makePart, namedPaths, PARTS, partProblems } from '../scripts/forge.ts';

const bob = findBob();
const linux = process.platform === 'linux' && existsSync('/usr/bin/prlimit') ? false : 'the limits are set with prlimit (Linux)';

test('forge: the whole chain is ok in one command (Bob too where it runs)', { timeout: 180000 }, async () => {
  for (const n of PARTS) assert.ok(existsSync(join(DIR, `${n}.glb`)), `forge/${n}.glb is committed`);
  const r = await forge();
  const text = r.lines.join('\n');
  assert.equal(r.code, 0, text);
  assert.match(text, /^ok forge parts=3 /m);
  // No part loses anything when the player reads it, and the validator, where it is installed, finds nothing.
  assert.match(text, /^check ok .* warnings=0$/m);
  for (const n of PARTS) if (!/validator skipped/.test(text)) assert.match(text, new RegExp(`^validator ${n}\\.glb errors=0 warnings=0 `, 'm'));
  if (bob.path) for (const n of PARTS) assert.match(text, new RegExp(`^bob ${n} .* same$`, 'm'));
});

test('forge: a Bob script that names a file is refused before Bob starts', () => {
  assert.deepEqual(namedPaths('a = box(1) | mat("wood")\nb = cyl(1, 2) # "not/a/path" in a comment\n'), []);
  assert.deepEqual(namedPaths('t = text3d("../../etc/passwd")\nm = mat(texture="/home/x/skin.png")\n'), ['../../etc/passwd', '/home/x/skin.png']);
  assert.deepEqual(namedPaths("x = mat(texture='bark.jpg')"), ['bark.jpg']);
  const r = makePart('/nonexistent/bob', 'x', 'x = mat(texture="/tmp/a.png") | box(1)');
  assert.equal(r.glb, undefined);
  assert.match(r.problems[0], /^E K501 /);
});

test("forge: Bob's report is read for what is wrong with a part", () => {
  // Bob 0.1.10's own form: parts by name.
  assert.deepEqual(partProblems('crate', { ok: true, elapsed_ms: 2, parts: { crate: { faces: 26, watertight: true, volume: 0.9907 } } }), []);
  assert.deepEqual(partProblems('lid', { ok: true, parts: { lid: { watertight: false } } }), ['E K503 bob lid: not watertight']);
  assert.deepEqual(partProblems('crate', { parts: [{ name: 'crate', watertight: true }], warnings: [] }), []);
  assert.deepEqual(partProblems('cup', { parts: [{ name: 'cup', watertight: false, components: 2 }], warnings: ['parts "cup" and "handle" almost touch'] }), [
    'E K503 bob cup: parts "cup" and "handle" almost touch', 'E K503 bob cup: not watertight', 'E K503 bob cup: 2 pieces, not 1',
  ]);
});

test('forge: the limits stop a process that does not end, and one that writes too much', { skip: linux }, () => {
  const loop = limited('/bin/sh', ['-c', 'while :; do :; done'], '', { seconds: 1, memoryMB: 256, fileMB: 1 });
  assert.equal(loop.timedOut, true);
  assert.ok(loop.ms < 5000, `stopped after ${loop.ms} ms`);
  const big = limited('/bin/sh', ['-c', 'head -c 4000000 /dev/zero > big'], '', { seconds: 5, memoryMB: 256, fileMB: 1 });
  assert.ok(big.code !== 0 || big.signal !== null, 'writing past the file limit fails');
  assert.ok((big.files.get('big')?.length ?? 0) <= 1024 * 1024, 'nothing past the limit was written');
  // It ran in a folder of its own, which is gone after.
  const where = limited('/bin/sh', ['-c', 'pwd; ls -A'], '', { seconds: 5, memoryMB: 256, fileMB: 1 });
  const [dir, ...listed] = where.stdout.trim().split('\n');
  assert.match(dir, /kiln-forge-/);
  assert.deepEqual(listed, []);
  assert.equal(existsSync(dir), false);
});

test('forge: a Bob script that does not end is stopped at the time limit', { skip: bob.path ? false : `no pinned Bob here (${bob.why})`, timeout: 60000 }, () => {
  // Nothing in it ends soon: ten billion steps. (Bob refuses one range that long, "range too long", and
  // endless recursion, "recursion too deep", on its own; two ranges of 1e5 inside each other it runs.)
  const r = makePart(bob.path!, 'forever', 'n = sum([i * j for i in range(100000) for j in range(100000)])\nx = box(n)\n', { seconds: 2, memoryMB: 8192, fileMB: 1 });
  assert.equal(r.timedOut, true, r.problems.join('\n'));
  assert.ok(r.ms! < 10000, `stopped after ${r.ms} ms`);
  assert.match(r.problems[0], /^E K502 bob forever: stopped at the time limit \(2 s\)$/);
});

test('forge: the pinned Bob is one release binary', () => {
  assert.equal(BOB.sha256.length, 64);
  assert.match(BOB.url, new RegExp(`/releases/download/${BOB.tag}/bob-linux-x86_64$`));
});
