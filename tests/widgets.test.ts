// Widgets (src/widgets.ts, and the caret of a field in src/ui.ts): a field's caret and selection, tabs and their pages,
// lists, pop-ups and trees, tweens, nine-slice images and rich text. What changes the game is input and the step, and
// replays to the same hash; drawing is tested as numbers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { usedParts } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { run } from '../src/run.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { layout, next, sizeOf, span, CW } from '../src/ui.ts';
import { ease, hid, nine, rows, runs } from '../src/widgets.ts';

const keys = (from: number, ...ks: string[]): string => ks.map((k, i) => (k.includes('=') || !/^[a-z]+$/.test(k) ? `${from + 2 * i} ${k} tap\n` : `${from + 2 * i} ${k} down\n${from + 2 * i + 1} ${k} up\n`)).join('');

test('widgets: a field types at its caret, moves it with left and right, and selects with shift', () => {
  const S = 'entity f\n  pin center\n  box 4 1\n  field event=go max=8\n  focus\n';
  const input = `1 f=abcd tap\n${keys(2, 'left', 'left')}6 f=abXcd tap\n7 shift down\n${keys(8, 'left', 'left')}12 shift up\n13 f=aYcd tap\n14 f=aYd tap\n${keys(15, 'right')}17 f=aY tap\n`;
  const at = (t: number) => { const w = run(S, { input, ticks: t }).world, f = w.get(w.ids.get('f')!, 'field')!; return [f.text, f.at, f.sel]; };
  // Typed at the end; two to the left; X goes in between b and c, the caret after it.
  assert.deepEqual([at(2), at(6), at(7)], [['abcd', 4, -1], ['abcd', 2, -1], ['abXcd', 3, -1]]);
  // Shift held: the caret goes two to the left and the selection from where it was; what is typed takes the selection.
  assert.deepEqual([at(12), at(14)], [['abXcd', 1, 3], ['aYcd', 2, -1]]);
  // A delete takes the character after the caret; a backspace the one before, and the caret goes with it.
  assert.deepEqual([at(15), at(18)], [['aYd', 2, -1], ['aY', 2, -1]]);
  assert.deepEqual(span({ at: 1, sel: 3 }, 5), [1, 3, 1]);
  // Without shift, left or right drops the selection at its side.
  const drop = run(S, { input: `1 f=abcd tap\n2 shift down\n${keys(3, 'left', 'left')}7 shift up\n${keys(8, 'right')}`, ticks: 12 }).world;
  assert.deepEqual([drop.get(drop.ids.get('f')!, 'field')!.at, drop.get(drop.ids.get('f')!, 'field')!.sel], [4, -1]);
  assert.equal(run(S, { input, ticks: 20 }).hash, run(S, { input, ticks: 20 }).hash);
});

