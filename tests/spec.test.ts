import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { keysIn, specMisses, textsIn } from '../src/spec.ts';

// Made-up specs, not the sealed ones (proof/compare/sealed): the check reads words, not a genre.
test('spec: keys, shown texts and the mouse a spec names', () => {
  assert.deepEqual(keysIn('Press Space to jump; hold Shift to run.'), ['Space', 'Shift']);
  assert.deepEqual(keysIn('Keys: Q quits, M mutes, 1 or 2 picks a level.').sort(), ['1', '2', 'M', 'Q'].sort());
  assert.deepEqual(keysIn('A lap counter sits at the top.'), [], 'no press, hold or key: no key');
  assert.deepEqual(keysIn('Press `Escape` to leave the menu.'), ['Escape']);
  assert.deepEqual(textsIn('The screen shows "Level clear" in the middle.'), ['Level clear']);
  assert.deepEqual(textsIn('The racer is "fast".'), [], 'no show, label or screen: not a shown text');

  const spec = 'Press Q to quit. When stopped the screen shows "Frozen".\nHovering over a tile lights it.';
  const none = specMisses(spec, 'entity a\n  pos 0 0\n');
  assert.equal(none.length, 3, none.join('\n'));
  assert.match(none[0], /key Q: nothing reads it \(w\.on\('q'\)/);
  assert.match(none[1], /text "Frozen"/);
  assert.match(none[2], /w\.pointer/);
  const all = specMisses(spec, "if (w.on('q')) quit();\nlabel.text = 'Frozen';\nconst p = w.pointer;\n");
  assert.deepEqual(all, []);
  // A label written with _ for spaces still has the words; a comment counts too.
  assert.deepEqual(specMisses('The title reads "Level clear".', '  label Level_clear\n'), []);
  assert.deepEqual(specMisses('The title reads "Level clear".', '# spec: level clear is a picture\n'), []);
  // Arrows are read by the movers.
  assert.deepEqual(specMisses('Press the left arrow to steer.', 'entity car\n  ctrl 4\n'), []);
});

test('spec: done reads SPEC.md beside the game folder', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kiln-spec-'));
  mkdirSync(join(root, 'game'));
  writeFileSync(join(root, 'SPEC.md'), '# A box\nPress P to pause; the screen then shows "Paused".\n');
  writeFileSync(join(root, 'game', 'main.kiln'), 'entity box\n  pos 0 0\n  box 1 1\nexpect at 1 box.pos.x == 0\n');
  const missing = await command('done', { file: join(root, 'game') });
  assert.match(missing.text, /FAIL spec: 2 thing/);
  assert.match(missing.text, /key P: nothing reads it/);
  assert.match(missing.text, /fail done open=spec/);
  writeFileSync(join(root, 'game', 'main.kiln'), 'entity box\n  pos 0 0\n  box 1 1\n  label Paused\n  button pause key=p\nexpect at 1 box.pos.x == 0\n');
  const found = await command('done', { file: join(root, 'game') });
  assert.match(found.text, /ok +spec: every key/, found.text);
});
