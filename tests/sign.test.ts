// Words and pictures that stand in a 3D scene (src/sign.ts, web/sign.ts; the part `sign`): where they stand and which way they
// look, what hides them, that both renderers draw the same picture, that the display list `prove` judges by is that picture,
// what `check` says of one nobody can see (K331) and that it says nothing of the rest, and what a build carries.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { agreed } from '../bench/screenagree.ts';
import { build, signed } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES, look } from '../src/look.ts';
import type { Picture } from '../src/png.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { boundsOf, screenOf } from '../src/screen.ts';
import type { Item, Screen } from '../src/screen.ts';
import { camOf, corners, seenAt, wideOf } from '../src/sign.ts';
import { host, listen } from './site.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const SCENE = root('tests/parts/sign/sign.kiln'), WALK = root('proof/demos/waypoints/walk.kiln');
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const EYE = 'entity cam\n  pos 0 -1 0\n  eye 0 -4 10\n';
const seen = (text: string, ticks = 0): Screen => { const w = ticks ? run(text, { ticks }).world : parseScene(text).world; return screenOf(w, boundsOf(parseScene(text).world)); };
const texts = (s: Screen): string[] => s.items.filter((i) => i.kind === 'text').map((i) => i.text!);
const word = (s: Screen, t: string): Item => { const i = s.items.find((x) => x.kind === 'text' && x.text === t); assert.ok(i, `${t} is not among ${texts(s)}`); return i; };

test('sign: a label is over its box as the camera sees it, whatever way the camera looks down, and smaller far away', () => {
  for (const eye of ['0 -1 10', '0 -4 10', '0 -9 6.5', '0 -12 2', '7 -7 7', '0 -12 0']) {
    const s = seen(`entity a\n  pos -0.5 -2 -0.5\n  box 1 2 1\n  label Name\nentity cam\n  pos 0 -1 0\n  eye ${eye}\n`), t = word(s, 'Name'), box = s.items.find((i) => i.kind === 'box')!;
    assert.ok(t.y + t.h <= box.y + 1 && box.y - t.y - t.h < t.h * 1.5, `eye ${eye}: text ${t.y.toFixed()}..${(t.y + t.h).toFixed()} over ${box.y.toFixed()}`);
    assert.ok(Math.abs(t.x + t.w / 2 - box.x - box.w / 2) < t.h, `eye ${eye}: over its middle`);
  }
  const s = seen(`entity a\n  pos -2 -1 0\n  label Near\nentity b\n  pos 2 -1 -10\n  label Far\n${EYE}`);
  assert.ok(word(s, 'Near').size! > word(s, 'Far').size! * 1.7);
});

test('sign: what stands before a label hides it, a hole in a picture does not, and pin pos shows over everything', () => {
  const wall = 'entity wall\n  pos -5 -4 -2\n  box 10 4 1\n  solid\n', at = 'entity a\n  pos 0 -1 -4\n';
  assert.deepEqual(texts(seen(`${at}  label Hidden\n${EYE}`)), ['Hidden']);
  assert.deepEqual(texts(seen(`${wall}${at}  label Hidden\n${EYE}`)), []);
  assert.deepEqual(texts(seen(`${wall}${at}  pin pos\n  label Marker\n${EYE}`)), ['Marker']);
  const w = parseScene(`entity board\n  pos -5 -4 -2\n  box 10 4 0.1\n  sprite image=x.svg\n${at}  label Through\n${EYE}`).world;
  const of = (hole: boolean): string[] => texts(screenOf(w, boundsOf(w), undefined, undefined, () => ({ color: '#ff0000', grid: Array(256).fill(hole ? 'transparent' : '#ff0000') })));
  assert.deepEqual([of(true), of(false)], [['Through'], []]);
});

