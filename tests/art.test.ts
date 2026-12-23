// `art KIND` (src/art.ts): a 2D scene drawn in one style. It is drawing only: the same scene with and without it plays
// the same, a built game without it carries none of it, and `done` says by line what looks unfinished (src/looks.ts).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ofBoard, ofThing } from '../scripts/contrast.ts';
import { stats } from '../scripts/firstscreen.ts';
import { KINDS, PICTURES, boardsOf, movers, pictureOf, titleOf } from '../src/art.ts';
import { build, usedParts } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import { firstScreen, looksOf, tellLooks } from '../src/looks.ts';
import { run } from '../src/run.ts';
import { compare } from '../src/png.ts';
import { parseScene } from '../src/scene.ts';
import { labelText } from '../src/sim.ts';
import { boundsOf, screenOf } from '../src/screen.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const LEVEL = `world hz=60 gravity=0,20
entity hero
  pos 2 6
  box 0.8 0.8
  vel
  body
  ctrl 4 9
  sprite @
entity foe
  pos 7 7.2
  box 0.8 0.8
  vel
  pace x 6 9 2
  sprite ! crimson
entity coin
  pos 4 6
  box 0.6 0.6
  trigger hero coin despawn-self
  sprite o gold
entity map
  pos 0 0
  tiles
    ............
    ............
    ............
    ............
    ............
    ............
    ............
    ............
    ############
expect gone coin by 200
`;
const MENU = `entity name
  pin center 0 -2
  label Lap_Race
entity start
  pin center 0 1
  box 6 1.2
  label Press_Enter
  button start load:race.kiln key=enter