test('widgets: NAME@N puts a field\'s caret (a click, Home, End), with shift it selects; a paste is typing; lines=N types new lines', async () => {
  const S = 'entity f\n  pin center\n  box 4 1\n  field event=go max=12 edit=1\n  focus\n';
  // A click at 2; shift+End selects to the end; Home drops it; a paste of XY at the start; at 3, shift+5 selects bc, a paste of Z takes it.
  const input = '1 f=abcdef tap\n2 f@2 tap\n3 shift down\n3 f@6 tap\n4 shift up\n5 f@0 tap\n6 f=XYabcdef tap\n7 f@3 tap\n8 shift down\n8 f@5 tap\n9 shift up\n10 f=XYaZdef tap\n11 f@99 tap\n';
  const at = (t: number) => { const w = run(S, { input, ticks: t }).world, f = w.get(w.ids.get('f')!, 'field')!; return [f.text, f.at, f.sel]; };
  assert.deepEqual([3, 4, 6, 7, 9, 11, 12].map(at), [['abcdef', 2, -1], ['abcdef', 6, 2], ['abcdef', 0, -1], ['XYabcdef', 2, -1], ['XYabcdef', 5, 3], ['XYaZdef', 4, -1], ['XYaZdef', 7, -1]]);
  assert.equal(run(S, { input, ticks: 12 }).hash, run(S, { input, ticks: 12 }).hash);
  // A place on something that is not there, or on a field without edit, is an error.
  assert.throws(() => run(S, { input: '1 g@1 tap\n', ticks: 3 }), /K201 input:1 input places a caret in 'g'/);
  assert.throws(() => run(S.replace(' edit=1', ''), { input: '1 f=ab tap\n2 f@1 tap\n', ticks: 3 }), /K201 input:2 input places a caret in 'f', which is not a field with edit=1/);
  // lines=3: | is a new line. Enter emits nothing; at 4 (after c) a new line typed; up from the second line goes to the first (the player's f@1).
  const M = 'entity f\n  pin center\n  box 6 2\n  field event=go max=40 lines=3\n  focus\n';
  const mi = `1 f=ab|cdef tap\n${keys(2, 'enter')}4 f@4 tap\n5 f=ab|c|def tap\n6 f@1 tap\n`;
  const m = (t: number) => { const r = run(M, { input: mi, ticks: t }), f = r.world.get(r.world.ids.get('f')!, 'field')!; return [f.text, f.at, r.world.events.length]; };
  assert.deepEqual([2, 4, 5, 6, 7].map(m), [['ab|cdef', 7, 0], ['ab|cdef', 7, 0], ['ab|cdef', 4, 0], ['ab|c|def', 5, 0], ['ab|c|def', 1, 0]]);
  // The rows of a field: start and end (before its |) each; a one-line field has one, | and all.
  const { rows } = await import('../src/ui.ts'), w0 = run(M, { ticks: 1 }).world, f0 = w0.ids.get('f')!;
  assert.deepEqual([rows(w0, f0, { lines: 3 }, 'ab|c|def'), rows(w0, f0, { lines: 3 }, '|ab'), rows(w0, f0, { lines: 1 }, 'ab|c')], [[[0, 2], [3, 4], [5, 8]], [[0, 0], [1, 3]], [[0, 4]]]);
  assert.equal(run(M, { input: mi, ticks: 8 }).hash, run(M, { input: mi, ticks: 8 }).hash);
});

test('widgets: wrap=1 breaks a field\'s long lines at its box; NAME^N scrolls its rows, the caret kept in sight; NAME@A-N selects (a drag)', async () => {
  const { rows, rowOf } = await import('../src/ui.ts');
  // A box 4 wide holds (4 - 0.4) / 0.26 = 13 characters a row: broken after the last space that fits, or where a word fills the row.
  const W = 'entity f\n  pin center\n  box 4 2\n  field max=80 lines=2 wrap=1\n  focus\n', w = run(W, { ticks: 1 }).world, f = w.ids.get('f')!, fd = w.get(f, 'field')!;
  assert.deepEqual(rows(w, f, fd, 'aaaa_bbbb_cccc_dddd|x'), [[0, 10], [10, 19], [20, 21]]);
  assert.deepEqual(rows(w, f, fd, 'abcdefghijklmnopq'), [[0, 13], [13, 17]]);
  assert.deepEqual(rows(w, f, { lines: 2 }, 'aaaa_bbbb_cccc_dddd|x'), [[0, 19], [20, 21]]);
  // The caret where a row wraps is at the start of the next.
  assert.deepEqual([0, 9, 10, 19, 20].map((c) => rowOf(rows(w, f, fd, 'aaaa_bbbb_cccc_dddd|x'), c)), [0, 0, 1, 1, 2]);
  // Typed to the end: five rows, two shown, the last two (top 3). ^0 scrolls to the first, the caret stays; ^9 is kept within (3);
  // a place at 0 brings its row back in sight; @2-6 selects 2 to 6, @6-6 none; right moves the caret, its row kept in sight.
  const text = 'aaaa_bbbb_cccc_dddd|x|y|z', input = `1 f=${text} tap\n2 f^0 tap\n3 f^9 tap\n4 f@0 tap\n5 f@2-6 tap\n6 f@6-6 tap\n7 f@19 tap\n8 right down\n9 right up\n`;
  const at = (t: number) => { const v = run(W, { input, ticks: t }).world.get(f, 'field')!; return [v.at, v.sel, v.top]; };
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9].map(at), [[25, -1, 3], [25, -1, 0], [25, -1, 3], [0, -1, 0], [6, 2, 0], [6, -1, 0], [19, -1, 0], [20, -1, 1]]);
  assert.equal(run(W, { input, ticks: 10 }).hash, run(W, { input, ticks: 10 }).hash);
  assert.notEqual(run(W, { input, ticks: 3 }).hash, run(W, { input: `1 f=${text} tap\n`, ticks: 3 }).hash, 'a scroll is state');
  // ^N, like @N, only on a field with edit or lines.
  assert.throws(() => run(W.replace(' lines=2 wrap=1', ''), { input: '1 f^1 tap\n', ticks: 3 }), /K201 input:1 input places a caret in 'f'/);
});