test('sign: flat=1 is on the side of the box the camera is before, turned with it, never mirrored, and its words fit', () => {
  for (const angle of [0, 40, 140, 180, -120]) {
    const w = parseScene(`entity b\n  pos -1.5 -2 0\n  box 3 1 0.2\n  sprite color=navy\n  rot ${angle} axis=y\n  label Open_from_nine_to_five_every_day flat=1\n${EYE}`).world, s = screenOf(w, boundsOf(w)), g = s.signs![0], [lt, rt, , lb] = corners(g);
    const on = (p: number[]): number[] => seenAt(s.camera!.cam, s.camera!.fov, 600, p);
    assert.ok(on(lt)[0] < on(rt)[0] && on(lt)[1] < on(lb)[1], `rot ${angle}: reads from left to right`);
    assert.ok(g.w <= 3 && g.h <= 1 && g.lines!.length > 1, `rot ${angle}: ${g.lines} fits`);
    assert.equal(g.lines!.join(' '), 'Open from nine to five every day');
  }
  // The default colour stands out from the board; one that is written stays.
  const ink = (board: string, color = ''): string => seen(`entity b\n  pos -1.5 -2 0\n  box 3 1 0.2\n  sprite color=${board}\n  label A ${color} flat=1\n${EYE}`).signs![0].ink;
  assert.deepEqual([ink('ivory'), ink('navy'), ink('ivory', 'red')], ['#14161a', '#d7dbe2', 'red']);
});

test('sign: pin edge is held at the edge of the view on the side the thing is, behind the camera too; pin pos is gone there', () => {
  const at = (x: number, z: number, where: string): Item | undefined => seen(`entity a\n  pos ${x} -1 ${z}\n  pin ${where}\n  label M\n${EYE}`).items.find((i) => i.text === 'M');
  const side = (i: Item): string => { const x = i.x + i.w / 2, y = i.y + i.h / 2; return x < 60 ? 'left' : x > 900 ? 'right' : y < 60 ? 'top' : y > 540 ? 'bottom' : 'in'; };
  assert.deepEqual([at(0, 0, 'edge'), at(-90, 0, 'edge'), at(90, 0, 'edge'), at(0, 40, 'edge'), at(60, 30, 'edge')].map((i) => side(i!)), ['in', 'left', 'right', 'bottom', 'right']);
  assert.deepEqual([at(-90, 0, 'pos'), at(0, 40, 'pos')], [undefined, undefined]);
  assert.deepEqual([at(1, 0, 'pos')!.x, at(1, 0, 'pos')!.y], [at(1, 0, 'edge')!.x, at(1, 0, 'edge')!.y]);
  // In 2D too, where a unit of the world is.
  const s = seen('entity a\n  pos 3 2\n  pin pos\n  label M\nentity b\n  pos 0 0\n  box 9 6\n'), m = word(s, 'M');
  assert.ok(Math.abs(m.x + m.w / 2 - 3 * s.layout!.scale - s.layout!.ox) < 1 && Math.abs(m.y + m.h / 2 - 2 * s.layout!.scale - s.layout!.oy) < 1);
});

test('sign: the camera is taken apart as the renderers make it, and a Hangul letter is as wide as it is high', () => {
  const c = camOf([0, -5, 5], [1, 0, 0, 0, 0, Math.SQRT1_2, Math.SQRT1_2, 0, 0, -Math.SQRT1_2, Math.SQRT1_2, 0]);
  assert.ok(seenAt(c, 60, 600, [0, 0, 0]).every((v, i) => Math.abs(v - [0, 0, Math.hypot(5, 5)][i]) < 1e-9), 'what it looks at is the middle');
  assert.deepEqual([wideOf('ab'), wideOf('가나'), wideOf('日本')], [1.2, 2, 2]);
});