`;
const ART = 'entity look\n  art hills\n';
const INPUT = '5 right down\n60 up down\n70 up up\n120 right up\n';

test('art: every other component is the same at every tick, with the line and without', () => {
  const of = (text: string): string[] => {
    const out: string[] = [];
    run(text, { ticks: 150, input: INPUT, each: (w) => void out.push(w.query('pos').map((id) => `${w.names[id]} ${JSON.stringify(w.get(id, 'pos'))} ${JSON.stringify(w.get(id, 'vel') ?? '')}`).join(';') + w.events.length) });
    return out;
  };
  const plain = of(LEVEL);
  assert.ok(plain.length > 100 && new Set(plain).size > 50);
  assert.deepEqual(of(LEVEL + ART), plain);
});

test('art: only a game that names it carries it, and what it weighs', () => {
  assert.deepEqual(usedParts('a.kiln', ART), ['art']);
  assert.ok(!usedParts('a.kiln', LEVEL).includes('art'));
  const built = (text: string): { parts: string[]; bytes: number; js: string } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-art-')), out = join(dir, 'out');
    writeFileSync(join(dir, 'a.kiln'), text);
    const b = build(join(dir, 'a.kiln'), out), files = readdirSync(out, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
    return { parts: b.parts, bytes: files.reduce((n, f) => n + readFileSync(join(out, f)).length, 0), js: files.map((f) => readFileSync(join(out, f), 'utf8')).join('\n') };
  };
  const without = built(LEVEL), one = built(LEVEL + ART);
  assert.ok(!without.parts.includes('art') && one.parts.includes('art'));
  assert.doesNotMatch(without.js, /art\.js|\bart\b/);
  assert.doesNotMatch(one.js, /\/\*\/?art\*\//);
  // 20,000 until 2026-12-22: boards kept as they are and a title sized to its room are 2,300 (measured 20,976).
  assert.ok(one.bytes - without.bytes < 22_000, `the part is ${one.bytes - without.bytes} bytes`);
});

test('art: a glyph is its picture, and without one what a thing does says what it is', () => {
  const what = (lines: string): string => { const w = parseScene(`entity a\n  pos 0 0\n${lines.split(';').map((l) => `  ${l.trim()}\n`).join('')}`).world; return pictureOf(w, w.ids.get('a')!); };
  for (const [glyph, name] of Object.entries(PICTURES)) assert.equal(what(`box 1 0.5; sprite glyph=${glyph}`), name, glyph);
  assert.deepEqual(['box 1 1; vel; ctrl 4', 'box 1 1; vel; ctrl 4; sprite o', 'box 1 1; vel; pace x 0 1 1', 'box 1 1; solid; push', 'box 6 1; solid; sprite #', 'box 1 1; solid', 'box 1 1; trigger b coin despawn-self', 'box 1 1; button go', 'box 1 1; round', 'box 1 1; sprite q'].map(what),
    ['hero', 'hero', 'foe', 'crate', 'ground', 'ground', 'coin', 'panel', 'shape', 'panel']);
});

test('art: check names a kind that is none, and a second one', async () => {
  const said = async (scene: string): Promise<string> => (await command('check', { scene })).text;
  assert.match(await said(`${LEVEL}entity look\n  art hill\n`), /W K384 .*'hill', which is no kind.*hills/);
  assert.match(await said(`${LEVEL}${ART}entity more\n  art cave\n`), /W K384 .*art on 'more' does nothing: 'look' has/);
  assert.doesNotMatch(await said(LEVEL + ART), /K384/);
});

test('art: the display list has its sky behind and its ground where a wall has no colour', () => {
  const w = parseScene(LEVEL + ART).world, s = screenOf(w, boundsOf(w));
  assert.equal(s.background, KINDS.hills.sky);
  assert.ok(s.items.filter((i) => i.kind === 'tile').every((i) => i.color === KINDS.hills.land));
});

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
test('art: every kind is drawn without an error, the same twice, moves by itself, and leaves no flat screen', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-art-')), browser = await launch({});
  try {
    const shot = async (text: string, tick: number) => {
      writeFileSync(join(dir, 'a.kiln'), text);
      const r = await look(join(dir, 'a.kiln'), { tick, browser, closePage: true });
      assert.deepEqual(r.errors, []);
      return r;
    };
    // What a scene without `art` was until 2026-12-23 (one colour behind all): measured then. It has shade of its own since, and is still the plainer one.
    const was = { flat: 0.912, colors: 1.444 }, plain = stats((await shot(LEVEL, 60)).picture);
    assert.ok(plain.flat < was.flat && plain.hues <= 1, JSON.stringify(plain));
    for (const kind of Object.keys(KINDS)) {
      const text = LEVEL + ART.replace('hills', kind), a = await shot(text, 60), s = stats(a.picture, (await shot(text, 90)).picture);
      assert.ok(s.flat < was.flat - 0.2 && s.colors > 2 * was.colors && s.moving! > 0.0005, `${kind}: ${JSON.stringify(s)}`);
      // Who plays is told from the backdrop by the colour of the body alone, whatever the kind (WCAG 2: 3).
      const w = run(text, { ticks: 60 }).world, scr = screenOf(w, boundsOf(parseScene(text).world), a.picture);
      for (const n of ['hero', 'foe', 'coin']) { const c = ofThing(a.picture, scr.items.find((i) => w.names[i.id] === n)!)!; assert.ok(c.wide >= 3, `${kind} ${n}: ${JSON.stringify(c)}`); }
      if (kind === 'hills') assert.ok(a.png.equals((await shot(text, 60)).png), 'one tick is one picture');
    }
    // A sheet no one can see is not seen, and one half seen has no outline.
    const clear = 'entity veil\n  pin center\n  box 6 4\n  sprite color=';
    assert.ok((await shot(`${LEVEL}${ART}${clear}#00000000\n`, 60)).png.equals((await shot(LEVEL + ART, 60)).png));
    // A colour of its own is the thing's still, lightened no more than it has to be: the foe is crimson.
    const { picture: p } = await shot(LEVEL + ART, 60);
    let red = 0;
    for (let i = 0; i < p.rgba.length; i += 4) if (p.rgba[i] > 200 && p.rgba[i + 1] < 130 && p.rgba[i + 2] < 160 && p.rgba[i] - p.rgba[i + 1] > 90) red++;
    assert.ok(red > 100, `${red} pixels of crimson`);
  } finally { await browser.close(); }
});

