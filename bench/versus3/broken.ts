// Right games with one thing wrong each: what the checkers are held against. `breaks` is the check that must see it (others may too).
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Way } from './player.ts';

export interface Broken { game: string; way: Way; file: string; from: string; to: string; breaks: number; says: string }
export const BROKEN: Broken[] = [
  { game: 'snake', way: 'web', file: 'rules.js', from: '!(d[0] === -g.dir[0] && d[1] === -g.dir[1])', to: 'true', breaks: 4, says: 'the snake can turn back into itself' },
  { game: 'snake', way: 'web', file: 'rules.js', from: ' || g.body.some((p) => same(p, head))', to: '', breaks: 7, says: 'the body does not end the game' },
  { game: 'snake', way: 'web', file: 'game.js', from: 'EVERY = 8', to: 'EVERY = 10', breaks: 3, says: 'too slow' },
  { game: 'snake', way: 'godot', file: 'main.gd', from: '\t\tscore += 1\n', to: '', breaks: 5, says: 'food is not counted' },
  { game: 'snake', way: 'kiln', file: 'snake.ts', from: 'if (!g.paused) {', to: 'if (true) {', breaks: 8, says: 'P does not stop it' },
  { game: 'snake', way: 'kiln', file: 'snake.ts', from: "[...w.match('#part'), ...w.match('#pip')]", to: "w.match('#part').slice()", breaks: 6, says: 'the score stays in a new game' },
  { game: 'memory-cards', way: 'web', file: 'deck.js', from: 'cards[i].up || open.length === 2', to: 'cards[i].up', breaks: 5, says: 'a third card can be turned over' },
  { game: 'memory-cards', way: 'web', file: 'game.js', from: "localStorage.setItem('large', large ? '1' : '0'); ", to: '', breaks: 9, says: 'the size is forgotten' },
  { game: 'memory-cards', way: 'godot', file: 'main.gd', from: '\tvar some := range(6)\n', to: '\tseed(7)\n\tvar some := range(6)\n', breaks: 10, says: 'always the same order' },
  { game: 'memory-cards', way: 'kiln', file: 'memory.ts', from: 'for (let i = w.tick % 997; i > 0; i--) w.rand();', to: '', breaks: 10, says: 'the same order each time it is opened' },
  { game: 'memory-cards', way: 'kiln', file: 'memory.ts', from: 'else if (esc) {', to: 'else if (esc && g.screen === 3) {', breaks: 11, says: 'no way from the end to the menu' },
  { game: 'bowling', way: 'web', file: 'lane.js', from: 'EDGE = 0.8', to: 'EDGE = 0.4', breaks: 6, says: 'the ball cannot be moved as far as the gutter' },
  { game: 'bowling', way: 'web', file: 'lane.js', from: 'g.pins = g.pins.filter((p) => !p.down);', to: 'if (g.pins.every((p) => p.down)) g.pins = []; for (const p of g.pins) p.down = false, p.tilt = 0;', breaks: 7, says: 'pins that fell stand up again' },
  { game: 'bowling', way: 'godot', file: 'main.gd', from: 'if frame > 3:', to: 'if frame > 9:', breaks: 8, says: 'the game does not end after three frames' },
  { game: 'bowling', way: 'kiln', file: 'bowling.ts', from: '++g.roll > 240', to: '++g.roll > 560', breaks: 5, says: 'the next throw takes too long' },
  { game: 'pinball', way: 'web', file: 'table.js', from: 'b.vy += G * H;', to: 'b.vy = Math.min(b.vy + G * H, 60);', breaks: 4, says: 'the ball sinks at one speed' },
  { game: 'pinball', way: 'godot', file: 'main.gd', from: 'kick := 0.0) -> bool:\n', to: 'kick := 0.0) -> bool:\n\tif kick > 0:\n\t\treturn false\n', breaks: 6, says: 'the ball goes through the bumpers' },
  { game: 'pinball', way: 'kiln', file: 'pinball.ts', from: "['right', 'right', -1]", to: "['right', 'left', -1]", breaks: 5, says: 'Left moves both flippers' },
  { game: 'pinball', way: 'web', file: 'game.js', from: 'if (--balls)', to: 'if (--balls > 1)', breaks: 7, says: 'the end after two balls' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'g.frog.x += l.v;', to: '', breaks: 8, says: 'a log does not carry the frog' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'if (touching(g, l, SIZE / 2)) lose(g); ', to: '', breaks: 6, says: 'cars do nothing' },
  { game: 'frogger', way: 'web', file: 'game.js', from: 'if (e.repeat) return; ', to: "if (mode === 'play') { const d = DIR[e.key]; if (d) hop(g, ...d); } ", breaks: 3, says: 'a press is two cells' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: "c === 'D' && !g.open ? 2 : 0", to: '0', breaks: 7, says: 'there is no door' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: 'if (free(g, x, g.y)) g.x = x;\n  if (free(g, g.x, y)) g.y = y;', to: 'if (free(g, x, y)) { g.x = x; g.y = y; }', breaks: 5, says: 'the player sticks to the walls' },
];
export const refDir = (game: string, way: Way): string => fileURLToPath(new URL(`refs/${game}/${way}`, import.meta.url));
/** A copy of the right game with the wrong thing in it; `drop` takes it away. */
export function breakIt(b: Broken): { dir: string; drop: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'versus3-broken-')), file = join(dir, b.file);
  cpSync(refDir(b.game, b.way), dir, { recursive: true });
  const text = readFileSync(file, 'utf8');
  if (text.split(b.from).length !== 2) throw new Error(`${b.game} ${b.way}: '${b.from}' is ${text.split(b.from).length - 1} times in ${b.file}`);
  writeFileSync(file, text.replace(b.from, () => b.to));
  return { dir, drop: () => rmSync(dir, { recursive: true, force: true }) };
}