test('widgets: tabs show one page at a time, with what is in it; left right and taps change it', () => {
  const S = `entity t
  pin top
  box 6 1
  tabs event=tab
  focus
entity a
  pin center
  grid
  page t Sound
entity vol
  in a
  box 3 1
  slider
entity b
  pin center
  grid
  page t Video
entity full
  in b
  box 3 1
  button full
`;
  const w = parseScene(S).world, id = (n: string): number => w.ids.get(n)!;
  assert.deepEqual(['a', 'vol', 'b', 'full'].map((n) => hid(w, id(n))), [false, false, true, true]);
  // The page not shown, and what is in it, are out of the layout; the focus skips them.
  const l = layout(w);
  assert.deepEqual([l.get(id('b')), l.get(id('full')), l.get(id('vol'))!.length], [[], [], 6]);
  assert.deepEqual([next(w, id('t'), 'tab'), next(w, id('vol'), 'tab')].map((i) => w.names[i!]), ['vol', 't']);
  const r = run(S, { input: `${keys(1, 'right', 'right', 'left')}9 t=1 tap\n`, ticks: 12 });
  assert.deepEqual(r.world.events.map((e) => `${e.tick} ${e.name} ${e.b}`), ['2 tab Video', '6 tab Sound', '10 tab Video']);
  const ok = run(`${S}  label %\nexpect at 3 t.tabs.n == 1\nexpect at 7 t.tabs.n == 0\n`, { input: keys(1, 'right', 'right', 'left'), ticks: 8 });
  assert.ok(ok.ok, ok.expects.map((e) => `${e.text} ${e.ok} ${e.note ?? ''}`).join('\n'));
});

test('widgets: a list picks with up and down, a tree opens and shuts, a pop-up opens and picks', () => {
  const S = `entity l
  pin center
  box 4 3
  list items=Fruit|-Apple|-Pear|Veg|-Leek event=pick show=2
  focus
entity p
  pin top
  box 4 1
  list items=Easy|Hard|Mad pop=1 event=level
  label %
`;
  const sw = parseScene(S).world, all = rows(sw.get(sw.ids.get('l')!, 'list')!);
  assert.deepEqual(all.map((x) => `${x.d}${x.s}`), ['0Fruit', '1Apple', '1Pear', '0Veg', '1Leek']);
  assert.deepEqual(rows({ items: 'a|-b|--c|d', shut: '1' }).map((x) => x.s), ['a', 'b', 'd']);
  // Down twice: Pear, the rows scroll to show it; left from a leaf goes up to its branch, left again shuts it,
  // down: Veg (Fruit's children are hidden), right on Veg: nothing to open (it is open), a tap opens Fruit again.
  const input = `${keys(1, 'down', 'down', 'left', 'left', 'down')}11 l=~0 tap\n12 l=4 tap\n`;
  const at = (t: number) => { const w = run(S, { input, ticks: t }).world, l = w.get(w.ids.get('l')!, 'list')!; return [l.n, l.top, l.shut]; };
  assert.deepEqual([at(4), at(6), at(8), at(10), at(12), at(13)], [[2, 1, ''], [0, 0, ''], [0, 0, '0'], [3, 0, '0'], [3, 0, ''], [4, 3, '']]);
  const r = run(S, { input: `${input}14 p tap\n${keys(15, 'down', 'down', 'down', 'enter')}24 p tap\n25 p=0 tap\n`, ticks: 30 });
  assert.deepEqual(r.world.events.map((e) => `${e.tick} ${e.name} ${e.b}`), ['2 pick Apple', '4 pick Pear', '6 pick Fruit', '10 pick Veg', '13 pick Leek', '16 level Hard', '18 level Mad', '26 level Easy']);
  // The pop-up: a tap opens it, it takes the keys (down past its end stays), enter shuts it; a tap of an item picks it and shuts it.
  const pop = (t: number) => { const w = run(S, { input: `${input}14 p tap\n${keys(15, 'down', 'down', 'down', 'enter')}24 p tap\n25 p=0 tap\n`, ticks: t }).world, l = w.get(w.ids.get('p')!, 'list')!; return [l.n, l.open]; };
  assert.deepEqual([pop(15), pop(20), pop(22), pop(25), pop(27)], [[0, 1], [2, 1], [2, 0], [2, 1], [0, 0]]);
  const shown = run(`${S}expect at 22 p.list.n == 2\n`, { input: `${input}14 p tap\n${keys(15, 'down', 'down', 'down')}`, ticks: 23 });
  assert.ok(shown.ok);
});