test('art: the lines of a board are as alike as they were, with a sheet under it and without', { skip }, async () => {
  const cells = Array.from({ length: 80 }, (_, i) => `entity c${i}\n  pos ${i % 10} ${Math.floor(i / 10)}\n  box 0.94 0.94\n  sprite color=#1b2230\n  button cell\n`).join('');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-board-')), browser = await launch({});
  try {
    const read = async (text: string): Promise<{ line: number; even: number }> => {
      writeFileSync(join(dir, 'a.kiln'), text);
      const { picture } = await look(join(dir, 'a.kiln'), { tick: 30, browser, closePage: true }), w = parseScene(text).world;
      return ofBoard(picture, screenOf(w, boundsOf(w), picture).items.filter((i) => i.kind !== 'text' && w.names[i.id]?.startsWith('c')))!;
    };
    for (const sheet of ['', 'entity bg\n  pos -0.2 -0.2\n  box 10.4 8.4\n  sprite color=#586174\n']) {
      // As the lines were before a thing had a shadow (until 2026-12-23), measured then: forty things of one size have none. Without a sheet the lines are what is behind all, which is lighter since, and a wide sheet has light above and shade below.
      const was = { line: sheet ? 2.562 : 1.137, even: 1 }, now = await read(sheet + cells + ART), plain = await read(sheet + cells);
      assert.ok(Math.abs(now.line - was.line) < 0.02 && now.even >= was.even - 0.02 && plain.even >= 0.7 && plain.line >= (sheet ? 2.5 : 1.05), JSON.stringify({ sheet, was, now, plain }));
    }
  } finally { await browser.close(); }
});

test('art: in 3D what stands still has slabs, the same in both renderers; what moves or is met has none', { skip }, async () => {
  // Without the switches a newer Chrome gives no WebGL in software, and the view is the 2D one.
  const browser = await launch({ args: GPU_SWITCHES });
  try {
    // One box that fills the view, so that nothing else is in the picture.
    const dir = mkdtempSync(join(tmpdir(), 'kiln-slab-')), at = async (scene: string, renderer = 'webgl2', tick = 5) => {
      const file = join(dir, 'a.kiln');
      writeFileSync(file, scene);
      const r = await look(file, { tick, browser, query: `renderer=${renderer}` });
      assert.deepEqual(r.errors, []);
      if (renderer === 'webgl2') assert.equal(r.renderer, 'webgl2');
      return r;
    };
    const eye = 'entity cam\n  pos 0 0 0\n  eye 0 -6 5\n', LOOK = 'entity look\n  art hills\n';
    let ground = '#5a5f66';
    const box = (more = ''): string => `${eye}entity a\n  pos -20 1 -20\n  box 40 1 40\n  sprite color=${ground}\n${more}`;
    const plain = (await at(box('  solid\n  vel\n'))).picture, laid = await at(box('  solid\n') + LOOK);
    assert.ok(compare(plain, laid.picture, 4).changed > 0.05, 'the ground has no slabs');
    for (const more of ['  vel\n', '  trigger look hit\n']) assert.equal(compare((await at(box(more))).picture, (await at(box(more) + LOOK)).picture).changed, 0, `slabs on a box with ${more}`);
    // One that only a script moves: none from the first picture on, whether it has moved by then or not.
    const slid = `use ./a.ts\n${box()}`;
    writeFileSync(join(dir, 'a.ts'), "export default (k: any) => { k.system((w: any) => { if (w.tick > 3) w.get(w.ids.get('a'), 'pos').x += 6000; }); };\n");
    for (const tick of [1, 9]) assert.equal(compare((await at(slid + '  vel\n', 'webgl2', tick)).picture, (await at(slid + LOOK, 'webgl2', tick)).picture).changed, 0, `slabs on what a script moves, tick ${tick}`);
    // Without `art` what is solid has them; grass, and what else is far from grey, never.
    assert.equal(compare((await at(box('  solid\n'))).picture, laid.picture).changed, 0, 'slabs without art');
    ground = '#3a8a30';
    assert.equal(compare((await at(box('  solid\n  vel\n'))).picture, (await at(box('  solid\n') + LOOK)).picture).changed, 0, 'slabs on grass');
    ground = '#5a5f66';
    const gpu = await at(box('  solid\n') + LOOK, 'webgpu');
    if (gpu.renderer === 'webgpu') assert.ok(compare(laid.picture, gpu.picture, 8).changed <= 0.005, `WebGPU differs in ${compare(laid.picture, gpu.picture, 8).changed}`);
    // The post effects write the same shader again with parts of their own.
    const sky = 'entity s\n  sky #87b5e8 bloom=1 ao=1 taa=1\n', both = await at(box('  solid\n') + LOOK + sky, 'webgpu'), bare = await at(box('  solid\n  vel\n') + sky, 'webgpu');
    if (both.renderer === 'webgpu') assert.ok(compare(both.picture, bare.picture, 4).changed > 0.05, 'no slabs under the post effects');
  } finally { await browser.close(); }
});

