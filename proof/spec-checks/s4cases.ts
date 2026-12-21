// Writes the case inputs of S4/ (life.NAME.input). The boards they expect are worked out here from
// the spec's rule, not copied from what the game said: 40 x 30, wrapped, '1' alive. (Random's board is
// the one exception: the spec asks only that it is the same twice, so it is what the first run gave.)
//   node proof/spec-checks/s4cases.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadMods } from '../../src/load.ts';
import { run } from '../../src/run.ts';

const W = 40, H = 30;
type Cells = [number, number][];
const board = (on: Cells): string => { const b = Array<string>(W * H).fill('0'); for (const [x, y] of on) b[((y + H) % H) * W + ((x + W) % W)] = '1'; return b.join(''); };
const next = (b: string): string => [...b].map((c, i) => {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && b[((Math.floor(i / W) + dy + H) % H) * W + ((i % W) + dx + W) % W] === '1') n++;
  return n === 3 || (n === 2 && c === '1') ? '1' : '0';
}).join('');
const after = (b: string, n: number): string => (n ? after(next(b), n - 1) : b);
const at = (x: number, y: number, on: Cells): Cells => on.map(([a, b]) => [a + x, b + y]);
const GLIDER: Cells = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], BLINKER: Cells = [[0, 0], [1, 0], [2, 0]], BLOCK: Cells = [[0, 0], [1, 0], [0, 1], [1, 1]];

const save = (name: string, about: string, lines: string[]): void => writeFileSync(fileURLToPath(new URL(`S4/life.${name}.input`, import.meta.url)), `# ${about} Written by ../s4cases.ts.\n${lines.join('\n')}\n`);
const click = (t: number, x: number, y: number): string[] => [`${t} pointer ${x + 0.5} ${y + 0.5}`, `${t + 2} mouse down`, `${t + 4} mouse up`];
const tap = (t: number, button: string): string => `${t} b_${button} tap`;
const key = (t: number, k: string): string[] => [`${t} ${k} down`, `${t + 2} ${k} up`];
const text = (t: number, what: string, says: string): string => `expect at ${t} ${what}.label.text == ${says}`;
const cells = (t: number, b: string): string => `expect at ${t} game.life.cells == ${b}`;
const alive = (t: number, n: number): string => text(t, 't_alive', `Alive_${n}`), gen = (t: number, n: number): string => text(t, 't_gen', `Generation_${n}`);

const BUTTONS: Record<string, string> = { play: 'Play', step: 'Step', clear: 'Clear', random: 'Random', slower: 'Slower', faster: 'Faster', undo: 'Undo', glider: 'Glider', blinker: 'Blinker', block: 'Block' };
const drag = (t: number, from: number, to: number): string[] => {
  const out = [`${t} pointer ${from + 0.5} 5.5`, `${t + 1} mouse down`], d = Math.sign(to - from);
  for (let i = 1, x = from + d; ; i++, x += d) { out.push(`${t + 1 + i} pointer ${x + 0.5} 5.5`); if (x === to) return [...out, `${t + 3 + i} mouse up`]; }
};
save('hand', 'The start, the pointer, clicks and drags.', [
  '5 pointer 0.5 0.5', '10 pointer 39.5 29.5', '15 pointer 43 1.7', ...click(20, 5, 5), ...click(30, 5, 5), ...drag(40, 10, 19), ...drag(60, 19, 10), '',
  '# check 1', cells(3, board([])), gen(3, 0), alive(3, 0), text(3, 't_speed', 'Speed_5'), ...Object.entries(BUTTONS).map(([n, s]) => text(3, `b_${n}`, s)),
  '# judge 1: the lines between the cells, the two colours of the cells, no error or warning printed', '',
  '# check 2: the button has another colour under the pointer', text(8, 't_cell', 'Cell_0,0'), text(13, 't_cell', 'Cell_39,29'), 'expect at 13 b_play.sprite.color == #33445c', 'expect at 18 b_play.sprite.color == #5a8fd8', 'expect at 22 b_play.sprite.color == #33445c', '',
  '# check 3', cells(26, board([[5, 5]])), alive(26, 1), cells(36, board([])), alive(36, 0), '',
  '# check 4', cells(55, board(at(10, 5, Array.from({ length: 10 }, (_, i): [number, number] => [i, 0])))), alive(55, 10), cells(75, board([])), alive(75, 0)]);

const three = board(at(10, 10, BLINKER));
save('stamp', 'Blinker stamped, stepped twice; one more click flips one cell.', [
  tap(10, 'blinker'), ...click(20, 10, 10), tap(30, 'step'), tap(40, 'step'), ...click(50, 30, 20), '',
  '# check 5: marked (another colour), three cells from where it was clicked, the mark goes, the next click is one cell',
  'expect at 9 b_blinker.sprite.color == #33445c', 'expect at 15 b_blinker.sprite.color == #e0a020', cells(26, three), 'expect at 26 b_blinker.sprite.color == #33445c', cells(56, board([...at(10, 10, BLINKER), [30, 20]])), '',
  '# check 6', cells(35, next(three)), gen(35, 1), cells(45, three), gen(45, 2)]);

save('stable', 'A Block stops by itself.', [
  ...click(5, 3, 3), tap(10, 'clear'), tap(12, 'block'), ...click(20, 10, 10), tap(30, 'play'), '',
  '# check 7', cells(27, board(at(10, 10, BLOCK))), alive(27, 4), text(28, 'b_play', 'Play'), text(35, 'b_play', 'Pause'), 'expect at 35 t_stable.label.text != Stable',
  text(90, 't_stable', 'Stable'), text(90, 'b_play', 'Play'), gen(90, 1), gen(150, 1), cells(150, board(at(10, 10, BLOCK)))]);