test('widgets: a tween eases in whole numbers, waits for its event, goes back and forth, and says when it ends', () => {
  assert.deepEqual([ease('in', 'quad', ONE / 2), ease('out', 'quad', ONE / 2), ease('inout', 'quad', ONE / 2), ease('inout', 'quad', ONE / 4), ease('linear', 'quad', 12345)], [16384, 49152, 32768, 8192, 12345]);
  assert.deepEqual([ease('in', 'cubic', ONE / 2), ease('in', 'back', ONE / 4) < 0, ease('out', 'back', (3 * ONE) / 4) > ONE, ease('in', 'back', ONE)], [8192, true, true, ONE]);
  const S = `entity m
  pos 0 0
  box 1 1
  tween pos.x 6 1 in curve=linear event=there
entity n
  pos 0 0
  box 1 1
  tally hit
  tween tally.n 10 0.5 out on=go loop=1 event=back
entity b
  pin top
  box 1 1
  button go
`;
  const at = (t: number, input = '') => { const w = run(S, { input, ticks: t }).world, g = (n: string, c: string, f: string) => w.get(w.ids.get(n)!, c)![f]; return [g('m', 'pos', 'x') / ONE, g('n', 'tally', 'n'), g('n', 'tween', 't')]; };
  // Linear: half way at half the time, there at the end and no further.
  assert.deepEqual([at(30)[0], at(60)[0], at(90)[0]], [3, 6, 6]);
  // The tally waits for go; out on a quad is 3/4 of the way at half its time (rounded to a whole), then it comes back.
  assert.deepEqual([at(20)[1], at(20)[2]], [0, -1]);
  // Go at tick 2: a tick on, n is a tick's way along and t 1; at 17 out is well past half; there at 31, and back, eased
  // the same way, by 61, where it stays.
  assert.deepEqual(at(2, '1 b tap\n').slice(1), [1, 1]);
  assert.deepEqual([17, 31, 47, 61, 90].map((t) => at(t, '1 b tap\n')[1]), [8, 10, 2, 0, 0]);
  // Each end emits back; go again at 71 starts it again (its loop is spent: one way only).
  const r = run(S, { input: '1 b tap\n70 b tap\n', ticks: 120 });
  assert.deepEqual(r.world.events.filter((e) => e.name !== 'go').map((e) => `${e.tick} ${e.name}`), ['31 back', '60 there', '61 back', '100 back']);
  assert.equal(r.hash, run(S, { input: '1 b tap\n70 b tap\n', ticks: 120 }).hash);
});

test('widgets: a tween (and a chain) hears its event from a script system before the tick as from one after it', async () => {
  const { step } = await import('../src/sim.ts');
  // In the step from tick 9 to 10 the pre system emits before the tick is counted on (its event says 9), the post one
  // after (10). Either way the tween starts in that step, as a `when` would: a tick's way along at 10, there at 39.
  const S = 'entity m\n  pos 0 0\n  box 1 1\n  tween pos.x 6 0.5 linear on=go event=there\n';
  for (const when of ['pre', 'post'] as const) for (const scene of [S, `${S}  tween pos.y 2 0.5 linear\n`]) {
    const w = parseScene(scene).world, xs: number[] = [];
    w[when].push((v) => { if (v.tick === (when === 'pre' ? 9 : 10)) v.emit('go'); });
    while (w.tick < 50) { step(w); xs.push(w.get(w.ids.get('m')!, 'pos')!.x); }
    assert.deepEqual([xs[8], xs[9], xs[24], xs[38], xs[39]].map((x) => Math.round((x * 10) / ONE) / 10), [0, 0.2, 3.2, 6, 6], `${when} ${scene.length}`);
    assert.deepEqual(w.events.filter((e) => e.name === 'there').map((e) => e.tick), [39]);
  }
});