const check = async (scene: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => /K331/.test(l));
test('check: K331 says of a word or a picture nobody can see why, and how to have it seen', async () => {
  const wall = 'entity wall\n  pos -6 -4 -5\n  box 12 4 1\n  solid\n';
  const says = async (it: string, re: RegExp): Promise<void> => { const got = await check(`${wall}entity it\n${it}${EYE}`); assert.equal(got.length, 1, `${it}: ${got}`); assert.match(got[0], re); };
  await says('  pos -4 -3 -4.6\n  box 2 2 0.1\n  sprite image=p.svg flat=1\n', /the picture of 'it' is inside 'wall'.*move 'it' until its face is outside 'wall'/);
  await says('  pos 2 -2 -4.5\n  label Hi\n', /the label of 'it' is inside 'wall'/);
  await says('  pos -1 -3.4 -4\n  box 2 2.8 0.05\n  sprite image=p.svg\n', /leans into 'wall', which cuts it.*flat=1/);
  await says('  pos 0 -1 30\n  label Hi\n', /behind the camera, which does not move/);
  await says('  pos 90 -1 0\n  label Hi\n', /outside of what the camera sees/);
  await says('  pos 0 -4.5 -100\n  label Hi\n', /pixels high on a view 600 high, too small to read.*font \d/);
});

test('check: K331 is quiet where a word can be seen, or may come to be', async () => {
  const wall = 'entity wall\n  pos -6 -4 -5\n  box 12 4 1\n  solid\n', quiet = async (text: string): Promise<void> => assert.deepEqual(await check(text), [], text);
  await quiet(`${wall}entity it\n  pos -1 -3.4 -3.98\n  box 2 2.8 0.05\n  sprite image=p.svg flat=1\n${EYE}`);
  await quiet(`${wall}entity tree\n  pos 0 -3 -2\n  box 2 3\n  sprite image=p.svg\nentity floor\n  pos -9 0 -9\n  box 18 1 18\n  solid\n${EYE}`);
  // One side of a board is in the wall, and the camera is on that side: a walker may come round to the other.
  const board = `${wall}entity it\n  pos -1 -3 -5.05\n  box 2 2 0.2\n  label Hi flat=1\n`;
  assert.equal((await check(`${board}${EYE}`)).length, 1);
  await quiet(`${board}entity cam\n  pos 0 -1 0\n  vel\n  ctrl 5 0 xz\n  eye 0 -4 10\n`);
  // Words wider than the pillar they stand in are seen on both sides of it.
  await quiet(`entity pillar\n  pos -0.5 -4 -0.5\n  box 1 4 1\n  solid\nentity it\n  pos 0 -2 0\n  label A_long_name_here\n${EYE}`);
  // The camera moves, or can be turned: what it does not see now it may later.
  const far = 'entity it\n  pos 0 -1 30\n  label Hi\n';
  await quiet(`${far}entity cam\n  pos 0 -1 0\n  vel\n  ctrl 5 0 xz\n  eye 0 -4 10\n`);
  await quiet(`${far}entity cam\n  pos 0 -1 0\n  eye 0 -4 10 drag=1\n`);
  // The thing moves, or what hides it may go.
  await quiet(`entity it\n  pos 0 -1 30\n  vel 0 0 -5\n  label Hi\n${EYE}`);
  await quiet(`entity door\n  pos -6 -4 -5\n  box 12 4 1\n  solid\nentity it\n  pos 2 -2 -4.5\n  label Hi\nentity t\n  timer 2 go despawn:door\n${EYE}`);
  await quiet(readFileSync(SCENE, 'utf8'));
  await quiet(readFileSync(WALK, 'utf8'));
  assert.match((await command('check', { scene: `entity a\n  pin pos\n  label Hi\n${EYE}` })).text, /K310 .*'pin pos' but no 'pos' or 'parent'/);
});

test('sign: the demo proof/demos/waypoints is walked to its end, in Lite', async () => {
  const dir = root('proof/demos/waypoints');
  assert.match((await command('check', { file: dir, edition: 'lite' })).text, /edition=lite warnings=0/);
  assert.match((await command('test', { file: dir })).text, /^walk\.kiln ok tick=1240 hash=[0-9a-f]{8} passed=6 failed=0$/m);
});

/** The share of pixels that differ by more than 8 of 255 in a channel. */
function apart(a: Picture, b: Picture): number {
  let n = 0;
  for (let i = 0; i < a.rgba.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(a.rgba[i + k] - b.rgba[i + k]) > 8)) n++;
  return n / (a.width * a.height);
}