test('art: what moves in 3D is known before it has moved, by the scene and by what its scripts name', () => {
  const names = ['door', 'cone7', 'red_body', 'lift2', 'arm', 'fan', 'top', 'floor', 'wall_note'], extra: Record<string, string> = { arm: '  parent door\n', fan: '  rot 0 axis=y spin=90\n', top: '  quat sy=60\n' };
  const w = parseScene(names.map((n) => `entity ${n}\n  pos 0 0 0\n  box 1 1 1\n${extra[n] ?? ''}`).join('')).world, id = (n: string): number => w.ids.get(n)!;
  const script = `// 'floor' is only spoken of\nk.system((w) => { w.get(w.ids.get('door'), 'pos'); for (const i of [7]) w.ids.get(\`cone\${i}\`); w.ids.get(car + '_body'); w.ids.get('lift' + n); });`;
  assert.deepEqual(names.filter((n) => movers(script)(w, id(n))), names.slice(0, 7));
  assert.deepEqual(names.filter((n) => movers('')(w, id(n))), ['arm', 'fan', 'top']);
  // Once said, it stays: a script that gives a wall a speed in the middle of a game takes no slabs off it.
  const moves = movers('');
  assert.equal(moves(w, id('floor')), false);
  w.add(id('floor'), 'vel', { x: 0, y: 0, z: 0 });
  assert.deepEqual([moves(w, id('floor')), movers('')(w, id('floor'))], [false, true]);
});

test('art: a board that moves or grows as one, its cells as many, takes its sheet with it', () => {
  const w = parseScene(Array.from({ length: 48 }, (_, i) => `entity c${i}\n  pos ${i % 8} ${Math.floor(i / 8)}\n  box 0.9 0.9\n  sprite color=#1b2230\n`).join('')).world;
  const of = (): number[] => { const { all: [b] } = boardsOf(w); return [b.x, b.y, b.w, b.h].map((v) => +v.toFixed(2)); }, ids = w.query('box');
  assert.deepEqual(of(), [0, 0, 7.9, 5.9]);
  assert.equal(boardsOf(w), boardsOf(w), 'one that stands still is read once');
  for (const i of ids) w.get(i, 'pos')!.x = (w.get(i, 'pos')!.x as number) + 3 * 65536;
  assert.deepEqual(of(), [3, 0, 7.9, 5.9]);
  for (const i of ids) for (const [c, f] of [['pos', 'x'], ['pos', 'y'], ['box', 'w'], ['box', 'h']]) w.get(i, c)![f] = (w.get(i, c)![f] as number) * 2;
  assert.deepEqual(of(), [6, 0, 15.8, 11.8]);
});

test('art: the top words of the middle column are the title, as big as there is room for; a number, a corner and a size of its own are not', () => {
  const of = (text: string, across = 16): [string, number] | null => { const w = parseScene(text).world, t = titleOf(w, across, (i) => labelText(w, i)); return t && [w.names[t.id]!, +t.size.toFixed(2)]; };
  assert.deepEqual(of(MENU + ART), ['name', 1.35]);
  assert.equal(of(MENU), null, 'only with art');
  assert.equal(of(MENU.replace('Lap_Race', 'Level_1') + ART), null);
  assert.equal(of(MENU.replace('center 0 -2', 'top-left') + ART), null);
  assert.equal(of(MENU.replace('  label Lap_Race\n', '  label Lap_Race\n  font 0.6\n') + ART), null);
  assert.equal(of(`${ART}entity only\n  pin center\n  label Get_Ready\n`), null, 'words with nothing under them');
  // On a phone held upright it is no wider than the screen.
  const [, size] = of(MENU.replace('Lap_Race', 'The_Long_Race_Home') + ART, 12)!;
  assert.ok(size * 18 * 0.62 <= 11.1 && size > 0.9, `${size}`);
  // The display list has it at that size.
  const w = parseScene(MENU + ART).world, words = screenOf(w, boundsOf(w), { width: 960, height: 600 }).items.filter((i) => i.kind === 'text');
  assert.deepEqual(words.map((i) => Math.round(i.h)).sort((a, b) => b - a), [68, 21]);
});