test('widgets: tween lines chain, one after another or with=1 along with the one before, loop all again, and replay', async () => {
  const S = `entity m
  pos 0 0
  box 1 1
  tween pos.x 2 0.5 linear on=go loop=1 event=a
  tween pos.y 2 0.5 linear event=b
  tween pos.x 0 0.25 linear with=1 event=c
entity b
  pin top
  box 1 1
  button go
`;
  const at = (t: number) => { const p = run(S, { input: '5 b tap\n', ticks: t }).world, q = p.get(p.ids.get('m')!, 'pos')!; return [q.x / ONE, q.y / ONE]; };
  // Nothing before go (tick 6); the first line by 35; then the next two at once, the shorter ending first (x back at 0
  // by 50, y half way); then all again from 66.
  assert.deepEqual([at(5), at(20), at(35), at(50), at(65), at(80), at(95), at(125)], [[0, 0], [1, 0], [2, 0], [0, 1], [0, 2], [1, 2], [2, 2], [0, 2]]);
  const r = run(S, { input: '5 b tap\n', ticks: 200 });
  assert.deepEqual(r.world.events.filter((e) => e.name !== 'go').map((e) => `${e.tick} ${e.name}`), ['35 a', '50 c', '65 b', '95 a', '110 c', '125 b']);
  // The chain is state: saved half way, the rest runs from it to the same hash; a single tween saves as it did.
  const half = run(S, { input: '5 b tap\n', ticks: 55 }).world;
  assert.match(serialize(half), /^ {2}tween pos\.x 2 0\.5 linear quad 0 go 1 a 30 0 0 pos\.y:2:0\.5:linear:quad:0::0:b:20:0:0\|pos\.x:0:0\.25:linear:quad:0::0:c:15:2:1$/m);
  assert.equal(run(serialize(half), { ticks: 145 }).hash, r.hash);
  // Without with=1 and a second line, nothing of the chain: no `more`, no `with`.
  assert.match(serialize(run('entity m\n  pos 0 0\n  box 1 1\n  tween pos.x 2\n', { ticks: 70 }).world), /^ {2}tween pos\.x 2 1 inout quad 0 t=60$/m);
  // A line after the first whose field is not there warns as the first does.
  const warn = (await command('check', { scene: 'entity m\n  pos 0 0\n  box 1 1\n  tween pos.x 2\n  tween vel.y 3\n' })).text;
  assert.match(warn, /^W K366 scene tween on 'm' moves 'vel\.y'/m);
  assert.deepEqual([usedParts('a.kiln', 'entity a\n  tween pos.x 1\n  tween pos.y 1\n'), usedParts('a.kiln', 'entity a\n  tween pos.x 1\nentity b\n  tween pos.y 1\n')], [['widgets', 'chain', 'ui', 'hover'], ['widgets', 'ui', 'hover']]);
});

