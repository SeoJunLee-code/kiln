// `solve` finds what opens a door when no trigger says so: a script (asked once, before the
// search, by putting the steered entity on each thing it could touch), a timer, a button. And a
// 2D scene whose walls are entities has a way round them as a tile map has.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

/** Solve the scene (with its script files next to it), replay the answer, and say how many states it took. */
async function solved(scene: string, files: Record<string, string> = {}): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-doors-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const file = join(dir, 'level.kiln');
  writeFileSync(file, scene);
  const s = await command('solve', { file });
  assert.equal(s.code, 0, s.text);
  const lines = s.text.trimEnd().split('\n');
  const r = await command('test', { file, input: lines.slice(0, -1).join('\n') + '\n' });
  assert.equal(r.code, 0, r.text);
  return Number(/states=(\d+)/.exec(lines[lines.length - 1])![1]);
}

// The rooms of solveway.test.ts: the exit is behind a door, nearer in a straight line than
// what opens the door.
const ROOMS = `##############################
#@...........#...............#
#............#...............#
#............#.......g.......#
#............#...............#
#............#..##########...#
#............#..#........#...#
#............#..#...E....#...#
#............#..#........#...#
#............#..#........#...#
#............#..####D#####...#
#............#...............#
#............#############...#
#............................#
#.......g....................#
#............................#
#...k........................#
##############################
`;
const rooms = (key: string, head = '', more = ''): string => `world hz=60
${head}prefab hero
  box 0.8 0.8
  vel
  ctrl 4
prefab g
  box 0.5 0.5
  tag gem
  trigger hero gem despawn-self
prefab key
  box 0.5 0.5
  ${key}
prefab door
  box 1 1
  solid
  tag door
prefab exit
  box 0.8 0.8
  trigger hero win
${more}entity map
  pos 0 0
  tiles spawn=@:hero,k:key,D:door,E:exit,g:g
${ROOMS.replace(/^/gm, '    ').trimEnd()}
expect event win by 6000
`;

test('solve: a door a script opens when the hero stands on a plate: the plate is gone to', async () => {
  const plate = `export default (k) => {
  k.component('plate', 'opens the doors when the hero stands on it', []);
  k.system((w) => {
    const h = w.match('hero')[0];
    if (h === undefined) return;
    const hp = w.get(h, 'pos'), hb = w.get(h, 'box');
    for (const id of w.query('plate', 'pos', 'box')) {
      const p = w.get(id, 'pos'), b = w.get(id, 'box');
      if (hp.x < p.x + b.w && p.x < hp.x + hb.w && hp.y < p.y + b.h && p.y < hp.y + hb.h) for (const d of w.match('#door')) w.despawn(d);
    }
  });
};
`;
  // Before: gave up at 200,000 states.
  const states = await solved(rooms('plate', 'use ./plate.ts\n'), { 'plate.ts': plate });
  assert.ok(states < 3_000, `states ${states}`);
});

test('solve: a door a script opens when every gem is taken: the gems are fetched one after another', async () => {
  const gems = `export default (k) => {
  k.system((w) => {
    if (w.match('#gem').length > 0) return;
    for (const d of w.match('#door')) w.despawn(d);
  });
};
`;
  // Before: 154,203 states.
  const states = await solved(rooms('sprite k', 'use ./gems.ts\n'), { 'gems.ts': gems });
  assert.ok(states < 5_000, `states ${states}`);
});

test('solve: a door a timer opens: the way that will be there is waited at', async () => {
  // Before: 7,709 states.
  const states = await solved(rooms('sprite k', '', 'entity clock\n  timer 8 open despawn:#door\n'));
  assert.ok(states < 4_000, `states ${states}`);
});

test('solve: a door a button opens: its key is pressed', async () => {
  // Before: no answer; the search held keys and a button answers one going down.
  const states = await solved(rooms('sprite k', '', 'entity lever\n  pos 1 1\n  box 1 1\n  button open despawn:#door key=b\n'));
  assert.ok(states < 5_000, `states ${states}`);
});

test('solve: a scene that is one button is solved by pressing it', async () => {
  const r = await command('solve', { scene: 'world hz=60\nentity play\n  pos 0 0\n  box 4 1\n  button start key=a\nexpect event start by 60\n' });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^0 a down$/m);
});

test('solve: 2D walls made of boxes, no map: the way goes round them, and to the key', async () => {
  // The same rooms, each run of wall one entity.
  let scene = 'world hz=60\n', n = 0;
  ROOMS.trimEnd().split('\n').forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '#') {
        let end = c;
        while (row[end] === '#') end++;
        scene += `entity w${n++}\n  pos ${c} ${r}\n  box ${end - c} 1\n  solid\n`;
        c = end - 1;
      } else if (ch === '@') scene += `entity hero\n  pos ${c}.1 ${r}.1\n  box 0.8 0.8\n  vel\n  ctrl 4\n`;
      else if (ch === 'k') scene += `entity key\n  pos ${c}.2 ${r}.2\n  box 0.5 0.5\n  trigger hero key despawn-self+despawn:door\n`;
      else if (ch === 'D') scene += `entity door\n  pos ${c} ${r}\n  box 1 1\n  solid\n`;
      else if (ch === 'E') scene += `entity exit\n  pos ${c}.1 ${r}.1\n  box 0.8 0.8\n  trigger hero win\n`;
    }
  });
  // Before: gave up at 90,704 states in 40 seconds.
  const states = await solved(scene + 'expect event win by 6000\n');
  assert.ok(states < 3_000, `states ${states}`);
});

test('solve: a 2D jumper with no map is not held back for jumping above everything', async () => {
  // The grid is laid over what the scene holds; one who jumps is above the highest of it, and
  // is put in the edge cell. Not a door: it guards the map-less grid itself, which took this
  // scene from 214 states to 4,333 before the edge cell (the solve before the grid passes too).
  const s = await command('solve', { file: fileURLToPath(new URL('../examples/lift.kiln', import.meta.url)) });
  assert.equal(s.code, 0, s.text);
  assert.ok(Number(/states=(\d+)/.exec(s.text)![1]) < 1_000, s.text);
});