const kinds = async (text: string, file = 'a.kiln'): Promise<string[]> => (await looksOf(file, text)).map((n) => `${n.line} ${n.kind}`);
test('looks: a title like the rest, a text cut and one over another, each with its line', async () => {
  assert.deepEqual(await kinds(MENU), ['3 title']);
  assert.deepEqual(await kinds(MENU.replace('  label Lap_Race\n', '  label Lap_Race\n  font 1.3\n')), []);
  assert.deepEqual(await kinds(LEVEL), []);
  assert.deepEqual(await kinds(`entity how\n  pin bottom\n  label ${'long_words_'.repeat(6)}\n`), ['3 cut']);
  assert.deepEqual(await kinds(`entity how\n  pin bottom\n  label ${'long_words_'.repeat(6)}\n  wrap 11\n`), []);
  assert.deepEqual(await kinds('entity a\n  pin top\n  label Score:_10\nentity b\n  pin top 0.3\n  label Lives:_3\n'), ['6 over']);
  assert.deepEqual(await kinds('entity a\n  pin top-left\n  label Score:_10\nentity b\n  pin top-right\n  label Lives:_3\n'), []);
});

test('looks: the first screen is told as a share and a stillness, and only from half of one colour on', async () => {
  const say = async (text: string): Promise<string | undefined> => (await firstScreen('a.kiln', text))[0]?.say;
  assert.match((await say(MENU))!, /^the first screen: (8|9)\d% of it is one colour, nothing moves in 5 seconds$/);
  // The foe of this one walks.
  assert.match((await say(LEVEL))!, /^the first screen: \d\d% of it is one colour$/);
  assert.equal(await say(LEVEL + ART), undefined);
  assert.equal(await say('entity a\n  pos 0 0\n  box 9 9\n  sprite image=sky.svg\n'), undefined);
  assert.match((await say('entity a\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -4 6\n'))!, /one colour/);
  assert.equal(await say('entity a\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -4 6\nentity s\n  sky #87b5e8\n'), undefined);
  const said = tellLooks([...await firstScreen('a.kiln', MENU), ...await looksOf('a.kiln', MENU)]);
  assert.match(said[0], /^seen, not judged: a\.kiln:1 the first screen: .* To change it: an entity with `art hills` /);
  assert.equal(said.length, 2);
  assert.deepEqual(tellLooks([]), []);
});

test('looks: done --seen says them, stops for none, and says none unasked, of a new game or of the templates', async () => {
  for (const f of ['platformer', 'runner', 'editor', 'race']) {
    const dir = root(`templates/${f}`), start = (JSON.parse(readFileSync(join(dir, 'kiln.json'), 'utf8')) as { start: string }).start;
    assert.deepEqual(await firstScreen(join(dir, start), readFileSync(join(dir, start), 'utf8')), [], f);
    for (const s of readdirSync(dir).filter((x) => x.endsWith('.kiln'))) assert.deepEqual(await looksOf(join(dir, s), readFileSync(join(dir, s), 'utf8')), [], `${f}/${s}`);
  }
  const dir = join(mkdtempSync(join(tmpdir(), 'kiln-new-')), 'g');
  assert.equal((await command('new', { file: dir })).code, 0);
  assert.doesNotMatch((await command('done', { file: dir, seen: true })).text, /seen, not judged/);
  const bare = mkdtempSync(join(tmpdir(), 'kiln-bare-'));
  writeFileSync(join(bare, 'a.kiln'), 'entity name\n  pin center 0 -2\n  label Lap_Race\nexpect at 1 name.pin.dx == 0\n');
  const done = await command('done', { file: bare, seen: true });
  assert.equal(done.code, 0, done.text);
  assert.match(done.text, /^seen, not judged: a\.kiln/m);
  assert.doesNotMatch((await command('done', { file: bare })).text, /seen, not judged/);
});
