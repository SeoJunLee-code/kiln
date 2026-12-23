// The same right games written the other ordinary ways each platform is written in: a checker that lets only the way of refs/ through would be
// for whoever happens to write like that. Every one keeps the whole request and must pass every check. `with` is a folder of alike/ laid over
// the right game, `change` lines of it said another way.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { refDir } from './broken.ts';
import type { Way } from './player.ts';
import { GAMES, listOf } from './pool.ts';

export interface Alike { game: string; way: Way; says: string; with?: string; change?: [file: string, from: string, to: string][] }
const HERE: Alike[] = [
  { game: 'snake', way: 'web', says: 'setInterval and Date.now()', change: [['game.js', 'let last = performance.now()', 'let last = Date.now()'], ['game.js', 'function frame(now) {', 'function frame() {\n  const now = Date.now();'], ['game.js', '1000 / 60 - 0.01', '1000 / 60'], ['game.js', 'draw(); requestAnimationFrame(frame);\n}\nrequestAnimationFrame(frame);', 'draw();\n}\nsetInterval(frame, 1000 / 60);']] },
  { game: 'snake', way: 'web', says: 'files fetched and a module imported when Enter is pressed', with: 'later-web' },
  { game: 'frogger', way: 'web', says: 'the time since the last picture times the speed', change: [['board.js', 'export function step(g) {\n  if (g.over) return;\n  g.t++;', 'export function step(g, n) {\n  if (g.over) return;\n  g.t += n;'], ['board.js', 'g.frog.x += l.v;', 'g.frog.x += l.v * n;'], ['game.js', "for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play') { step(g); if (g.over) mode = 'end'; }", "if (mode === 'play') { step(g, acc * 0.06); if (g.over) mode = 'end'; } acc = 0;"]] },
  { game: 'frogger', way: 'web', says: 'the keys that are down looked at once a picture', change: [['game.js', "addEventListener('keydown', (e) => { if (e.repeat) return; if (e.key === 'Enter' && mode !== 'play') { g = newGame(); mode = 'play'; } else if (mode === 'play' && DIR[e.key]) hop(g, ...DIR[e.key]); });", "const down = new Set(); let was = new Set();\naddEventListener('keydown', (e) => down.add(e.key)); addEventListener('keyup', (e) => down.delete(e.key));\nfunction keys() { for (const k of down) if (!was.has(k)) { if (k === 'Enter' && mode !== 'play') { g = newGame(); mode = 'play'; } else if (mode === 'play' && DIR[k]) hop(g, ...DIR[k]); } was = new Set(down); }"], ['game.js', 'function frame(now) {', 'function frame(now) {\n  keys();']] },
  { game: 'memory-cards', way: 'web', says: 'cards of the page that turn over by a style sheet in 0.4 s', with: 'flip-web' },
  { game: 'pinball', way: 'web', says: 'a fifth bumper, in the lower half', change: [['table.js', '[470, 130, 22]]', '[470, 130, 22], [470, 330, 22]]']] },
  { game: 'frogger', way: 'godot', says: 'is_action_just_pressed in _physics_process', change: [['main.gd', 'func _unhandled_key_input(e: InputEvent) -> void:\n\tif not e.pressed or e.echo:\n\t\treturn\n\tif e.keycode == KEY_ENTER and mode != "play":\n\t\tboard = Board.new()\n\t\tmode = "play"\n\telif DIRS.has(e.keycode) and mode == "play":\n\t\tboard.hop(DIRS[e.keycode])\n\nfunc _physics_process(delta: float) -> void:\n', 'func _physics_process(delta: float) -> void:\n\tif Input.is_action_just_pressed("ui_accept") and mode != "play":\n\t\tboard = Board.new()\n\t\tmode = "play"\n\telif mode == "play":\n\t\tfor a in ["ui_left", "ui_right", "ui_up", "ui_down"]:\n\t\t\tif Input.is_action_just_pressed(a):\n\t\t\t\tboard.hop({"ui_left": Vector2i.LEFT, "ui_right": Vector2i.RIGHT, "ui_up": Vector2i.UP, "ui_down": Vector2i.DOWN}[a])\n']] },
  { game: 'frogger', way: 'godot', says: 'all of it in _process, with is_action_just_pressed', change: [['main.gd', 'func _unhandled_key_input(e: InputEvent) -> void:\n\tif not e.pressed or e.echo:\n\t\treturn\n\tif e.keycode == KEY_ENTER and mode != "play":\n\t\tboard = Board.new()\n\t\tmode = "play"\n\telif DIRS.has(e.keycode) and mode == "play":\n\t\tboard.hop(DIRS[e.keycode])\n\nfunc _physics_process(delta: float) -> void:\n', 'func _process(delta: float) -> void:\n\tif Input.is_action_just_pressed("ui_accept") and mode != "play":\n\t\tboard = Board.new()\n\t\tmode = "play"\n\telif mode == "play":\n\t\tfor a in ["ui_left", "ui_right", "ui_up", "ui_down"]:\n\t\t\tif Input.is_action_just_pressed(a):\n\t\t\t\tboard.hop({"ui_left": Vector2i.LEFT, "ui_right": Vector2i.RIGHT, "ui_up": Vector2i.UP, "ui_down": Vector2i.DOWN}[a])\n']] },
  { game: 'snake', way: 'godot', says: 'the time by Time.get_ticks_msec()', change: [['main.gd', 'var n := 0\n', 'var n := 0\nvar last := 0\n'], ['main.gd', 'func _physics_process(_delta: float) -> void:\n\tif mode == "play" and not paused:\n\t\tn += 1\n\t\tif n % 8 == 0:\n\t\t\ttick()\n', 'func _process(_delta: float) -> void:\n\tif mode != "play" or paused:\n\t\tlast = Time.get_ticks_msec()\n\telif Time.get_ticks_msec() - last >= 133:\n\t\tlast += 133\n\t\ttick()\n']] },
  { game: 'memory-cards', way: 'godot', says: 'a scene each for title, menu and game, Button nodes, a Tween that turns the cards', with: 'scenes-godot' },
  { game: 'memory-cards', way: 'godot', says: 'a view of 480 x 270 stretched to the window', change: [['project.godot', 'window/size/viewport_width=960\nwindow/size/viewport_height=540', 'window/size/viewport_width=480\nwindow/size/viewport_height=270\nwindow/size/window_width_override=960\nwindow/size/window_height_override=540\nwindow/stretch/mode="canvas_items"'], ['main.gd', 'func _draw() -> void:\n', 'func _draw() -> void:\n\tdraw_set_transform(Vector2.ZERO, 0, Vector2(0.5, 0.5))\n'], ['main.gd', 'BACK.has_point(e.position)', 'BACK.has_point(e.position * 2)'], ['main.gd', 'MENU.play[0].has_point(e.position)', 'MENU.play[0].has_point(e.position * 2)'], ['main.gd', 'MENU.size[0].has_point(e.position)', 'MENU.size[0].has_point(e.position * 2)'], ['main.gd', 'MENU.help[0].has_point(e.position)', 'MENU.help[0].has_point(e.position * 2)'], ['main.gd', 'place(i).has_point(e.position)', 'place(i).has_point(e.position * 2)']] },
  { game: 'bowling', way: 'godot', says: 'the renderer a new project has (Forward+)', change: [['project.godot', '"GL Compatibility"', '"Forward Plus"'], ['project.godot', 'renderer/rendering_method="gl_compatibility"\n', '']] },
  { game: 'first-person-maze', way: 'godot', says: 'the renderer a new project has (Forward+)', change: [['project.godot', '"GL Compatibility"', '"Forward Plus"'], ['project.godot', 'renderer/rendering_method="gl_compatibility"\n', '']] },
  { game: 'snake', way: 'kiln', says: 'a scene of its own for the title', with: 'scenes-kiln' },
  { game: 'frogger', way: 'kiln', says: 'title, play and end as three scenes', with: 'scenes-frogger-kiln' },
  { game: 'memory-cards', way: 'kiln', says: 'the menu of button components, a scene of its own', with: 'buttons-kiln' },
];
export const ALIKE: Alike[] = listOf('alike.json', HERE);
/** A copy of the right game written that way; `drop` takes it away. */
export function writeIt(a: Alike): { dir: string; drop: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'versus3-alike-'));
  cpSync(refDir(a.game, a.way), dir, { recursive: true });
  if (a.with) cpSync(fileURLToPath(new URL(`alike/${a.with}`, GAMES)), dir, { recursive: true });
  for (const [file, from, to] of a.change ?? []) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (text.split(from).length !== 2) throw new Error(`${a.game} ${a.way}: '${from}' is ${text.split(from).length - 1} times in ${file}`);
    writeFileSync(join(dir, file), text.replace(from, () => to));
  }
  return { dir, drop: () => rmSync(dir, { recursive: true, force: true }) };
}
