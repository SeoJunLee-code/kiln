// apply with preview, keep-if-passing and undo (ROADMAP N2): each leaves the folder byte for byte
// as it says it does.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';

const CORRIDOR = `world hz=60
entity hero
  pos 1 1
  box 1 1
  vel
  ctrl 4
entity end
  pos 12 1
  box 1 1
  tag coin
  trigger hero coin despawn-self
expect gone #coin by 600
`;
const INPUT = '0 right down\n';

const game = () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-applyundo-'));
  writeFileSync(join(dir, 'a.kiln'), CORRIDOR);
  writeFileSync(join(dir, 'a.input'), INPUT);
  return dir;
};
// The folder's files (an empty folder left by undo is not a file).
const snapshot = (dir: string) => Object.fromEntries(readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => [d.name, readFileSync(join(dir, d.name), 'utf8')]).sort());
const STUCK = { path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 0' };

test('preview: the diff and the verdict from a copy; the folder is byte for byte as it was', async () => {
  const dir = game();
  const was = snapshot(dir);
  const r = await command('apply', { file: dir, preview: true, edits: [STUCK], files: [{ path: 'notes.txt', content: 'hello\n' }] });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^diff a\.kiln line 6\n- {3}ctrl 4\n\+ {3}ctrl 0$/m);
  assert.match(r.text, /^diff notes\.txt \(new, 2 lines\)\n\+ hello$/m);
  assert.match(r.text, /^test .*fail/m);
  assert.match(r.text, /^preview: nothing written \(the apply would fail\)$/m);
  assert.ok(!r.text.includes('kiln-preview-'), 'the copy is not named');
  assert.deepEqual(snapshot(dir), was);
  const ok = await command('apply', { file: dir, preview: true, edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }] });
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.text, /\(the apply would pass\)$/m);
  assert.deepEqual(snapshot(dir), was);
});

test('keep=pass: a change that fails its test leaves every file as it was, a new one gone; one that passes stays', async () => {
  const dir = game();
  const was = snapshot(dir);
  const r = await command('apply', { file: dir, keep: 'pass', edits: [STUCK], files: [{ path: 'b.kiln', content: 'world hz=60\n' }] });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^kept nothing: it failed, so every file is as it was before this apply \(keep=pass\)$/m);
  assert.deepEqual(snapshot(dir), was);
  const ok = await command('apply', { file: dir, keep: 'pass', edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }] });
  assert.equal(ok.code, 0, ok.text);
  assert.match(readFileSync(join(dir, 'a.kiln'), 'utf8'), /ctrl 5/);
  const bad = await command('apply', { file: dir, keep: 'yes', edits: [STUCK] });
  assert.equal(bad.code, 2);
  assert.match(bad.text, /^E K002 apply: keep is 'pass'/m);
});

test('undo: puts back what the last apply replaced and removes what it made; then there is nothing to undo', async () => {
  const dir = game();
  const was = snapshot(dir);
  const r = await command('apply', { file: dir, test: false, edits: [STUCK], files: [{ path: 'sub/b.kiln', content: 'world hz=60\n' }] });
  assert.equal(r.code, 0, r.text);
  assert.ok(existsSync(join(dir, 'sub', 'b.kiln')));
  const u = await command('apply', { file: dir, undo: true });
  assert.equal(u.code, 0, u.text);
  assert.match(u.text, /^ok undone: a\.kiln restored, sub\/b\.kiln removed$/m);
  assert.ok(!existsSync(join(dir, 'sub', 'b.kiln')));
  assert.deepEqual(snapshot(dir), was);
  const again = await command('apply', { file: dir, undo: true });
  assert.equal(again.code, 2);
  assert.match(again.text, /^E K009 apply undo: nothing to undo/m);
});

test('undo after keep=pass put a failure back: the apply before it is the one undone', async () => {
  const dir = game();
  const was = snapshot(dir);
  await command('apply', { file: dir, test: false, edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }] });
  const failed = await command('apply', { file: dir, keep: 'pass', edits: [{ path: 'a.kiln', old: 'ctrl 5', new: 'ctrl 0' }] });
  assert.equal(failed.code, 1, failed.text);
  assert.match(readFileSync(join(dir, 'a.kiln'), 'utf8'), /ctrl 5/);
  const u = await command('apply', { file: dir, undo: true });
  assert.equal(u.code, 0, u.text);
  assert.deepEqual(snapshot(dir), was);
});