test('widgets: nine-slice keeps the corners and stretches the rest; rich text is runs, measured without its tags', () => {
  const q = nine(30, 30, [10, 10, 10, 10], 0, 0, 100, 50);
  assert.equal(q.length, 9);
  assert.deepEqual([q[0], q[4], q[8]], [[0, 0, 10, 10, 0, 0, 10, 10], [10, 10, 10, 10, 10, 10, 80, 30], [20, 20, 10, 10, 90, 40, 10, 10]]);
  // A box smaller than the corners: they shrink to fit; a margin of 0 leaves no piece.
  assert.deepEqual(nine(30, 30, [10, 10, 10, 10], 0, 0, 10, 10)[0], [0, 0, 10, 10, 0, 0, 5, 5]);
  assert.equal(nine(30, 30, [0, 10, 10, 10], 0, 0, 100, 50).length, 6);
  assert.deepEqual(runs('a [b]b [i]c[/i][/b] [color=red]d [url=go home]e[/url][/color]').map((r) => [r.s, +r.b, +r.i, r.color, r.url]),
    [['a ', 0, 0, '', ''], ['b ', 1, 0, '', ''], ['c', 1, 1, '', ''], [' ', 0, 0, '', ''], ['d ', 0, 0, 'red', ''], ['e', 0, 0, 'red', 'go_home']]);
  const w = parseScene('entity t\n  pin center\n  label [b]Hi[/b]_[url=x]there[/url]\n  rich\n').world;
  assert.equal(sizeOf(w, w.ids.get('t')!)[0].toFixed(3), (8 * CW + 0.4).toFixed(3));
  const r = run(`${'entity t\n  pin center\n  label [url=more]more[/url]\n  rich event=link\n'}expect event link by 5\n`, { input: '2 t=more tap\n', ticks: 5 });
  assert.deepEqual([r.ok, r.world.events.map((e) => `${e.name} ${e.a} ${e.b}`)], [true, ['link t more']]);
});

test('widgets: the part widgets brings ui, a field the caret; check warns of widgets that do nothing', async () => {
  assert.deepEqual(['tabs', 'page t A', 'list items=a', 'tween pos.x 1', 'slice 4', 'rich'].map((c) => usedParts('a.kiln', `entity a\n  ${c}\n`)), Array(6).fill(['widgets', 'ui', 'hover']));
  assert.deepEqual([usedParts('a.kiln', 'entity a\n  field\n'), usedParts('a.kiln', 'entity a\n  grid\n')], [['ui', 'caret', 'hover'], ['ui', 'hover']]);
  // edit=1 or lines= brings the part edit; edit=0 does not; a script that names 'field' and edit or lines may set them.
  assert.deepEqual(['field edit=1', 'field lines=3 max=40', 'field edit=0', 'field max=4'].map((c) => usedParts('a.kiln', `entity a\n  ${c}\n`).includes('edit')), [true, true, false, false]);
  assert.deepEqual([usedParts('a.ts', "w.add(id, 'field', {}); w.get(id, 'field').edit = 1;"), usedParts('a.ts', "w.get(id, 'field')")].map((p) => p.includes('edit')), [true, false]);
  const warn = (await command('check', { scene: 'entity p\n  pin center\n  box 1 1\n  page tt A\nentity t\n  pin top\n  box 1 1\n  tabs\nentity m\n  pos 0 0\n  box 1 1\n  tween vel.x 3\nentity l\n  pin top\n  box 1 1\n  list\nentity s\n  pin top\n  box 1 1\n  slice 4\n' })).text;
  for (const code of ['K366', 'K367', 'K368']) assert.match(warn, new RegExp(`^W ${code} `, 'm'), code);
  assert.match(warn, /^W K367 scene 'p' is a page of 'tt', which is not an entity with 'tabs'/m);
  assert.match(warn, /^W K366 scene tween on 'm' moves 'vel\.x'/m);
  assert.doesNotMatch((await command('check', { scene: 'entity t\n  pin top\n  box 4 1\n  tabs event=tab\n  focus\nentity p\n  pos 0 0\n  box 1 1\n  page t A\n  tween pos.x 2 on=tab\nexpect event tab by 60\n' })).text, /^W K3(1|6)\d/m);
});

test('widgets: solve moves a slider, types into a field and presses enter, shows a tab, picks an item, follows a link', async () => {
  const solved = async (scene: string): Promise<string> => (await command('solve', { scene })).text;
  assert.match(await solved('entity s\n  pin center\n  box 4 1\n  slider max=10 event=vol\nexpect event vol by 30\n'), /^0 s=5 tap\nok solved/);
  assert.match(await solved('entity f\n  pin center\n  box 4 1\n  field event=named\nexpect event named by 30\n'), /^0 f=a tap\n\d+ enter down\n(.*\n)?ok solved/);
  assert.match(await solved('entity t\n  pin top\n  box 4 1\n  tabs event=tab\nentity a\n  pos 0 0\n  box 1 1\n  page t A\nentity b\n  pos 0 0\n  box 1 1\n  page t B\nexpect event tab by 30\n'), /^0 t=1 tap\nok solved/);
  assert.match(await solved('entity l\n  pin top\n  box 4 2\n  list items=a|b|c event=pick\nexpect event pick by 30\n'), /^0 l=1 tap\nok solved/);
  assert.match(await solved('entity t\n  pin top\n  label [url=go]Go[/url]\n  rich event=link\nexpect event link by 30\n'), /^0 t=go tap\nok solved/);
});

