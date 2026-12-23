// Right games with one thing wrong each: what the checkers are held against. `breaks` is the check that must see it (others may too).
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Way } from './player.ts';
import { GAMES, listOf } from './pool.ts';

export interface Broken { game: string; way: Way; file: string; from: string; to: string; breaks: number; says: string }
const HERE: Broken[] = [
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
  // Frogger and the maze: every check, in all three ways.
  { game: 'frogger', way: 'web', file: 'game.js', from: 'rect(280, 150, 400, 50, mode', to: 'rect(280, 150, 400, 30, mode', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'frogger', way: 'godot', file: 'main.gd', from: 'Rect2(280, 150, 400, 50)', to: 'Rect2(280, 150, 400, 30)', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'frogger', way: 'kiln', file: 'frogger.kiln', from: 'box 10 1.25', to: 'box 10 0.75', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'newFrog = () => ({ x: 460', to: 'newFrog = () => ({ x: 420', breaks: 2, says: 'the frog starts a column too far left' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: 'var frog := Vector2(460', to: 'var frog := Vector2(420', breaks: 2, says: 'the frog starts a column too far left' },
  { game: 'frogger', way: 'kiln', file: 'frogger.kiln', from: 'pos 11.125 11.625', to: 'pos 10.125 11.625', breaks: 2, says: 'the frog starts a column too far left' },
  { game: 'frogger', way: 'web', file: 'game.js', from: 'if (e.repeat) return; ', to: '', breaks: 3, says: 'a key that is held repeats' },
  { game: 'frogger', way: 'godot', file: 'main.gd', from: 'if not e.pressed or e.echo:', to: 'if not e.pressed:', breaks: 3, says: 'a key that is held repeats' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: 'if (was & (1 << i)) return;', to: 'if (was & (1 << i) && w.tick % 6) return;', breaks: 3, says: 'a key that is held repeats' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'v: i % 2 ? -1.25 : 1.25', to: 'v: 1.25', breaks: 4, says: 'all cars go the same way' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: '-75.0 if i % 2 else 75.0', to: '75.0', breaks: 4, says: 'all cars go the same way' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: 'k.fx(1.875) * way', to: 'k.fx(1.875)', breaks: 4, says: 'all cars go the same way' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'at: [0, 250, 500, 750]', to: 'at: [0, 250, 500]', breaks: 5, says: 'a gap of 340 pixels between the logs' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: 'spots(4, 250, i * 60)', to: 'spots(3, 250, i * 60)', breaks: 5, says: 'a gap of 340 pixels between the logs' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: 'n < 4; n++', to: 'n < 3; n++', breaks: 5, says: 'a gap of 340 pixels between the logs' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: 'elif here.rects()', to: 'elif false and here.rects()', breaks: 6, says: 'cars do nothing' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: "} else lost = on('#car', HALF) !== undefined;", to: '}', breaks: 6, says: 'cars do nothing' },
  { game: 'frogger', way: 'web', file: 'board.js', from: '!touching(g, l, -4) || ', to: '', breaks: 7, says: 'the water does nothing' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: ' or not here.rects().any(func(r: Rect2) -> bool: return frog.x > r.position.x + 4 and frog.x < r.end.x - 4)', to: '', breaks: 7, says: 'the water does nothing' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: 'if (log === undefined) lost = true; else p.x', to: 'if (log !== undefined) p.x', breaks: 7, says: 'the water does nothing' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: '\t\tfrog.x += here.speed * delta\n', to: '', breaks: 8, says: 'a log does not carry the frog' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: " else p.x += k.tickShare(w.get(log, 'vel').x, w.tick, w.hz);", to: '', breaks: 8, says: 'a log does not carry the frog' },
  { game: 'frogger', way: 'web', file: 'board.js', from: 'g.frog = newFrog(); g.over = g.full', to: 'g.over = g.full', breaks: 9, says: 'no new frog after a home' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: '\t\t\tnew_frog()\n\t\t\tover', to: '\t\t\tover', breaks: 9, says: 'no new frog after a home' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: "'#FFE020'; newFrog();", to: "'#FFE020';", breaks: 9, says: 'no new frog after a home' },
  { game: 'frogger', way: 'web', file: 'board.js', from: ' g.over = g.full.every(Boolean);', to: '', breaks: 10, says: 'five homes do not end the game' },
  { game: 'frogger', way: 'godot', file: 'board.gd', from: '\t\t\tover = not full.has(false)\n', to: '', breaks: 10, says: 'five homes do not end the game' },
  { game: 'frogger', way: 'kiln', file: 'frogger.ts', from: 'g.full === 31', to: 'g.full === 63', breaks: 10, says: 'five homes do not end the game' },
  { game: 'first-person-maze', way: 'web', file: 'game.js', from: 'rect(280, 150, 400, 50, mode', to: 'rect(280, 150, 400, 30, mode', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'Rect2(280, 150, 400, 50)', to: 'Rect2(280, 150, 400, 30)', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.kiln', from: 'box 9 1.1', to: 'box 9 0.6', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: 'turn * TURN', to: '(turn || 0.2) * TURN', breaks: 2, says: 'the view drifts' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'Input.get_axis("ui_left", "ui_right") * TURN', to: '(Input.get_axis("ui_left", "ui_right") + 0.2) * TURN', breaks: 2, says: 'the view drifts' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: 'if (play) g.turn += ', to: 'if (play) g.turn += (w.tick % 8 ? 0 : 1) + ', breaks: 2, says: 'the view drifts' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: 'TURN = Math.PI / 2 / 60', to: 'TURN = Math.PI / 4 / 60', breaks: 3, says: 'it turns at 45 degrees a second' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'TURN := PI / 2', to: 'TURN := PI / 4', breaks: 3, says: 'it turns at 45 degrees a second' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "if (play) g.turn += (w.on('right')", to: "if (play && w.tick % 2) g.turn += (w.on('right')", breaks: 3, says: 'it turns at 45 degrees a second' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: 'WALK = 1.5 / 60', to: 'WALK = 1 / 60', breaks: 4, says: 'it walks at 2 metres a second' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'WALK := 3.0', to: 'WALK := 2.0', breaks: 4, says: 'it walks at 2 metres a second' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "(w.on('up') ? 3 : 0) - (w.on('down') ? 3 : 0)", to: "(w.on('up') ? 2 : 0) - (w.on('down') ? 2 : 0)", breaks: 4, says: 'it walks at 2 metres a second' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: 'WALK = 1.5 / 60', to: 'WALK = 2 / 60', breaks: 4, says: 'it walks at 4 metres a second' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'WALK := 3.0', to: 'WALK := 4.0', breaks: 4, says: 'it walks at 4 metres a second' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "(w.on('up') ? 3 : 0) - (w.on('down') ? 3 : 0)", to: "(w.on('up') ? 4 : 0) - (w.on('down') ? 4 : 0)", breaks: 4, says: 'it walks at 4 metres a second' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'player.move_and_slide()', to: 'player.move_and_collide(player.velocity * delta)', breaks: 5, says: 'the player sticks to the walls' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "    if (g.mode === 1 && cx === 7 && cz === 1", to: "    const b = w.read(id('player'), 'blocked'), v = w.get(id('player'), 'vel'); if (b.left || b.right) p.z -= Math.trunc(v.z / 60); if (b.back || b.front) p.x -= Math.trunc(v.x / 60);\n    if (g.mode === 1 && cx === 7 && cz === 1", breaks: 5, says: 'the player sticks to the walls' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: '  if (cx === 7 && cy === 1) g.key = true;\n', to: '', breaks: 6, says: 'the key cannot be taken' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: '\t\thas_key = true\n\t\tkey.visible = false\n', to: '\t\thas_key = true\n', breaks: 6, says: 'the key stays where it was' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "put('badge', g.mode === 1 && g.key === 1)", to: "put('badge', false)", breaks: 6, says: 'nothing shows that the player has the key' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: 'if has_key and door:', to: 'if door:', breaks: 7, says: 'the door opens without the key' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: "if (g.key && w.ids.has('door')", to: "if (w.ids.has('door')", breaks: 7, says: 'the door opens without the key' },
  { game: 'first-person-maze', way: 'web', file: 'maze.js', from: '  if (cx === OUT[0] && cy === OUT[1]) g.over = true;\n', to: '', breaks: 8, says: 'the way out does not end the game' },
  { game: 'first-person-maze', way: 'godot', file: 'main.gd', from: '\thas_key = false\n\tkey.visible = true\n', to: '\tkey.visible = true\n', breaks: 8, says: 'the next game begins with the key' },
  { game: 'first-person-maze', way: 'kiln', file: 'maze.ts', from: 'if (g.key && w.ids.has', to: 'if (g.key > 1 && w.ids.has', breaks: 8, says: 'the key opens nothing' },
  // The checks of the other four that nothing was held against before.
  { game: 'snake', way: 'godot', file: 'main.gd', from: 'Rect2(280, 150, 400, 50)', to: 'Rect2(280, 150, 400, 30)', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'snake', way: 'kiln', file: 'snake.ts', from: "body = ['10,6', '9,6', '8,6']", to: "body = ['10,6', '9,6', '8,6', '7,6']", breaks: 2, says: 'the snake starts with four cells' },
  { game: 'snake', way: 'godot', file: 'main.gd', from: 'if n % 8 == 0', to: 'if n % 9 == 0', breaks: 3, says: 'a cell every 9 steps' },
  { game: 'snake', way: 'kiln', file: 'snake.ts', from: ' && (x !== -g.dx || y !== -g.dy)', to: '', breaks: 4, says: 'the snake can turn back into itself' },
  { game: 'snake', way: 'godot', file: 'main.gd', from: ' or rest.has(head)', to: '', breaks: 7, says: 'the body does not end the game' },
  { game: 'memory-cards', way: 'godot', file: 'main.gd', from: 'draw_rect(Rect2(280, 150, 400, 50), Color("20D0FF"))', to: 'draw_rect(Rect2(280, 150, 400, 30), Color("20D0FF"))', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'memory-cards', way: 'kiln', file: 'memory.kiln', from: 'pos -50 4\n', to: 'pos -50 10\n', breaks: 2, says: 'Play is under the others' },
  { game: 'memory-cards', way: 'godot', file: 'main.gd', from: 'BACK.has_point(e.position)', to: 'false', breaks: 3, says: 'no way back from Help' },
  { game: 'memory-cards', way: 'web', file: 'game.js', from: "localStorage.getItem('large') === '1'", to: "localStorage.getItem('large') !== '0'", breaks: 4, says: 'a new installation deals the large size' },
  { game: 'memory-cards', way: 'kiln', file: 'memory.ts', from: "g.open += ` ${i}`; g.left = 60;", to: "g.open += ` ${i}`; g.left = 10;", breaks: 5, says: 'two that differ turn back at once' },
  { game: 'memory-cards', way: 'godot', file: 'main.gd', from: 'cards.assign(some + some)', to: 'cards.assign(some + some.slice(1) + [some[1]])', breaks: 6, says: 'a colour on one card and one on three' },
  { game: 'memory-cards', way: 'kiln', file: 'memory.ts', from: "if (!g.up.includes('0')) g.left = 60;", to: "if (!g.up.includes('0')) g.left = 1;", breaks: 7, says: 'the end comes at once' },
  { game: 'memory-cards', way: 'web', file: 'deck.js', from: 'large ? 6 : 3', to: 'large ? 5 : 3', breaks: 8, says: 'the large deal has ten cards' },
  { game: 'bowling', way: 'kiln', file: 'bowling.kiln', from: 'box 9 1.1', to: 'box 9 0.6', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'bowling', way: 'godot', file: 'main.gd', from: '\tsecond = false\n\tscore = 0\n', to: '\tsecond = false\n\tscore = 1\n', breaks: 2, says: 'a game starts with a point' },
  { game: 'bowling', way: 'kiln', file: 'bowling.ts', from: "- (w.on('left') ? 1 : 0)", to: '', breaks: 3, says: 'Left does nothing' },
  { game: 'bowling', way: 'godot', file: 'main.gd', from: '\t\t\tp.mass = 1.5\n', to: '\t\t\tp.freeze = true\n', breaks: 4, says: 'no pin falls' },
  { game: 'pinball', way: 'kiln', file: 'pinball.kiln', from: 'box 10 1.25', to: 'box 10 0.75', breaks: 1, says: 'the bar of the title is too low' },
  { game: 'pinball', way: 'godot', file: 'main.gd', from: '\tballs = 3\n', to: '\tballs = 4\n', breaks: 2, says: 'four balls' },
  { game: 'pinball', way: 'kiln', file: 'pinball.ts', from: 'v.y = k.fx(-23)', to: 'v.y = k.fx(-9)', breaks: 3, says: 'the shot is too weak' },
  { game: 'pinball', way: 'godot', file: 'main.gd', from: 'Vector2(-(p.y - HINGE[i].y), p.x - HINGE[i].x) * w)', to: 'Vector2.ZERO)', breaks: 8, says: 'the flippers do not shoot' },
];
export const BROKEN: Broken[] = listOf('broken.json', HERE);
export const refDir = (game: string, way: Way): string => fileURLToPath(new URL(`refs/${game}/${way}`, GAMES));
/** A copy of the right game with the wrong thing in it; `drop` takes it away. */
export function breakIt(b: Broken): { dir: string; drop: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'versus3-broken-')), file = join(dir, b.file);
  cpSync(refDir(b.game, b.way), dir, { recursive: true });
  const text = readFileSync(file, 'utf8');
  if (text.split(b.from).length !== 2) throw new Error(`${b.game} ${b.way}: '${b.from}' is ${text.split(b.from).length - 1} times in ${b.file}`);
  writeFileSync(file, text.replace(b.from, () => b.to));
  return { dir, drop: () => rmSync(dir, { recursive: true, force: true }) };
}
