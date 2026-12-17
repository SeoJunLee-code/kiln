// Menus (src/ui.ts): grids that lay out their cells, wrapped text, focus moved by keys, sliders, text fields
// and scrolling. What changes the game is input and replays; layout and wrapping are drawing, tested as numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { cells, layout, next, sizeOf, wrapText, CW, LH } from '../src/ui.ts';

export const MENU = `entity menu
  pin center
  grid cols=1 gap=0.2 pad=0.3 show=3
  box 6 1
  sprite color=#202430
entity play
  in menu
  box 4 1.2
  sprite color=teal
  label Play
  button play
  focus
entity vol
  in menu
  box 4 1.2
  label Volume_%
  slider max=10 event=vol
entity name
  in menu
  box 4 1.2
  label your_name
  field event=named max=8
entity quit
  in menu
  box 4 1.2
  label Quit
  button quit
entity bar
  pin top
  grid cols=3 gap=0
entity a
  in bar
  box 1 1
  button a
entity b
  in bar
  label wide_text
entity c
  in bar
  box 2 0.5
  button c
entity d
  in bar
  box 1 2
  button d
`;

test('ui: wrapping breaks at spaces and cuts a word longer than a line', () => {
  assert.deepEqual(wrapText('a long line of text that wraps', 8), ['a long', 'line of', 'text', 'that', 'wraps']);
  assert.deepEqual(wrapText('abcdefghij xy', 4), ['abcd', 'efgh', 'ij', 'xy']);
  assert.deepEqual(wrapText('fits', 10), ['fits']);
  assert.deepEqual(wrapText('', 3), ['']);
  // A wrapped label is measured by its lines: the longest one wide, a line height each.
  const w = parseScene('entity t\n  pin center\n  label a_long_line_of_text_that_wraps\n  wrap 2.1\n').world;
  assert.deepEqual(sizeOf(w, w.ids.get('t')!).map((x) => +x.toFixed(3)), [+(7 * CW + 0.4).toFixed(3), +(5 * LH + 0.2).toFixed(3)]);
  // Text twice the size: twice as wide a character and as tall a line, and half as many to a wrapped line.
  const f = parseScene('entity t\n  pin center\n  label a_long_line_of_text_that_wraps\n  wrap 4.2\n  font 0.84\n').world;
  assert.deepEqual(sizeOf(f, f.ids.get('t')!).map((x) => +x.toFixed(2)), [+(7 * CW * 2 + 0.4).toFixed(2), +(5 * LH * 2 + 0.2).toFixed(2)]);
});

test('ui: a grid sizes columns by the widest, rows by the tallest, centres them in its box, and shows `show` rows', () => {
  const w = parseScene(MENU).world, id = (n: string): number => w.ids.get(n)!;
  // The column: four cells 1.2 high, three shown, 0.2 between, 0.3 round; the box is wider, so the column is centred in it.
  const m = cells(w, id('menu'));
  assert.deepEqual([m.size.map((x) => +x.toFixed(3)), m.cols, m.rows, m.top], [[6, 4.6], 1, 4, 0]);
  assert.deepEqual(m.at.map((r) => r.map((x) => +x.toFixed(3))), [[1, 0.3, 4, 1.2], [1, 1.7, 4, 1.2], [1, 3.1, 4, 1.2], []]);
  // Three to a row: column 0 is as wide as a and d, column 1 as the text, row 0 as tall as its tallest (the text: 0.8).
  const b = cells(w, id('bar')), text = 9 * CW + 0.4;
  assert.deepEqual([b.cols, b.rows], [3, 2]);
  assert.deepEqual(b.at.map((r) => r.map((x) => +x.toFixed(3))), [[0.2, 0.2, 1, 1], [1.2, 0.2, text, 1], [1.2 + text, 0.2, 2, 1], [0.2, 1.2, 1, 2]].map((r) => r.map((x) => +x.toFixed(3))));
  // Out of sight: scrolled one row, the first row goes and the last comes.
  w.get(id('menu'), 'grid')!.top = 1;
  assert.deepEqual(cells(w, id('menu')).at.map((r) => r.length), [0, 4, 4, 4]);
  // The layout: grids that are not cells at [0, 0], their cells from there, with their depth; one out of sight has [].
  const l = layout(w);
  assert.deepEqual([l.get(id('menu'))!.map((x) => +x.toFixed(3)), l.get(id('play')), l.get(id('vol'))?.slice(4)], [[0, 0, 6, 4.6, 0, id('menu')], [], [1, id('menu')]]);
  // A grid in a grid: its cells are placed from the outer one, centred in the cell it fills.
  const n = parseScene('entity o\n  pin center\n  grid cols=2 gap=0 pad=0\nentity x\n  in o\n  box 2 2\nentity i\n  in o\n  grid pad=0\nentity y\n  in i\n  box 1 1\n').world;
  assert.deepEqual(layout(n).get(n.ids.get('y')!), [2, 0.5, 1, 1, 2, n.ids.get('o')]);
});