test('widgets: a build carries the part only with its use, and a menu without it does not grow by it', async () => {
  const { build } = await import('../src/build.ts');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { execFileSync } = await import('node:child_process');
  const built = (scene: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-wg-')), out = mkdtempSync(join(tmpdir(), 'kiln-wo-'));
    writeFileSync(join(dir, 'm.kiln'), scene);
    const b = build(join(dir, 'm.kiln'), out), js = (f: string): string => readFileSync(join(out, `engine/${f}`), 'utf8');
    for (const f of b.written.filter((x) => x.endsWith('.js'))) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(out, f), 'utf8'), stdio: ['pipe', 'pipe', 'pipe'] });
    return { ...b, js };
  };
  const menu = built('entity m\n  pin center\n  grid\nentity a\n  in m\n  box 4 1\n  button go\n  focus\n');
  const lst = built('entity m\n  pin center\n  box 4 2\n  list items=a|b\n  focus\n');
  const field = built('entity m\n  pin center\n  box 4 1\n  field\n  focus\n');
  assert.deepEqual([menu.parts, lst.parts, field.parts], [['hover', 'ui'], ['hover', 'ui', 'widgets'], ['caret', 'hover', 'ui']]);
  assert.ok(!menu.written.includes('engine/src/widgets.js') && lst.written.includes('engine/src/widgets.js'));
  assert.ok(!/\bext\.\w+\?\.|span\(fd|ui\.tick/.test(menu.js('src/ui.js') + menu.js('src/sim.js')) && /ui\.tick/.test(lst.js('src/sim.js')) && /span\(fd/.test(field.js('src/ui.js')));
  // 2026-12-17: the caret is 1,268 bytes, the part widgets 12,137 over a menu (12,301 since chains: a tween's step is a
  // function the chain calls too).
  assert.ok(field.engineBytes - menu.engineBytes < 1_400, `caret is ${field.engineBytes - menu.engineBytes} bytes`);
  assert.ok(lst.engineBytes - menu.engineBytes < 12_500, `widgets is ${lst.engineBytes - menu.engineBytes} bytes`);
  // A chain (more than one tween line) brings the part chain; one tween does not. 2026-12-17: 1,540 bytes over one tween
  // (1,414 before an entity like a prefab took all its tween lines).
  const one = built('entity m\n  pos 0 0\n  box 1 1\n  tween pos.x 3 1\n'), two = built('entity m\n  pos 0 0\n  box 1 1\n  tween pos.x 3 1\n  tween pos.y 3 1 with=1\n');
  assert.deepEqual([one.parts, two.parts], [['hover', 'ui', 'widgets'], ['chain', 'hover', 'ui', 'widgets']]);
  assert.ok(!/'more'|checks\.again/.test(one.js('src/widgets.js') + one.js('src/scene.js')) && /checks\.again/.test(two.js('src/scene.js')));
  assert.ok(two.engineBytes - one.engineBytes < 1_620, `chain is ${two.engineBytes - one.engineBytes} bytes`);
});

