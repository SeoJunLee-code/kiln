// The time with nothing to do that `kiln playtest` tells (src/quiet.ts). A walk to a far thing is told, with the line of the
// thing; not where there is something on the way or beside it, a crate to push, a wait for the start or the end of the game.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadMods } from '../src/load.ts';
import { playtestCommand } from '../src/playtest.ts';
import { quietLines, sceneOf } from '../src/quiet.ts';

const HALL = `world hz=60
entity hero
  pos 0 5
  box 0.8 0.8
  vel
  ctrl 3
entity gem
  pos 24 5
  box 0.8 0.8
  trigger hero win despawn-self
expect event win by 700
`;
const WALK = '0 right down\n';
async function quiet(scene: string, input?: string, script = ''): Promise<{ lines: string[]; spans: [number, number][] }> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-quiet-')), file = join(dir, 'a.kiln');
  try {
    writeFileSync(file, scene);
    if (input !== undefined) writeFileSync(join(dir, 'a.input'), input);
    if (script) writeFileSync(join(dir, 'a.ts'), script);
    const r = quietLines(file, scene, await loadMods(scene, file), script);
    return { lines: r.lines, spans: r.spans.map((e) => [e.from, e.to]) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('quiet: a long walk to the only thing there is, with where and the line of it, the same every time', async () => {
  const a = await quiet(HALL, WALK), b = await quiet(HALL, WALK);
  assert.deepEqual(a, b);
  assert.equal(a.spans.length, 1);
  const [from, to] = a.spans[0];
  assert.equal(from, 0);
  assert.ok(to >= 240 && to < 480, `${to}`);
  assert.match(a.lines[0], /^quiet \d\.\d s, ticks 0-\d+ of a\.input: hero goes from 0\.4,5\.4 to \S+, nothing happens and no key changes anything but where it is, until 'win gem hero'\. .*\(a\.kiln:7 gem\)$/);
});

test('quiet: not where something is on the way, or beside it', async () => {
  const pit = (x: number, y: number): string => `entity pit${x}\n  pos ${x} ${y}\n  box 1 1\n  trigger hero fell\n`;
  const on = HALL.replace('expect', [5, 10, 15, 20].map((x) => `entity coin${x}\n  pos ${x} 5\n  box 0.5 0.5\n  trigger hero coin despawn-self\n`).join('') + 'expect');
  assert.deepEqual((await quiet(on, WALK)).spans, []);
  // Three steps off the way: one key held for half a second does not come to it.
  assert.deepEqual((await quiet(HALL.replace('expect', [4, 10, 16, 21].map((x) => pit(x, 8.5)).join('') + 'expect'), WALK)).spans, []);
});

test('quiet: to push a thing is something to do', async () => {
  const crates = HALL.replace('expect', [2, 8, 14, 20].map((x) => `entity crate${x}\n  pos ${x} 5\n  box 0.8 0.8\n  solid\n  push\n`).join('') + 'expect').replace('  ctrl 3\n', '  ctrl 3\n  body\n').replace('win by 700', 'win by 1200');
  const r = await quiet(crates, WALK);
  assert.deepEqual(r.spans, [], r.lines.join('\n'));
});

test('quiet: neither the wait for the start nor what comes after the last thing', async () => {
  // Five seconds in which the keys move nothing, a coin at once, then the play waits for an expect.
  const script = "export default (k) => {\n  k.component('gate', 'opens', [{ name: 'open', type: 'int', def: 0 }]);\n  k.system((w) => { const g = w.get(w.ids.get('clock'), 'gate'); if (w.tick === 300) g.open = 1; if (!g.open) { const v = w.get(w.ids.get('hero'), 'vel'); v.x = 0; v.y = 0; } });\n};\n";
  const scene = HALL.replace('pos 24 5', 'pos 3 5').replace('entity gem', 'entity clock\n  gate\nentity gem').replace('world hz=60', 'world hz=60\nuse ./a.ts').replace('win by 700', 'win by 700\nexpect at 900 hero.pos.x > 3');
  const r = await quiet(scene, '300 right down\n', script);
  assert.deepEqual(r.spans, [], r.lines.join('\n'));
});

test('quiet: says when it has not looked: no play to follow, or a mouse', async () => {
  assert.match((await quiet(HALL)).lines[0], /^quiet: not looked at, for it needs a play to follow: an input file of a\.kiln/);
  assert.match((await quiet(`${HALL}entity go\n  pin top\n  box 1 1\n  button pressed\n`, WALK)).lines[0], /^quiet: not looked at: a button is pressed with the mouse$/);
});

test('playtest tells it and does not call it a fault', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-quiet-')), file = join(dir, 'a.kiln');
  try {
    writeFileSync(file, HALL); writeFileSync(join(dir, 'a.input'), WALK);
    const r = await playtestCommand([file, '--runs', '1', '--policies', 'explorer', '--ticks', '60']);
    assert.match(r.text, /^quiet \d/m);
    assert.match(r.text, /^ok playtest .* quiet=1 /m);
    assert.equal(r.code, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('quiet: a key that pauses the game behind its title is none of the keys tried, though on the title it does nothing', () => {
  // The hero runs once Enter has left the title; p stops everything, and only then.
  const script = "export default (k) => {\n  k.component('run', 'mode', ['mode', 'was'].map((name) => ({ name, type: 'int', def: 0 })));\n  k.system((w) => {\n    const g = w.get(w.ids.get('game'), 'run'), p = w.on('p') ? 1 : 0;\n    if (w.on('enter') && !g.mode) g.mode = 1;\n    if (p && !g.was && g.mode) g.mode = 3 - g.mode;\n    g.was = p;\n    if (g.mode === 1) { const q = w.get(w.ids.get('runner'), 'pos'); q.x += 3000; if (w.on('space')) q.y -= 3000; }\n  });\n};\n";
  const scene = 'world hz=60\nuse ./a.ts\nentity game\n  run\nentity runner\n  pos 0 5\n  box 1 1\n';
  return (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-quiet-')), file = join(dir, 'a.kiln');
    try {
      writeFileSync(file, scene); writeFileSync(join(dir, 'a.ts'), script);
      const s = sceneOf(scene, file, await loadMods(scene, file), script, '10 enter down\n12 enter up\n');
      assert.equal(s?.hero, 'runner');
      assert.deepEqual(s?.moves, [[], ['enter'], ['space']]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  })();
});