test('ui: focus moves by cells in a grid, to the controls round it at its edge, and round by tab', () => {
  const w = parseScene(`${MENU}entity after\n  pin bottom\n  box 2 1\n  button after\n`).world, id = (n: string): number => w.ids.get(n)!, name = (i?: number): string => (i === undefined ? '-' : w.names[i]!);
  const go = (from: string, ...keys: string[]): string[] => keys.map((k) => name(next(w, id(from), k)));
  assert.deepEqual(go('play', 'down', 'up', 'left', 'right', 'tab'), ['vol', '-', '-', '-', 'vol']);
  // Below the column's last control: the next one in scene order outside it, the bar's first.
  assert.deepEqual(go('quit', 'down', 'up'), ['a', 'name']);
  // In the bar, three to a row: right skips the label, down goes a row, and right at a row's end stays.
  assert.deepEqual(go('a', 'right', 'down', 'up'), ['c', 'd', 'quit']);
  assert.deepEqual(go('c', 'right', 'left', 'down'), ['-', 'a', 'after']);
  // Outside a grid: the control before or after in scene order. Tab goes round; with shift, back.
  assert.deepEqual(go('after', 'up', 'down', 'tab'), ['d', '-', 'play']);
  w.pressed.add('shift');
  assert.deepEqual(go('play', 'tab'), ['after']);
});

const INPUT = `2 down down
3 down up
4 right down
5 right up
6 right down
7 right up
8 down down
9 down up
10 name=Ada_B tap
12 enter down
13 enter up
14 down down
15 down up
16 a down
17 a up
20 vol=7.4 tap
22 tab down
23 tab up
24 menu=0 tap
26 play tap
`;

test('ui: focus, a slider, a field and scrolling are input, and replay to the same hash', () => {
  const r = run(MENU, { input: INPUT, ticks: 30 }), w = r.world, id = (n: string): number => w.ids.get(n)!;
  assert.deepEqual(w.events.map((e) => `${e.tick} ${e.name} ${e.a}`), ['5 vol vol', '7 vol vol', '13 named name', '17 quit quit', '21 vol vol', '27 play play']);
  // Down to the slider, right twice: n 2; down to the field, its text set; enter: its event; down to quit
  // (the column scrolls one row to show it), a presses it; a drag sets 7.4, the nearest step, and takes the
  // focus; tab: the field; the column scrolled back; a tap on play takes the focus.
  assert.deepEqual([w.get(id('vol'), 'slider')!.n, w.get(id('name'), 'field')!.text, w.get(id('menu'), 'grid')!.top, w.query('focus').map((i) => w.names[i])], [7 * 65536, 'Ada_B', 0, ['play']]);
  const at = (t: number) => run(MENU, { input: INPUT, ticks: t }).world;
  assert.equal(at(16).get(id('menu'), 'grid')!.top, 1, 'focus on quit scrolled the column');
  assert.equal(run(MENU, { input: INPUT, ticks: 30 }).hash, r.hash);
  // A field keeps at most max characters, and the slider stays between min and max.
  const more = run(MENU, { input: '1 name=abcdefghijkl tap\n2 vol=99 tap\n', ticks: 4 }).world;
  assert.deepEqual([more.get(id('name'), 'field')!.text, more.get(id('vol'), 'slider')!.n], ['abcdefgh', 10 * 65536]);
  // The slider's label shows its n; expect lines read the state.
  const t = run(`${MENU}expect at 25 vol.slider.n == 7\nexpect at 20 menu.grid.top == 1\nexpect at 25 menu.grid.top == 0\nexpect at 25 name.field.text == Ada_B\n`, { input: INPUT, ticks: 30 });
  assert.ok(t.ok, t.expects.map((e) => `${e.text} ${e.ok} ${e.note ?? ''}`).join('\n'));
  // Without a focus, keys move nothing.
  const none = run(MENU.replace('  focus\n', ''), { input: INPUT.split('10 name')[0], ticks: 30 }).world;
  assert.deepEqual([none.events, none.query('focus')], [[], []]);
  // A field takes the focus when it is set (clicked or typed in), so a menu without one can still be typed into.
  assert.deepEqual(run(MENU.replace('  focus\n', ''), { input: INPUT, ticks: 30 }).world.events.map((e) => e.name), ['named', 'quit', 'vol', 'play']);
});

test('ui: check warns of a menu that does nothing, and a set of what is no control is an error', async () => {
  const warn = (await command('check', { scene: `entity g\n  grid cols=0\nentity a\n  in gg\n  pin center\n  box 1 1\n  focus\nentity b\n  pos 0 0\n  box 1 1\n  slider min=3 max=1\n  focus\nentity c\n  pos 0 0\n  label x\nentity w\n  pos 0 0\n  wrap 3\n` })).text;
  for (const code of ['K360', 'K361', 'K362', 'K363', 'K364']) assert.match(warn, new RegExp(`^W ${code} `, 'm'), code);
  assert.match(warn, /^W K310 scene 'w' has 'wrap' but no 'label'/m);
  assert.match((await command('check', { scene: 'entity m\n  pin top\n  box 4 1\n  meter\n' })).text, /^W K310 scene 'm' has 'meter' but no 'tally'/m);
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-font-'));
  writeFileSync(join(dir, 'f.kiln'), 'entity t\n  pin top\n  label Hi\n  font 0.6 gone.ttf\n');
  assert.match((await command('check', { file: join(dir, 'f.kiln') })).text, /^W K365 \S*f\.kiln font on 't' is 'gone\.ttf', which is not next to the scene/m);
  // A menu written right warns of nothing about it.
  assert.doesNotMatch((await command('check', { scene: `${MENU}expect event play by 60\n` })).text, /^W K3(1|6)\d/m);
  // Setting what has no slider, field or grid stops the run, as a tap on what is no button does.
  const bad = await command('test', { scene: `${MENU}expect event play by 9\n`, input: '3 quit=4 tap\n' });
  assert.match(bad.text, /E K201 input:1 input taps 'quit', which is not an entity with 'button' to set: no 'slider', 'field' or 'grid'/);
});