test('sign: WebGPU and WebGL2 draw the same picture', { skip }, async () => {
  for (const [scene, tick] of [[SCENE, 20], [WALK, 0]] as const) {
    const [a, b] = [await look(scene, { tick, width: 960, height: 600, query: 'renderer=webgpu', browser }), await look(scene, { tick, width: 960, height: 600, query: 'renderer=webgl2', browser })];
    assert.deepEqual([a.renderer, b.renderer, a.errors, b.errors], ['webgpu', 'webgl2', [], []]);
    assert.ok(apart(a.picture, b.picture) < 0.01, `${scene}: ${(apart(a.picture, b.picture) * 100).toFixed(2)}% of the pixels differ`);
  }
});

test('sign: the display list is the picture', { skip }, async () => {
  // A machine with no font for Hangul (the Linux CI) draws an empty box of another width for it, and there is nothing to hold
  // the list to: there the same scenes are compared with a Latin letter for each. Where there is one, they are as written.
  const page = await browser.open('about:blank'), wide = await page.eval<number>("(() => { const g = document.createElement('canvas').getContext('2d'); g.font = '600 100px ui-monospace, Consolas, monospace'; return g.measureText('\uac00').width / 100; })()");
  await page.close();
  const drawable = (scene: string): string => {
    if (wide > 0.8) return scene;
    const dir = temp(), from = dirname(scene);
    for (const f of readdirSync(from)) if (/\.(svg|input|kiln)$/.test(f)) writeFileSync(join(dir, f), readFileSync(join(from, f), 'utf8').replace(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/g, 'n'));
    return join(dir, basename(scene));
  };
  for (const [scene, ticks, least] of [[SCENE, [0, 20], 12], [WALK, [0, 460], 4]] as const) for (const a of await agreed(drawable(scene), browser, [...ticks])) {
    assert.ok(a.points > 3000 && a.texts >= least, `${a.points} points, ${a.texts} texts`);
    assert.ok(a.bad <= a.points * 0.002 && !a.badTexts, `${scene} at ${a.tick}: ${JSON.stringify(a.parted)}`);
  }
});

test('sign: post effects, an environment behind and temporal upscaling leave the words as they are', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-sign-')), env = readdirSync(root('examples')).find((f) => f.endsWith('.env.png') && f !== 'viewer.env.png')!;
  copyFileSync(root(`examples/${env}`), join(dir, 'sky.env.png'));
  const inked = async (sky: string): Promise<number> => {
    writeFileSync(join(dir, 'a.kiln'), `entity a\n  pos 0 -1 0\n  label WORDS #ff00ff\n  font 2\nentity sky\n  sky ${sky}\nentity cam\n  pos 0 -1 0\n  eye 0 -1 8\n`);
    const l = await look(join(dir, 'a.kiln'), { width: 480, height: 300, query: 'renderer=webgpu', browser });
    assert.deepEqual([l.renderer, l.errors], ['webgpu', []], sky);
    let n = 0;
    for (let i = 0; i < l.picture.rgba.length; i += 4) if (l.picture.rgba[i] > 180 && l.picture.rgba[i + 1] < 90 && l.picture.rgba[i + 2] > 180) n++;
    return n;
  };
  const plain = await inked('#87b5e8 fog=200');
  assert.ok(plain > 1000, `${plain} pixels of ink`);
  for (const sky of ['env=sky.env.png', 'bloom=0.5', 'ao=1', 'taa=1', 'taa=0.6', 'dof=8', 'cascades=3', 'bloom=0.4 ao=1 taa=0.7 env=sky.env.png']) {
    const n = await inked(`#87b5e8 fog=200 ${sky}`);
    assert.ok(n > plain * 0.8 && n < plain * 1.2, `sky ${sky}: ${n} pixels of ink, ${plain} without`);
  }
});