test('widgets: a chain from a prefab, by like or spawned, or made by a script brings the part, and the built engine reaches the headless hash', async () => {
  const { build } = await import('../src/build.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const built = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-wc-')), out = mkdtempSync(join(tmpdir(), 'kiln-wc-'));
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    return { ...build(join(dir, 'm.kiln'), out), out };
  };
  // An entity like a prefab with two tween lines takes both (it has none of its own), as one spawned from it does.
  const scene = `prefab slide
  box 1 1
  tween pos.x 2 0.5 linear event=a
  tween pos.y 2 0.5 linear with=1 event=b
entity m
  pos 0 0
  like slide
entity map
  pos 0 4
  tiles
    .s
`.replace('  tiles\n', '  tiles spawn=s:slide\n');
  const like = built({ 'm.kiln': scene });
  assert.ok(like.parts.includes('chain'), `${like.parts}`);
  const r = run(scene, { ticks: 40 });
  const m = r.world.get(r.world.ids.get('m')!, 'pos')!, s = r.world.get(r.world.ids.get('slide')!, 'pos')!;
  assert.deepEqual([m.x, m.y, s.x, s.y].map((v) => v / ONE), [2, 2, 2, 2]);
  assert.deepEqual(r.world.events.map((e) => `${e.tick} ${e.name} ${e.a}`), ['30 a m', '30 b m', '30 a slide', '30 b slide']);
  // The built engine, run here as the player runs it, ends on the same hash.
  const at = (f: string) => import(pathToFileURL(join(like.out, `engine/src/${f}`)).href);
  await at('widgets.js');
  const [sc, sim] = [await at('scene.js'), await at('sim.js')], w = sc.parseScene(scene, 'm.kiln').world;
  while (w.tick < 40) sim.step(w);
  assert.equal(sim.hash(w), r.hash);
  // An entity with a tween of its own keeps it and takes none of the prefab's: no chain, the same in a build without one.
  const own = run(scene.replace('  like slide\n', '  tween pos.x 1\n  like slide\n'), { ticks: 70 }).world, mo = own.get(own.ids.get('m')!, 'tween')!;
  assert.deepEqual([mo.more, own.get(own.ids.get('m')!, 'pos')!.x / ONE], ['', 1]);
  // A script that names tween and more (or with) may make a chain: it brings the part; one that names tween alone does not.
  const script = (code: string): string[] => built({ 'm.kiln': 'use ./s.ts\nentity m\n  pos 0 0\n  box 1 1\n', 's.ts': `export default (k) => { ${code} };\n` }).parts;
  assert.ok(script("k.system((w) => { if (w.tick === 1) w.add(w.ids.get('m'), 'tween', { what: 'pos.x', to: 65536, more: 'pos.y:1:1' }); });").includes('chain'));
  assert.ok(!script("k.system((w) => { if (w.tick === 1) w.add(w.ids.get('m'), 'tween', { what: 'pos.x', to: 65536 }); });").includes('chain'));
});

test('widgets: a field with edit=1 or lines= carries the part edit, lines= also rows, one without them is built as before', async () => {
  const { build } = await import('../src/build.ts');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { execFileSync } = await import('node:child_process');
  const built = (scene: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-ed-')), out = mkdtempSync(join(tmpdir(), 'kiln-eo-'));
    writeFileSync(join(dir, 'm.kiln'), scene);
    const b = build(join(dir, 'm.kiln'), out);
    for (const f of b.written.filter((x) => x.endsWith('.js'))) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(out, f), 'utf8'), stdio: ['pipe', 'pipe', 'pipe'] });
    return { ...b, ui: readFileSync(join(out, 'engine/src/ui.js'), 'utf8') };
  };
  const field = built('entity m\n  pin center\n  box 4 1\n  field\n  focus\n');
  const edit = built('entity m\n  pin center\n  box 4 1\n  field edit=1\n  focus\n');
  const lines = built('entity m\n  pin center\n  box 6 2\n  field lines=3 max=60\n  focus\n');
  assert.deepEqual([field.parts, edit.parts, lines.parts], [['caret', 'hover', 'ui'], ['caret', 'edit', 'hover', 'ui'], ['caret', 'edit', 'hover', 'rows', 'ui']]);
  assert.ok(!/function keyed|'lines'/.test(field.ui) && /function keyed/.test(edit.ui) && !/function (sight|roll|many)\b/.test(edit.ui) && /function sight/.test(lines.ui));
  // 2026-12-17: edit was 3,092 bytes over a field without it, lines in it. 2026-12-18: edit holds a drag's selection, the part
  // rows (lines=) the lines, their wrap and scroll: edit 3,055, rows 2,338 more
  // (a game of lines 2,301 more than before).
  const E = edit.engineBytes - field.engineBytes, R = lines.engineBytes - edit.engineBytes;
  assert.ok(E < 3_250 && R < 2_500, `edit is ${E} bytes, rows ${R}`);
});