const g0 = board(at(36, 26, GLIDER));
save('glider', 'A Glider near the bottom right corner at 30 a second (one generation every two ticks); then Pause.', [
  tap(5, 'clear'), tap(7, 'faster'), tap(9, 'faster'), tap(11, 'glider'), ...click(20, 36, 26), tap(30, 'play'), tap(70, 'step'), tap(110, 'play'), '',
  '# check 8: down and right, out at the bottom right, in at the top left',
  cells(27, g0), ...[4, 8, 12, 20, 30].flatMap((n) => [gen(31 + 2 * n, n), cells(31 + 2 * n, after(g0, n)), alive(31 + 2 * n, 5)]), '',
  '# check 9: Step does nothing while it runs, Pause stops the count',
  text(29, 'b_play', 'Play'), text(60, 'b_play', 'Pause'), gen(69, 19), gen(71, 20), gen(73, 21), gen(115, 40), gen(200, 40), text(200, 'b_play', 'Play')]);

const speeds = [1, 2, 5, 10, 30];
// A tap at tick t is heard at t + 1 and changes what tick t + 2 does. Generations by tick T, 120 ticks at each speed.
const gens = (T: number): number => { let sum = 0; for (let n = 32; n <= T; n++) sum += speeds[Math.floor((n - 32) / 120)]; return Math.floor(sum / 60); };
save('speed', 'Slower to the end, then Faster to the end, a second of generations at each speed.', [
  tap(5, 'glider'), ...click(8, 10, 10), tap(20, 'slower'), tap(22, 'slower'), tap(24, 'slower'), tap(30, 'play'),
  ...[0, 1, 2, 3, 4].flatMap((i) => (i ? [tap(30 + 120 * i, 'faster')] : [])), tap(645, 'faster'), '',
  '# check 10', text(18, 't_speed', 'Speed_5'), text(22, 't_speed', 'Speed_2'), text(24, 't_speed', 'Speed_1'), text(28, 't_speed', 'Speed_1'),
  ...speeds.map((s, i) => text(140 + 120 * i, 't_speed', `Speed_${s}`)), ...speeds.flatMap((_, i) => [91, 151].map((t) => gen(t + 120 * i, gens(t + 120 * i)))), text(700, 't_speed', 'Speed_30')]);

const life = fileURLToPath(new URL('S4/life.kiln', import.meta.url)), scene = readFileSync(life, 'utf8');
const first = run(scene, { input: '10 b_random tap\n', ticks: 15, file: life, mods: await loadMods(scene, life) }).world;
const random = first.get(first.ids.get('game')!, 'life')!.cells as string, count = [...random].filter((c) => c === '1').length;
if (count < 300 || count > 500) throw new Error(`Random gave ${count} alive, not 300 to 500`);
for (const n of ['once', 'again']) save(`random-${n}`, 'Random, the first thing after a start; its twin starts the program again and must get the same board.', [tap(10, 'random'), '', '# check 11', alive(15, count), cells(15, random)]);

const flips: Cells = [[3, 3], [6, 4], [9, 5]];
const undo = (go: (t: number, b: string) => string[]): string[] => [...flips.flatMap(([x, y], i) => click(5 + 8 * i, x, y)), ...go(30, 'clear'), ...[40, 50, 60, 70].flatMap((t) => go(t, 'undo')), ''];
const undone = [cells(28, board(flips)), cells(35, board([])), cells(45, board(flips)), cells(55, board(flips.slice(0, 2))), cells(65, board(flips.slice(0, 1))), cells(75, board([]))];
save('undo', 'Three flips, Clear, four times Undo.', [...undo((t, b) => [tap(t, b)]), '# check 12', ...undone]);
save('escape', 'Glider, Escape, a click on the board.', [tap(10, 'glider'), ...key(15, 'escape'), ...click(20, 10, 10), '', '# check 13', 'expect at 13 b_glider.sprite.color == #e0a020', 'expect at 19 b_glider.sprite.color == #33445c', cells(27, board([[10, 10]])), alive(27, 1)]);

// Check 14: 6, 7 and 12 again with the keys. The stamps are clicked: no key selects one.
save('keys-step', 'Check 6 by the keys.', [tap(10, 'blinker'), ...click(20, 10, 10), ...key(30, 'n'), ...key(40, 'n'), '', '# check 14', cells(35, next(three)), gen(35, 1), cells(45, three), gen(45, 2)]);
save('keys-stable', 'Check 7 by the keys, the speed by plus and minus, Random by R.', [
  ...key(5, 'r'), ...key(10, 'c'), tap(14, 'block'), ...click(20, 10, 10), ...key(26, 'plus'), ...key(30, 'minus'), ...key(34, 'space'), '',
  '# check 14', 'expect at 8 t_alive.label.text != Alive_0', cells(13, board([])), text(28, 't_speed', 'Speed_10'), text(32, 't_speed', 'Speed_5'), text(37, 'b_play', 'Pause'), text(90, 't_stable', 'Stable'), text(90, 'b_play', 'Play'), alive(90, 4)]);
save('keys-undo', 'Check 12 by the keys.', [...undo((t, b) => key(t, b === 'clear' ? 'c' : 'z')), '# check 14', ...undone]);