test('sign: a picture of another site is drawn by its leave; without it that is said, its box is drawn, and the rest of the scene goes on', { skip }, async () => {
  for (const leave of [false, true]) {
    const other = await listen((url) => (url.endsWith('p.svg') ? { path: 'p.svg', body: readFileSync(root('tests/parts/sign/poster.svg')) } : undefined), leave ? { 'access-control-allow-origin': '*' } : {});
    try {
      const dir = temp();
      writeFileSync(join(dir, 'a.kiln'), `entity a\n  pos -3 -2 0\n  box 2 2\n  sprite color=red image=${other.url}p.svg\nentity b\n  pos 2 -1 0\n  label WORDS #ff00ff\n  font 1.5\n${EYE}`);
      for (const r of ['webgpu', 'webgl2']) {
        const l = await look(join(dir, 'a.kiln'), { width: 480, height: 300, query: `renderer=${r}`, browser }), n = [0, 0];
        const said = l.errors.filter((e) => /does not let a 3D scene use it/.test(e)).length;
        assert.ok(leave ? !l.errors.length : said === 1, `${r}: ${l.errors}`);
        for (let i = 0; i < l.picture.rgba.length; i += 4) { const [x, y, z] = l.picture.rgba.subarray(i, i + 3); if (x > 60 && y < 40 && z < 40) n[0]++; if (x > 180 && y < 90 && z > 180) n[1]++; }
        assert.ok((leave ? n[0] < 50 : n[0] > 500) && n[1] > 200, `${r}: ${n[0]} pixels of its box, ${n[1]} of the words`);
      }
    } finally { other.close(); }
  }
});

const temp = (): string => mkdtempSync(join(tmpdir(), 'kiln-sign-'));
test('build: a game with none of it carries none of it, and one with it draws it', { skip }, async () => {
  const three = (body: string): boolean => signed([['a.kiln', `${body}${EYE}`]], true);
  assert.deepEqual([three('entity a\n  pin top\n  label Score_%\n  tally coin 3 1\n'), three('entity a\n  pos 0 0\n  sprite mesh=a.glb\n'), signed([['a.kiln', 'entity a\n  pos 0 0\n  label Hi\n  sprite image=a.svg\n']], false), signed([['a.ts', "k.system((w) => { w.get(1, 'label').text = 'x'; });"]], true)], [false, false, false, false]);
  assert.deepEqual([three('entity a\n  pos 0 0\n  label Hi\n'), three('entity a\n  pos 0 0\n  sprite image=a.svg\n'), three('entity a\n  pos 0 0\n  pin edge\n  label Hi\n'), signed([['a.ts', "k.system((w) => { w.add(1, 'label', { text: 'x', color: 'white' }); });"]], true)], [true, true, true, true]);
  const out = temp(), made = build(WALK, out);
  assert.ok(made.parts.includes('sign') && made.written.includes('engine/web/sign.js') && made.written.includes('engine/src/sign.js'));
  const none = temp(), dir = temp();
  copyFileSync(root('examples/roll3d.kiln'), join(dir, 'roll3d.kiln'));
  const bare = build(join(dir, 'roll3d.kiln'), none);
  assert.ok(!bare.parts.includes('sign') && !bare.written.some((f) => /sign\.js/.test(f)));
  for (const f of bare.written.filter((f) => /^engine\/(web|src)\//.test(f))) assert.ok(!/sign\.js|\bflat\b.*'int'/.test(readFileSync(join(none, f), 'utf8')), `${f} names the part`);
  // The built game, in either renderer, is the picture `play` gives.
  const site = await host(out);
  try {
    for (const r of ['webgpu', 'webgl2']) {
      const page = await browser.open(`${site.url}?paused&offscreen&renderer=${r}`, { width: 640, height: 400 });
      const got = await page.eval<{ hash: string; renderer: string; spots: number }>(`(async () => { for (let i = 0; i < 200 && !window.kiln; i++) await new Promise((r) => setTimeout(r, 50)); const hash = kiln.runTo(20), s = await kiln.shot();
        const im = new Image(); im.src = s.png; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let spots = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 215 && d[i + 1] > 170 && d[i + 2] < 90) spots++; return { hash, renderer: s.renderer, spots }; })()`);
      assert.equal(got.renderer, r);
      assert.equal(got.hash, run(readFileSync(WALK, 'utf8'), { ticks: 20 }).hash);
      assert.ok(got.spots > 40, `${r}: ${got.spots} pixels of the golden name`);
      await page.close();
    }
  } finally { site.close(); }
});
