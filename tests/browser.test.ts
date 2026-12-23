// What the player does in a real browser. These ran by hand before; here a headless
// Chrome does them on every push. Without a browser on the machine they are skipped.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser, Page } from '../src/chrome.ts';
import { GPU_SWITCHES, look, openPlayer } from '../src/look.ts';
import { Game, Player } from '../src/prove.ts';
import { Requests, type Site, host, listen, openSite, started } from './site.ts';
import { compare, decodePng, encodePng, summarize } from '../src/png.ts';
import type { Picture } from '../src/png.ts';

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

test('png: a picture survives encode and decode, and compare counts what changed', () => {
  const rgba = new Uint8Array(4 * 3 * 4);
  for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37) & 255;
  const a = { width: 4, height: 3, rgba };
  const b = decodePng(encodePng(a));
  assert.deepEqual([b.width, b.height, Array.from(b.rgba)], [4, 3, Array.from(rgba)]);
  assert.deepEqual(compare(a, b), { sameSize: true, changed: 0, worst: 0 });

  const moved = { width: 4, height: 3, rgba: rgba.slice() };
  moved.rgba[0] += 5;   // inside the tolerance
  moved.rgba[4] += 40;  // outside it
  assert.deepEqual(compare(a, moved), { sameSize: true, changed: 1 / 12, worst: 40 });
  assert.equal(compare(a, { width: 3, height: 4, rgba }).sameSize, false);

  const flat = { width: 2, height: 2, rgba: new Uint8Array(16).fill(20) };
  assert.equal(summarize(flat).box, null);
});

/** Whether a colour ('r,g,b') is what is behind a 2D scene: dark blue, lighter above than below (web/player.ts `back`). */
const behind = (c: string): boolean => c.split(',').every((v, k) => +v >= [20, 23, 31][k] && +v <= [38, 47, 67][k]);

test('browser: a press keeps the place it was made at when the pointer moves on in the same tick, as src/prove.ts has it', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-press-')), file = join(dir, 'p.kiln');
  writeFileSync(join(dir, 'p.ts'), "export default (k) => { k.system((w) => { if (w.pointer && w.on('mouse')) w.emit('at'); }); };\n");
  writeFileSync(file, 'world hz=60\nuse ./p.ts\nentity board\n  pos 0 0\n  box 10 10\n  sprite color=#335577\n');
  const [A, B, C] = [[400, 200], [500, 260], [620, 320]];
  // [ticks to run first, what the hand does in that one tick]
  const turns: [number, [string, number[]?][]][] = [
    [2, [['move', A]]], [4, [['down', A], ['move', B], ['move', C]]], [7, [['up']]],
    [9, [['down', B], ['move', C], ['up']]], [12, [['move', A]]], [14, [['down', B], ['move', A]]], [17, [['up'], ['move', C]]], [20, [['move', A], ['down', B]]], [21, [['move', C]]], [23, [['up']]],
  ];
  const player = await openPlayer(file, { browser, width: 960, height: 540 });
  try {
    const r = await player.page.eval<{ log: string; size: number[] }>(`(() => {
      const view = document.getElementById('view'), box = view.getBoundingClientRect();
      const on = (type, [x, y] = [0, 0]) => (type === 'pointerup' ? window : view).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: box.left + x, clientY: box.top + y }));
      for (const [t, acts] of ${JSON.stringify(turns)}) { kiln.runTo(t); for (const [what, at] of acts) on('pointer' + what, at); }
      kiln.runTo(26);
      return { log: kiln.inputLog(), size: [view.clientWidth, view.clientHeight] };
    })()`);
    const p = Player.open(await Game.open(dir), { width: r.size[0], height: r.size[1] });
    for (const [t, acts] of turns) {
      while (p.world.tick < t) p.frame();
      for (const [what, at] of acts) if (what === 'move') p.move(at![0], at![1]); else if (what === 'down') p.mouseDown(at![0], at![1]); else p.mouseUp(0, 0);
    }
    while (p.world.tick < 26) p.frame();
    assert.equal(r.log, p.evidence().segments.at(-1)!.input.trimEnd());
    const lines = r.log.split('\n'), first = lines.indexOf('4 mouse down');
    assert.ok(first > 0 && lines.includes(lines.find((l) => l.startsWith('2 pointer '))!) && !lines.some((l) => l.startsWith('4 pointer ')) && lines.some((l) => l.startsWith('5 pointer ')), r.log);
  } finally { await player.close(); }
});

test('browser: a press before the first frame goes in where it was made', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-early-')), file = join(dir, 'p.kiln');
  writeFileSync(join(dir, 'p.ts'), "export default (k) => { k.system((w) => { if (w.pointer && w.on('mouse')) w.emit('at'); }); };\n");
  writeFileSync(file, 'world hz=60\nuse ./p.ts\nentity board\n  pos 0 0\n  box 10 10\n  sprite color=#335577\n');
  // The page asks for its first frame once all its listeners are there: the press is put just before that frame.
  const init = `{ const raf = window.requestAnimationFrame.bind(window); let first = true;
    window.requestAnimationFrame = (f) => raf(!first || f.name !== 'frame' ? f : (first = false, (t) => {
      const view = document.getElementById('view'), box = view.getBoundingClientRect();
      window.early = [view.clientWidth, view.clientHeight];
      view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: box.left + 400, clientY: box.top + 200 }));
      f(t);
    })); }`;
  const early = new Proxy(browser, { get: (b, k) => k === 'open' ? (url: string, view: { width: number; height: number }, o: { init?: string }) => b.open(url, view, { ...o, init: `${o.init ?? ''};${init}` }) : Reflect.get(b, k) });
  const player = await openPlayer(file, { browser: early, width: 960, height: 540 });
  try {
    const r = await player.page.eval<{ log: string; size: number[] }>(`(async () => { for (let i = 0; i < 500 && !window.early; i++) await new Promise((r) => setTimeout(r, 10)); kiln.runTo(kiln.world.tick + 2); return { log: kiln.inputLog(), size: window.early }; })()`);
    const p = Player.open(await Game.open(dir), { width: r.size[0], height: r.size[1] });
    p.mouseDown(400, 200).wait(0.1);
    const place = (log: string): string | undefined => /pointer (\S+ \S+)/.exec(log)?.[1];
    assert.equal(place(r.log), place(p.evidence().segments.at(-1)!.input));
  } finally { await player.close(); }
});

test('browser: every example replays to the same hash as headless', { skip }, async () => {
  for (const line of readFileSync(ex('HASHES'), 'utf8').trim().split('\n')) {
    const [, scene, tick, hash] = /^(\S+) tick=(\d+) hash=(\w+)/.exec(line)!;
    const player = await openPlayer(ex(scene), { inputFile: ex(scene.replace(/\.kiln$/, '.input')), browser });
    try {
      assert.equal(await player.page.eval(`kiln.runTo(${tick})`), hash, scene);
      assert.deepEqual(player.page.errors(), [], scene);
    } finally { await player.close(); }
  }
});

test('browser: a 2D scene is drawn, and look reports what is in the frame', { skip }, async () => {
  const seen = await look(ex('maze.kiln'), { browser });
  const s = summarize(seen.picture);
  assert.equal(seen.renderer, '2d');
  assert.ok(s.drawn > 0.1 && s.drawn < 0.9, `drawn ${s.drawn}`);
  assert.ok(s.colors >= 4, `colors ${s.colors}`);
  assert.deepEqual(seen.errors, []);
});

test('browser: WebGPU is the 3D renderer when the browser has it, and draws what WebGL2 draws', { skip }, async () => {
  const at = { tick: 120, inputFile: ex('arena3d.input'), browser };
  const chosen = await look(ex('arena3d.kiln'), at);
  const gl = await look(ex('arena3d.kiln'), { ...at, query: 'renderer=webgl2' });
  assert.equal(gl.renderer, 'webgl2');
  assert.deepEqual(gl.errors, []);
  if (chosen.renderer !== 'webgpu') return; // this browser has no WebGPU; the fallback was just checked
  assert.deepEqual(chosen.errors, []);
  // Same scene, same camera, same lighting model: only edge pixels may differ.
  const d = compare(gl.picture, chosen.picture);
  assert.ok(d.sameSize && d.changed < 0.01, `WebGPU differs from WebGL2 in ${(d.changed * 100).toFixed(2)}% of pixels`);
});

// Checks take their pictures from a texture. This one covers what a player sees instead:
// the WebGPU canvas itself has to show that same frame.
// Under Chrome's software adapter (SwiftShader) presenting to a WebGPU canvas loses the device: on
// ubuntu-latest from the start, and on GitHub's Windows image since Chrome 159 (20261213.340) gave it
// that adapter; Chrome 158 there gave none, so this test fell back to WebGL2 (spikes/RESULTS.md;
// `node spikes/webgpu/probe.ts canvas` shows it without the engine). There is no canvas to check then.
// Only that is let off: a software adapter, and the page saying the device was lost.
type Adapter = { fallback?: boolean; architecture?: string; browser?: string } | null;
const presentLost = async (page: { errors(): string[] }, adapter: Adapter, error: unknown): Promise<string | false> => {
  if (!adapter?.fallback) return false;
  for (let i = 0; i < 20 && !page.errors().some((e) => e.includes('webgpu: device lost')); i++) await new Promise((ok) => setTimeout(ok, 50));
  const lost = page.errors().some((e) => e.includes('webgpu: device lost')) || /Instance reference no longer exists/.test(String(error));
  return lost && `presenting a WebGPU canvas lost the device on the software adapter (${adapter.architecture}, ${adapter.browser})`;
};
test('browser: the WebGPU canvas shows the frame that checks read', { skip }, async (t) => {
  // Which adapter, asked in a page that presents nothing: once a canvas has lost the device, its page may get none.
  const probe = await openPlayer(ex('arena3d.kiln'), { browser, closePage: true });
  const adapter = await probe.page.eval<Adapter>(`navigator.gpu?.requestAdapter().then((a) => a && {
    fallback: a.info?.isFallbackAdapter ?? a.isFallbackAdapter, architecture: a.info?.architecture,
    browser: /(Chrome|Edg)\\/[\\d.]+/.exec(navigator.userAgent)?.[0] }) ?? null`).finally(() => probe.close());
  const player = await openPlayer(ex('arena3d.kiln'), { inputFile: ex('arena3d.input'), browser, onscreen: true, query: 'renderer=webgpu' });
  try {
    let shots: { renderer: string; canvas: string; read: string };
    try {
      shots = await player.page.eval(`(async () => {
        const first = await kiln.shot();
        kiln.runTo(120);
        const canvas = document.getElementById('view3d').toDataURL('image/png');
        return { renderer: first.renderer, canvas, read: (await kiln.shot()).png };
      })()`);
    } catch (error) {
      const why = await presentLost(player.page, adapter, error);
      if (why) return t.skip(why);
      throw new Error(`${error} (adapter ${JSON.stringify(adapter)}; page errors ${JSON.stringify(player.page.errors())})`);
    }
    if (shots.renderer !== 'webgpu') return; // no WebGPU here
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    const d = compare(png(shots.canvas), png(shots.read));
    assert.ok(d.sameSize && d.changed < 0.001, `canvas and texture differ in ${(d.changed * 100).toFixed(2)}% of pixels`);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

for (const renderer of ['webgl2', 'webgpu']) test(`browser: a 3D scene is drawn by ${renderer}, with its meshes`, { skip }, async () => {
  const seen = await look(ex('arena3d.kiln'), { browser, query: `renderer=${renderer}` });
  // Asking for a renderer the browser lacks leaves the 2D view; nothing to check then.
  if (seen.renderer !== renderer) return;
  assert.ok(summarize(seen.picture).drawn > 0.1);
  assert.deepEqual(seen.errors, []);

  // A mesh that fails to draw falls back to its box. The gem and the spire are meshes and
  // are in view by tick 120 of the recorded run, so the frame has to change without them.
  const player = await openPlayer(ex('arena3d.kiln'), { inputFile: ex('arena3d.input'), browser, query: `renderer=${renderer}` });
  try {
    const shots = await player.page.eval<{ mesh: string; box: string }>(`(async () => {
      kiln.runTo(120);
      const mesh = (await kiln.shot()).png;
      for (const id of kiln.world.query('sprite')) kiln.world.get(id, 'sprite').mesh = '';
      return { mesh, box: (await kiln.shot()).png };
    })()`);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(png(shots.mesh), png(shots.box)).changed > 0.001, 'meshes made no difference to the frame');
  } finally { await player.close(); }
});

test('browser: labels are drawn', { skip }, async () => {
  const player = await openPlayer(ex('level1.kiln'), { browser });
  try {
    const shots = await player.page.eval<{ on: string; off: string }>(`(async () => {
      const on = (await kiln.shot()).png;
      for (const id of kiln.world.query('label')) kiln.world.get(id, 'label').text = '';
      return { on, off: (await kiln.shot()).png };
    })()`);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(png(shots.on), png(shots.off)).changed > 0.001, 'labels made no difference to the frame');
  } finally { await player.close(); }
});

test('browser: painted tiles are drawn in their colors and images, in 2D and as colors in 3D', { skip }, async () => {
  const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  // Share of the picture within a little of one color.
  const share = (p: { width: number; height: number; rgba: Uint8Array }, [r, g, b]: number[]): number => {
    let n = 0;
    for (let i = 0; i < p.rgba.length; i += 4) if (Math.abs(p.rgba[i] - r) < 6 && Math.abs(p.rgba[i + 1] - g) < 6 && Math.abs(p.rgba[i + 2] - b) < 6) n++;
    return n / (p.width * p.height);
  };
  const seen = await look(ex('garden.kiln'), { browser });
  assert.deepEqual(seen.errors, []);
  // The map is 12 cells wide: 8 of them are water (steelblue), 2 bridge (peru), 34 hedge, and 40 grass
  // (an image, mostly one green), four of those under the hero and the flowers.
  const box = summarize(seen.picture).box!, cell = ((box.x1 - box.x0 + 1) / 12) ** 2 / (seen.picture.width * seen.picture.height);
  for (const [name, color, cells] of [['water', [70, 130, 180], 8], ['bridge', [205, 133, 63], 2], ['hedge', [0x2f, 0x6f, 0x4f], 34], ['grass', [0x3f, 0x8f, 0x4a], 35]] as const) {
    const got = share(seen.picture, [...color]) / cell;
    assert.ok(got > cells * 0.9 && got < cells * 1.1, `${name}: ${got.toFixed(1)} cells of its color, expected about ${cells}`);
  }
  assert.equal(share(seen.picture, [0x3a, 0x40, 0x4b]), 0, 'a cell kept the unpainted wall color');

  for (const renderer of ['webgl2', 'webgpu']) {
    const player = await openPlayer(ex('crypt3d.kiln'), { browser, query: `renderer=${renderer}` });
    try {
      const shots = await player.page.eval<{ renderer: string; plain: string; red: string }>(`(async () => {
        const plain = await kiln.shot();
        for (const id of kiln.world.query('tiles')) kiln.world.get(id, 'tiles').paint = '#:red';
        return { renderer: plain.renderer, plain: plain.png, red: (await kiln.shot()).png };
      })()`);
      if (shots.renderer !== renderer) continue; // this browser lacks it
      const plain = png(shots.plain), red = png(shots.red);
      const reddish = (p: typeof red): number => {
        let n = 0;
        for (let i = 0; i < p.rgba.length; i += 4) if (p.rgba[i] > 90 && p.rgba[i] > 3 * p.rgba[i + 1] && p.rgba[i] > 3 * p.rgba[i + 2]) n++;
        return n / (p.width * p.height);
      };
      assert.ok(reddish(red) > 0.05 && reddish(plain) < 0.005, `${renderer}: red walls cover ${reddish(red).toFixed(3)} of the frame (unpainted ${reddish(plain).toFixed(3)})`);
    } finally { await player.close(); }
  }
});

test('browser: touch buttons become input, and each event asks for a tone', { skip }, async () => {
  const player = await openPlayer(ex('maze.kiln'), { browser, query: 'pad' });
  try {
    const log = await player.page.eval<string>(`(() => {
      const button = document.querySelector('#pad button[data-action="right"]');
      if (document.getElementById('pad').hidden || !button) return 'pad is hidden';
      button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      kiln.runTo(5);
      button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return kiln.inputLog();
    })()`);
    assert.equal(log, '0 right down\n5 right up');
  } finally { await player.close(); }

  const replay = await openPlayer(ex('level1.kiln'), { inputFile: ex('level1.input'), browser });
  try {
    const counts = await replay.page.eval<{ beeps: number; events: number }>(`(() => { kiln.runTo(600); return { beeps: kiln.beeps(), events: kiln.world.events.length }; })()`);
    assert.ok(counts.events > 0, 'the replay raised no events');
    assert.equal(counts.beeps, counts.events);
  } finally { await replay.close(); }
});

test('browser: a gamepad becomes input: d-pad, stick past half way, buttons a and b', { skip }, async () => {
  const player = await openPlayer(ex('maze.kiln'), { browser });
  try {
    const log = await player.page.eval<string>(`(() => {
      // A pad in the standard layout; the test moves its stick and presses its buttons.
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [null, pad];
      kiln.runTo(1);
      pad.buttons[15].pressed = true;
      kiln.runTo(5);
      pad.buttons[15].pressed = false;
      pad.axes[0] = 0.4;
      kiln.runTo(8);
      pad.axes[0] = -0.9;
      pad.axes[1] = 0.7;
      pad.buttons[0].pressed = true;
      kiln.runTo(12);
      pad.axes[0] = pad.axes[1] = 0;
      pad.buttons[0].pressed = false;
      pad.buttons[1].pressed = true;
      kiln.runTo(15);
      pad.buttons[12].pressed = true;
      navigator.getGamepads = () => [];
      kiln.runTo(20);
      return kiln.inputLog();
    })()`);
    assert.equal(log, ['1 right down', '5 right up', '8 left down', '8 down down', '8 a down', '12 left up', '12 down up', '12 a up', '12 b down', '15 b up'].join('\n'));
    // What the pad did replays headless to the hash the player reached.
    const live = await player.page.eval<string>('kiln.hash()');
    const { run } = await import('../src/run.ts');
    assert.equal(live, run(readFileSync(ex('maze.kiln'), 'utf8'), { input: `${log}\n`, ticks: 20 }).hash);
  } finally { await player.close(); }
});

test('browser: a pad in full: the stick and a trigger as analog input, a remapped button, rumble, Start pausing', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pad-'));
  const scene = `world hz=60
entity hero
  pos 0 0
  box 1 1
  vel
  ctrl 6
  pad map=a:2,pause:9 rumble=coin:0.7:0.25
  sprite color=#ffffff
entity coin
  pos 2 0
  box 1 1
  trigger hero coin despawn-self
  sprite color=#ffff00
`;
  writeFileSync(join(dir, 'pad.kiln'), scene);
  const player = await openPlayer(join(dir, 'pad.kiln'), { browser });
  try {
    const got = await player.page.eval<{ log: string; felt: unknown[]; paused: number; x: number; hash: string; tick: number }>(`(() => {
      const felt = [];
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: { playEffect: (kind, o) => { felt.push([kind, o.duration, o.strongMagnitude]); return Promise.resolve('complete'); } } };
      navigator.getGamepads = () => [pad];
      let paused = 0;
      document.getElementById('pause').addEventListener('click', () => paused++);
      kiln.runTo(1);
      pad.axes[0] = 0.4;                                   // past the dead zone, under half way: a slow walk, no key
      kiln.runTo(4);
      pad.buttons[7].value = 0.6;                          // the right trigger
      pad.buttons[2].pressed = true;                       // X, which the map makes a
      kiln.runTo(8);
      pad.buttons[2].pressed = false;
      pad.buttons[0].pressed = true;                       // A is nothing now
      pad.axes[0] = 1;
      kiln.runTo(60);
      pad.buttons[9].pressed = true;                       // Start: the page's pause, not enter
      kiln.runTo(61);
      // Asked now: unpaused by Start, the page's own loop goes on from here.
      return { log: kiln.inputLog(), felt, paused, x: kiln.world.get(0, 'vel').x, hash: kiln.hash(), tick: kiln.world.tick };
    })()`);
    assert.equal(got.log, ['1 pad 0.25 0 0 0', '4 pad 0.25 0 0 0.5', '4 a down', '8 pad 1 0 0 0.5', '8 a up', '8 right down'].join('\n'));
    assert.deepEqual(got.felt, [['dual-rumble', 250, 0.7]], 'the coin rumbled once');
    assert.equal(got.paused, 1);
    assert.equal(got.x, 6 * 65536);
    // What the pad did replays headless to the hash the player reached.
    const { run } = await import('../src/run.ts');
    assert.equal(got.tick, 61);
    assert.equal(got.hash, run(scene, { input: `${got.log}\n`, ticks: 61 }).hash);
  } finally { await player.close(); }
});

test('browser: a scene with sound plays its samples on their events and loops its music', { skip }, async () => {
  const player = await openPlayer(ex('level1.kiln'), { inputFile: ex('level1.input'), browser });
  try {
    // Nothing sounds before a key; the key starts the music, and events start their samples.
    const heard = await player.page.eval<{ before: string[]; woke: string[]; after: string[]; events: string[] }>(`(async () => {
      const before = await kiln.sounds();
      dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
      const woke = [...await kiln.sounds()];
      kiln.runTo(200);
      return { before, woke, after: await kiln.sounds(), events: kiln.world.events.map((e) => e.name) };
    })()`);
    assert.deepEqual(heard.before, []);
    assert.deepEqual(heard.woke, ['tune.wav']);
    assert.deepEqual(heard.events, ['coin', 'coin', 'stairs', 'load']);
    assert.deepEqual(heard.after, ['tune.wav', 'coin.wav', 'coin.wav', 'door.wav']);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }

  // The page above reached the stairs, whose `load` opens the next scene 0.6 s later: a call still
  // running in it then fails ("Inspected target navigated or closed"). The rest is asked of a page
  // of the same scene that stays at tick 0, and so stays where it is.
  const still = await openPlayer(ex('level1.kiln'), { browser });
  try {
    // What comes out, rendered to a buffer instead of a speaker: the peak of each stretch of time.
    const mix = (c: string, act = ''): Promise<number[]> => still.page.eval<number[]>(`(async () => {
      const { makeSounds } = await import('./engine/web/audio.ts');
      const ctx = new OfflineAudioContext(1, 24000, 8000);
      const s = makeSounds(ctx, new URL('game/', location.href), ${c});
      await s.ready;
      s.play('coin');
      s.play('nothing');
      ${act}
      const data = (await ctx.startRendering()).getChannelData(0);
      const peak = (from, to) => Math.round(100 * data.slice(from * 8000, to * 8000).reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      return [peak(0, 0.2), peak(0.25, 1), peak(2.05, 2.5)];
    })()`);
    // coin.wav peaks near 90/128 and lasts 0.2 s; tune.wav peaks near 50/128, lasts 2 s and loops.
    const [sample, tail, later] = await mix(`{ on: 'coin:coin.wav', music: '', vol: 65536, mvol: 65536 }`);
    assert.ok(sample > 55 && sample <= 71, `sample peak ${sample}`);
    assert.deepEqual([tail, later], [0, 0]);
    const half = await mix(`{ on: 'coin:coin.wav', music: '', vol: 32768, mvol: 65536 }`);
    assert.ok(Math.abs(half[0] * 2 - sample) <= 2, `vol=0.5 gives ${half[0]} against ${sample}`);
    const tune = await mix(`{ on: '', music: 'tune.wav', vol: 65536, mvol: 65536 }`);
    assert.ok(tune[1] > 25 && tune[1] <= 40 && tune[2] > 25, `music peaks ${tune}, the last one after its first pass`);
    assert.deepEqual(await mix(`{ on: 'coin:coin.wav', music: 'tune.wav', vol: 65536, mvol: 0 }`), [sample, 0, 0]);
    assert.deepEqual(await mix(`{ on: 'coin:coin.wav', music: 'tune.wav', vol: 65536, mvol: 65536 }`, 's.mute(true);'), [0, 0, 0]);
    // A file that is not there is reported and silent; the rest plays.
    assert.deepEqual(await mix(`{ on: 'coin:coin.wav,nothing:nope.wav', music: '', vol: 65536, mvol: 65536 }`), [sample, 0, 0]);
    assert.match(still.page.errors().join('\n'), /sound nope\.wav: 404/);
    // Each sample its own volume, pitch, bus and place; a stereo buffer, the peak of each side.
    const two = (c: string, act: string, from = 'null'): Promise<number[]> => still.page.eval<number[]>(`(async () => {
      const { makeSounds } = await import('./engine/web/audio.ts');
      const ctx = new OfflineAudioContext(2, 24000, 8000);
      const s = makeSounds(ctx, new URL('game/', location.href), ${c}, ${from});
      await s.ready;
      ${act}
      const b = await ctx.startRendering(), l = b.getChannelData(0), r = b.getChannelData(1);
      const peak = (d, from, to) => Math.round(100 * d.slice(from * 8000, to * 8000).reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      return [peak(l, 0, 0.1), peak(r, 0, 0.1), peak(l, 0.1, 0.2), peak(l, 0.25, 0.6), peak(l, 1.2, 2.9)];
    })()`);
    const at = (on: string, more = '', act = "s.play('coin', 7, () => ({ pan: -1, gain: 1 }));"): Promise<number[]> => two(`{ on: '${on}', music: '', vol: 65536, mvol: 65536${more} }`, act);
    const [l1, r1, late1] = await at('coin:coin.wav');
    assert.ok(Math.abs(l1 - r1) <= 1 && late1 > 20, `a plain sample is in the middle and lasts 0.2 s: ${l1} ${r1} ${late1}`);
    const quiet = await at('coin:coin.wav@0.5');
    assert.ok(Math.abs(quiet[0] * 2 - l1) <= 2, `@0.5 halves it: ${quiet[0]} against ${l1}`);
    const fast = await at('coin:coin.wav^2');
    assert.ok(fast[0] > 20 && fast[2] === 0, `^2 plays it in half the time: ${fast}`);
    const left = await at('coin:coin.wav!');
    assert.ok(left[0] > 20 && left[1] === 0, `! with the event at the left of the view: only the left side, ${left}`);
    const far = await at('coin:coin.wav!', '', "s.play('coin', 7, () => ({ pan: 1, gain: 0.25 }));");
    assert.ok(far[0] === 0 && Math.abs(far[1] * 4 - l1) <= 4, `far off to the right: a quarter, on the right ${far}`);
    const bus = await at('coin:coin.wav#ui', ", buses: 'ui:0.5'");
    assert.ok(Math.abs(bus[0] * 2 - l1) <= 2, `bus ui at 0.5 halves it: ${bus[0]}`);
    // A spread of pitch is drawn from the tick: the same tick plays at the same rate, another tick at another.
    const rates = await still.page.eval<number[]>(`(async () => {
      const { makeSounds } = await import('./engine/web/audio.ts');
      const s = makeSounds(new OfflineAudioContext(1, 800, 8000), new URL('game/', location.href), { on: 'coin:coin.wav^1.5~0.2', music: '', vol: 65536, mvol: 65536 });
      await s.ready;
      for (const t of [3, 3, 4]) s.play('coin', t);
      return s.starts.map((x) => x.rate);
    })()`);
    assert.ok(rates[0] === rates[1] && rates[0] !== rates[2] && rates.every((r) => r >= 1.5 * 0.8 && r <= 1.5 * 1.2), `rates ${rates}`);
    // tracks: an event stops the music at once, or over a fade; another starts a track; the scene before's track goes on where it was.
    const music = (more: string, act: string, from = 'null'): Promise<number[]> => two(`{ on: '', music: 'tune.wav', vol: 65536, mvol: 65536${more} }`, act, from);
    const plainTune = await music('', '');
    assert.ok(plainTune[3] > 20 && plainTune[4] > 20, `the music plays on: ${plainTune}`);
    const cut = await music(", tracks: 'over:-'", "s.play('over');");
    assert.deepEqual([cut[3], cut[4]], [0, 0], 'over:- stops it');
    // fade=1: the music comes in over a second, and goes over a second from the event at 1.5 s.
    const faded = await still.page.eval<number[]>(`(async () => {
      const { makeSounds } = await import('./engine/web/audio.ts');
      const ctx = new OfflineAudioContext(1, 24000, 8000);
      const s = makeSounds(ctx, new URL('game/', location.href), { on: '', music: 'tune.wav', vol: 65536, mvol: 65536, tracks: 'over:-', fade: 65536 });
      await s.ready;
      ctx.suspend(1.5).then(() => { s.play('over'); ctx.resume(); });
      const d = (await ctx.startRendering()).getChannelData(0);
      const peak = (from, to) => Math.round(100 * d.slice(from * 8000, to * 8000).reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      return [peak(0, 0.1), peak(1, 1.5), peak(1.9, 2.4), peak(2.6, 2.95)];
    })()`);
    assert.ok(faded[0] < faded[1] / 4 && faded[2] > 0 && faded[2] < faded[1] && faded[3] === 0, `in over a second, out over a second: ${faded}`);
    const swapped = await music(", tracks: 'boss:coin.wav'", "s.play('boss');");
    assert.ok(swapped[0] > 20 && swapped[4] > 20 && swapped[3] > 20, `boss swaps the track to coin.wav, which loops: ${swapped}`);
    const where = await still.page.eval<number[]>(`(async () => {
      const { makeSounds } = await import('./engine/web/audio.ts');
      const go = async (from) => { const s = makeSounds(new OfflineAudioContext(1, 800, 8000), new URL('game/', location.href), { on: '', music: 'tune.wav', vol: 65536, mvol: 65536, fade: 32768 }, from); await s.ready; return s.music().at; };
      return [await go({ file: 'tune.wav', at: 1.25 }), await go({ file: 'other.wav', at: 1.25 }), await go(null)];
    })()`);
    assert.deepEqual(where.map((x) => Math.round(x * 100) / 100), [1.25, 0, 0], 'the same track goes on where the scene before left it; another starts from its beginning');
  } finally { await still.close(); }

  // A scene without sound keeps the tones and never asks for the part.
  const plain = await openPlayer(ex('maze.kiln'), { browser });
  try {
    assert.deepEqual(await plain.page.eval<string[]>(`(async () => { dispatchEvent(new KeyboardEvent('keydown', { key: 'q' })); return [...await kiln.sounds(), ...performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('audio'))]; })()`), []);
  } finally { await plain.close(); }
});

// `look` draws a scene that ends (load) at the tick it ends, and the page opens the next scene 0.6 s after that tick.
test('browser: a picture that takes longer than the page stays after a load is still taken, and then the page leaves', { skip }, async () => {
  const player = await openPlayer(ex('level1.kiln'), { inputFile: ex('level1.input'), browser });
  try {
    // The sounds, which a picture waits for with everything else that is loading, take 1.5 s to come.
    const got = await player.page.eval<{ png: string; ms: number }>(`(async () => {
      const was = window.fetch;
      window.fetch = async (...a) => { await new Promise((r) => setTimeout(r, 1500)); return was(...a); };
      dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
      kiln.runTo(200);
      const t = performance.now(), { png } = await kiln.shot();
      return { png: png.slice(0, 22), ms: performance.now() - t };
    })()`);
    assert.ok(got.ms > 1000, `the picture was to take longer than 0.6 s, not ${got.ms} ms`);
    assert.equal(got.png, 'data:image/png;base64,');
    let where = '';
    for (let i = 0; i < 100 && !where.includes('level2.kiln'); i++) {
      await new Promise((r) => setTimeout(r, 50));
      try { where = await player.page.eval<string>('location.search'); } catch { /* the page is navigating */ }
    }
    assert.match(where, /scene=level2\.kiln/);
  } finally { await player.close(); }
});

test('browser: a positional sample is panned by where its entity is in the view, and fades away out of it', { skip }, async () => {
  const { mkdtempSync, writeFileSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-heard-'));
  copyFileSync(ex('coin.wav'), join(dir, 'coin.wav'));
  // A camera 10 wide on the hero at x 0..1 (its middle 0.5): left at -3.5 (off -4), right at 4.5 (off 4), far at 10.5 (off 10: 5 out of the view, half the way to silent).
  writeFileSync(join(dir, 's.kiln'), `world hz=60
entity hero
  pos 0 0
  box 1 1
  camera 10 6
entity left
  pos -4 0
  box 1 1
  timer 0.1 ping
entity right
  pos 4 0
  box 1 1
  timer 0.2 pong
entity far
  pos 10 0
  box 1 1
  timer 0.3 pang
entity audio
  sound ping:coin.wav!,pong:coin.wav!,pang:coin.wav!@0.5
`);
  const player = await openPlayer(join(dir, 's.kiln'), { browser, query: 'paused' });
  try {
    const starts = await player.page.eval<{ file: string; pan: number; gain: number }[]>(`(async () => {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
      await kiln.starts();
      kiln.runTo(30);
      return kiln.starts();
    })()`);
    assert.deepEqual(starts.map((s) => [s.pan, Math.round(s.gain * 100) / 100]), [[-0.8, 1], [0.8, 1], [1, 0.5 * 0.5]], 'left, right, and far right: half as loud 5 out of a view 10 wide, and @0.5');
  } finally { await player.close(); }
});

test('browser: pinned entities keep their place on the screen, and a click on a button is input', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-ui-'));
  // A hero the camera follows, a button in the world next to it, and three pinned boxes.
  const scene = `world hz=60
entity hero
  pos 0 0
  box 1 1
  vel 3 0
  sprite color=#ffffff
  camera 10 6
entity sign
  pos 2 -2
  box 2 1
  sprite color=#ffff00
  button sign
entity tl
  pin top-left 0.5 0.5
  box 2 1
  sprite color=#ff0000
entity br
  pin bottom-right -0.5 -0.5
  box 2 1
  sprite color=#0000ff
entity go
  pin center 0 3
  box 4 1.2
  sprite color=#00ff00
  button go despawn:tl
`;
  writeFileSync(join(dir, 's.kiln'), scene);
  // In the page: the color in the middle of a rectangle given in pinned units from a corner of the view.
  const probe = `
    const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
    const dpr = devicePixelRatio || 1, g = view.getContext('2d');
    const color = (x, y) => [...g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data].slice(0, 3).join();
    const places = { tl: [0.5 * u + u, 0.5 * u + u / 2], br: [cw - 0.5 * u - u, ch - 0.5 * u - u / 2], go: [cw / 2, ch / 2 + 3 * u] };
    const click = (x, y) => view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: view.getBoundingClientRect().left + x, clientY: view.getBoundingClientRect().top + y }));
    const seen = () => Object.fromEntries(Object.entries(places).map(([k, [x, y]]) => [k, color(x, y)]));`;
  const all = { tl: '255,0,0', br: '0,0,255', go: '0,255,0' };
  for (const [width, height] of [[960, 600], [420, 800]]) {
    const player = await openPlayer(join(dir, 's.kiln'), { browser, width, height });
    try {
      const r = await player.page.eval<{ size: number[]; at0: object; at40: object; edge: string; log: string; after: object; hash: string }>(`(() => {${probe}
        kiln.runTo(0);
        const at0 = seen();
        // The camera goes with the hero; the pinned boxes stay.
        kiln.runTo(40);
        const at40 = seen(), edge = color(places.go[0] - 2 * u - 4, places.go[1]);
        // Beside the button: nothing. On it: a tap. On the one in the world, which the camera shows left of the middle now: a tap too.
        click(places.go[0] - 2 * u - 4, places.go[1]);
        click(...places.go);
        const s = Math.min(cw / 10, ch / 6);
        click(cw / 2 + 0.5 * s, ch / 2 - 2 * s);
        kiln.runTo(42);
        return { size: [cw, ch], at0, at40, edge, log: kiln.inputLog(), after: seen(), hash: kiln.hash() };
      })()`);
      const where = `${width}x${height} (view ${r.size})`;
      assert.deepEqual(r.at0, all, where);
      assert.deepEqual(r.at40, all, where);
      assert.notEqual(r.edge, all.go, where);
      assert.equal(r.log, '40 go tap\n40 sign tap', where);
      // The button's action took the red box away; the recorded taps replay headless to the same hash.
      assert.deepEqual({ ...r.after, tl: '' }, { ...all, tl: '' }, where);
      assert.ok(behind(r.after.tl), `${where}: ${r.after.tl}`);
      const replay = run(scene, { input: `${r.log}\n`, ticks: 42 });
      assert.equal(r.hash, replay.hash, where);
      assert.deepEqual(replay.world.events.map((e) => `${e.tick} ${e.name}`), ['41 sign', '41 go']);
    } finally { await player.close(); }
  }

  // The title screen: its label is inside the button, and the key the button names presses it.
  const title = await openPlayer(ex('title.kiln'), { browser });
  try {
    const t = await title.page.eval<{ teal: number; ink: number; events: string[] }>(`(() => {${probe}
      kiln.runTo(0);
      // Inside the button's box: mostly its color, and some pixels of the label's.
      const box = g.getImageData(Math.round((cw / 2 - 2 * u) * dpr), Math.round((ch / 2 - 0.6 * u) * dpr), Math.round(4 * u * dpr), Math.round(1.2 * u * dpr)).data;
      let teal = 0, ink = 0;
      for (let i = 0; i < box.length; i += 4) { if (box[i] === 0 && box[i + 1] === 128 && box[i + 2] === 128) teal++; else if (box[i] > 180 && box[i + 1] > 180 && box[i + 2] > 180) ink++; }
      dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
      kiln.runTo(1);
      return { teal: teal / (box.length / 4), ink, events: kiln.world.events.map((e) => e.name + ' ' + e.a) };
    })()`);
    assert.ok(t.teal > 0.8 && t.ink > 20, `button: ${t.teal} of it is its color, ${t.ink} label pixels`);
    assert.deepEqual(t.events, ['start start', 'load level1.kiln']);
  } finally { await title.close(); }
});

test('browser: a grid lays out a menu; hover, press and focus show; keys, a slider, a field and the wheel are input that replays', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-menu-'));
  // A column of four controls in a pinned grid that shows three rows at a time; play has the focus.
  const scene = `entity menu
  pin center
  grid cols=1 gap=0.2 pad=0.3 show=3
  box 6 1
  sprite color=#202430
entity play
  in menu
  box 4 1.2
  sprite color=#008080
  button play
  focus
entity vol
  in menu
  box 4 1.2
  sprite color=#800080
  slider max=10 event=vol
entity name
  in menu
  box 4 1.2
  label your_name
  field event=named max=8
entity quit
  in menu
  box 4 1.2
  sprite color=#808000
  button quit
entity life
  pin top-left 0.5 0.5
  box 4 0.5
  tally hit n=3
  meter max=4 color=#00ff00
`;
  writeFileSync(join(dir, 'm.kiln'), scene);
  for (const [width, height] of [[960, 600], [420, 800]]) {
    const player = await openPlayer(join(dir, 'm.kiln'), { browser, width, height });
    try {
      const r = await player.page.eval<Record<string, any>>(`(async () => {
        const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
        const dpr = devicePixelRatio || 1, g = view.getContext('2d'), box = view.getBoundingClientRect();
        const color = (x, y) => [...g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data].slice(0, 3).join();
        const on = (type, x, y, more = {}) => view.dispatchEvent(new (type === 'wheel' ? WheelEvent : PointerEvent)(type, { bubbles: true, clientX: box.left + x, clientY: box.top + y, ...more }));
        const key = (k) => { dispatchEvent(new KeyboardEvent('keydown', { key: k })); dispatchEvent(new KeyboardEvent('keyup', { key: k })); };
        // The grid is 6 x 4.6 units in the middle of the view; its cells 4 x 1.2, one unit in, 0.3 down, 1.4 apart.
        const left = (cw - 6 * u) / 2, top = (ch - 4.6 * u) / 2, cell = (row) => [left + u, top + (0.3 + 1.4 * row) * u];
        const mid = (row) => [cell(row)[0] + 2 * u, cell(row)[1] + 0.6 * u];
        const out = {};
        kiln.runTo(0);
        out.at0 = [0, 1, 2].map((i) => color(cell(i)[0] + 3.8 * u, mid(i)[1] - 0.3 * u));
        out.below = color(cw / 2, top + 4.6 * u + 0.5 * u);
        out.ring = color(cell(0)[0] - 3, mid(0)[1]);
        // The life bar: three quarters of its box.
        out.life = [color(0.5 * u + 2.9 * u, 0.75 * u), color(0.5 * u + 3.1 * u, 0.75 * u)];
        // Under the pointer: a light edge; held down: a dark one; the middle keeps its colour.
        on('pointermove', ...mid(0)); kiln.runTo(0);
        out.hover = [color(cell(0)[0] + 1, mid(0)[1]), color(...mid(0))];
        on('pointermove', ...mid(1)); kiln.runTo(0);
        out.off = color(cell(0)[0] + 1, mid(0)[1]);
        // Down to the slider; a press 70% along it; the field clicked, then typed into; down to quit, which scrolls into sight.
        key('ArrowDown'); kiln.runTo(2);
        out.focus2 = kiln.world.query('focus').map((i) => kiln.world.names[i]);
        on('pointerdown', cell(1)[0] + 0.7 * 4 * u, mid(1)[1]);
        kiln.runTo(2);
        out.pressed = color(cell(1)[0] + 1, mid(1)[1] - 0.3 * u);
        dispatchEvent(new PointerEvent('pointerup')); kiln.runTo(4);
        on('pointerdown', ...mid(2)); dispatchEvent(new PointerEvent('pointerup')); kiln.runTo(6);
        key('H'); key('i'); kiln.runTo(8);
        key('ArrowDown'); kiln.runTo(10);
        out.scrolled = [color(...mid(2)), kiln.world.get(kiln.world.ids.get('menu'), 'grid').top];
        // The wheel over the grid scrolls it back.
        on('wheel', ...mid(1), { deltaY: -100 }); kiln.runTo(12);
        const w = kiln.world, id = (n) => w.ids.get(n);
        out.state = [w.get(id('vol'), 'slider').n / 65536, w.get(id('name'), 'field').text, w.get(id('menu'), 'grid').top, w.query('focus').map((i) => w.names[i])];
        out.log = kiln.inputLog();
        out.hash = kiln.hash();
        return out;
      })()`);
      const where = `${width}x${height}`;
      assert.deepEqual(r.at0, ['0,128,128', '128,0,128', '64,72,88'], where);
      assert.ok(behind(r.below), `${where}: quit is scrolled out of sight: ${r.below}`);
      assert.equal(r.ring, '240,192,64', `${where}: play has the focus`);
      assert.deepEqual(r.life, ['0,255,0', '215,219,226'], `${where}: the meter`);
      const sum = (c: string): number => c.split(',').reduce((a, b) => a + +b, 0);
      assert.ok(sum(r.hover[0]) > sum('0,128,128') + 100 && r.hover[1] === '0,128,128', `${where}: hover ${r.hover}`);
      assert.equal(r.off, '0,128,128', where);
      assert.ok(sum(r.pressed) < sum('128,0,128') - 60, `${where}: pressed ${r.pressed}`);
      assert.deepEqual(r.focus2, ['vol'], where);
      assert.deepEqual(r.scrolled, ['128,128,0', 1], where);
      assert.deepEqual(r.state, [7, 'Hi', 0, ['quit']], where);
      assert.match(r.log, /^2 vol=7 tap$/m, where);
      assert.match(r.log, /^4 name tap\n6 name=H tap\n6 name=Hi tap$/m, where);
      assert.match(r.log, /^10 menu=0 tap$/m, where);
      const replay = run(scene, { input: `${r.log}\n`, ticks: 12 });
      assert.equal(r.hash, replay.hash, where);
      assert.deepEqual(replay.world.events.map((e) => `${e.tick} ${e.name}`), ['3 vol'], where);
    } finally { await player.close(); }
  }
});

test('browser: tabs, a list, a tree, a pop-up, a caret, a link, a nine-slice panel and a tween are drawn, and clicks and keys replay', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-widgets-'));
  // A 30 pixel image: red corners 10 pixels, blue edges, a green middle.
  writeFileSync(join(dir, 'panel.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="#0000ff"/><rect x="10" y="10" width="10" height="10" fill="#00ff00"/>'
    + [[0, 0], [20, 0], [0, 20], [20, 20]].map(([x, y]) => `<rect x="${x}" y="${y}" width="10" height="10" fill="#ff0000"/>`).join('') + '</svg>');
  const scene = `entity tabs
  pin top
  box 8 1
  tabs event=tab
entity a
  pin center
  box 3 1
  sprite color=#800000
  page tabs Red
entity b
  pin center
  box 3 1
  sprite color=#008000
  page tabs Green
entity lst
  pin left 0.5 0
  box 4 3
  list items=Fruit|-Apple|-Pear|Veg event=pick
entity pop
  pin top-right -0.5 1.5
  box 4 1
  list items=Easy|Hard|Mad pop=1 event=level
entity f
  pin bottom-left 0.5 -0.5
  box 4 1
  field max=8
entity link
  pin top-left 0.5 1.5
  box 3 1
  label [url=more]more[/url]
  rich event=link
entity panel
  pin bottom
  box 6 3
  sprite image=panel.svg
  slice 10
entity slide
  pin bottom-right -0.5 -0.5
  box 1 1
  sprite color=#0000ff
  tween pin.dx -3 1 linear on=tab
`;
  writeFileSync(join(dir, 'w.kiln'), scene);
  const player = await openPlayer(join(dir, 'w.kiln'), { browser, width: 960, height: 600 });
  try {
    const r = await player.page.eval<Record<string, any>>(`(async () => {
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
      const dpr = devicePixelRatio || 1, g = view.getContext('2d'), box = view.getBoundingClientRect();
      const color = (x, y) => [...g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data].slice(0, 3).join();
      const click = (x, y) => { view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: box.left + x, clientY: box.top + y })); dispatchEvent(new PointerEvent('pointerup')); };
      const key = (k) => { dispatchEvent(new KeyboardEvent('keydown', { key: k })); dispatchEvent(new KeyboardEvent('keyup', { key: k })); };
      const out = {};
      for (let i = 0; i < 50 && !document.querySelector('img') && !(kiln.world && 1); i++) await new Promise((r) => setTimeout(r, 20));
      await new Promise((r) => setTimeout(r, 300));
      kiln.runTo(0);
      // The panel (6 x 3 units at the bottom): its corner as the image's, 20 pixels in its middle, not a stretched corner.
      const px = (cw - 6 * u) / 2, py = ch - 3 * u;
      out.panel = [color(px + 3, py + 3), color(px + 20, py + 20), color(px + 3, py + 1.5 * u)];
      out.page0 = color(cw / 2, ch / 2);
      // The second tab shows the green page and starts the tween.
      click(cw / 2 + 2 * u, u / 2); kiln.runTo(2);
      out.page1 = color(cw / 2, ch / 2);
      // The tree: a click on Veg (the fourth row of four in 3 units) picks it; on Fruit's arrow shuts it.
      const ly = (ch - 3 * u) / 2, row = 0.75 * u;
      click(0.5 * u + 2 * u, ly + 3.5 * row); kiln.runTo(4);
      click(0.5 * u + 0.2 * u, ly + 0.5 * row); kiln.runTo(6);
      out.tree = color(0.5 * u + 2 * u, ly + 1.5 * row);
      // The pop-up: a click opens it under its box, a click on Mad picks it and shuts it.
      const ox = cw - 4.5 * u, oy = 1.5 * u;
      click(ox + 2 * u, oy + u / 2); kiln.runTo(8);
      out.open = kiln.world.get(kiln.world.ids.get('pop'), 'list').open;
      click(ox + 2 * u, oy + 3.5 * u); kiln.runTo(10);
      // The field: clicked, a c typed, left, b typed: abc.
      click(2.5 * u, ch - 1 * u); kiln.runTo(12);
      key('a'); key('c'); kiln.runTo(14);
      key('ArrowLeft'); kiln.runTo(16);
      key('b'); kiln.runTo(18);
      // The link in the middle of its box.
      click(2 * u, 2 * u); kiln.runTo(20);
      // The tween: the square has gone 3 units left a second after the tab.
      kiln.runTo(70);
      out.slid = [color(cw - u, ch - u), color(cw - 4 * u, ch - u)];
      const w = kiln.world, id = (n) => w.ids.get(n);
      out.state = [w.get(id('tabs'), 'tabs').n, w.get(id('lst'), 'list').n, w.get(id('lst'), 'list').shut, w.get(id('pop'), 'list').n, w.get(id('pop'), 'list').open, w.get(id('f'), 'field').text, w.get(id('f'), 'field').at];
      out.events = w.events.map((e) => e.name + ' ' + e.b);
      out.log = kiln.inputLog();
      out.hash = kiln.hash();
      return out;
    })()`);
    assert.deepEqual(r.panel, ['255,0,0', '0,255,0', '0,0,255'], 'nine-slice: a corner, the middle, an edge');
    assert.deepEqual([r.page0, r.page1], ['128,0,0', '0,128,0'], 'the tab shows its page alone');
    assert.deepEqual(r.state, [1, 3, '0', 2, 0, 'abc', 2]);
    assert.deepEqual(r.events, ['tab Green', 'pick Veg', 'level Mad', 'link more']);
    assert.notEqual(r.tree, '61,111,176', 'Veg moved up a row when Fruit shut');
    assert.ok(behind(r.slid[0]) && r.slid[1] === '0,0,255', `the tween moved the square: ${r.slid}`);
    assert.equal(r.open, 1);
    const replay = run(scene, { input: `${r.log}\n`, ticks: 70 });
    assert.equal(r.hash, replay.hash, r.log);
  } finally { await player.close(); }
});

test('browser: a click places a field\'s caret, Home End and shift select, copy cut paste, lines=3 types and moves by lines, and it replays', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-text-'));
  const scene = `entity f
  pin top
  box 6 1
  field max=20 event=named edit=1
entity m
  pin center
  box 6 2
  field max=40 lines=3 event=named
`;
  writeFileSync(join(dir, 't.kiln'), scene);
  const player = await openPlayer(join(dir, 't.kiln'), { browser, width: 960, height: 600 });
  try {
    const r = await player.page.eval<Record<string, any>>(`(async () => {
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
      const dpr = devicePixelRatio || 1, g = view.getContext('2d'), box = view.getBoundingClientRect();
      const click = (x, y) => { view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: box.left + x, clientY: box.top + y })); dispatchEvent(new PointerEvent('pointerup')); };
      const key = (k, shift) => {
        if (shift) dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
        dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: !!shift })); dispatchEvent(new KeyboardEvent('keyup', { key: k }));
        if (shift) dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }));
      };
      const clip = (type, text) => { const d = new DataTransfer(); if (text) d.setData('text/plain', text); document.dispatchEvent(new ClipboardEvent(type, { clipboardData: d, bubbles: true, cancelable: true })); return d.getData('text/plain'); };
      let t = 0;
      const tick = () => kiln.runTo(t += 2);
      const field = (n) => { const fd = kiln.world.get(kiln.world.ids.get(n), 'field'); return [fd.text, fd.at, fd.sel]; };
      const out = { steps: [] };
      kiln.runTo(0);
      // A character's width as the field draws it (src/ui.ts font: 0.42 units high, monospace).
      g.font = '600 ' + Math.max(11, u * 0.42) + 'px ui-monospace, Consolas, monospace';
      const chw = g.measureText('a').width, fx = (cw - 6 * u) / 2 + u * 0.2;
      // The one-line field: clicked (empty: it only takes the focus), typed into; a click between b and c puts the caret there.
      click(fx + u, u / 2); tick();
      for (const k of 'abcdef') key(k);
      tick();
      click(fx + 2 * chw + 1, u / 2); tick(); out.steps.push(field('f'));
      key('End', true); tick(); out.steps.push(field('f'));
      key('Home'); tick(); key('End', true); tick();
      out.copied = clip('copy');
      key('End'); tick();
      clip('paste', 'X Y\\nZ'); tick(); out.steps.push(field('f'));
      click(fx + 6 * chw + 1, u / 2); tick(); key('End', true); tick();
      out.cut = clip('cut'); tick(); out.steps.push(field('f'));
      // The field of three lines: enter types a new line; up and down move by lines, at the same column or the line's end.
      const my = (ch - 2 * u) / 2;
      click(fx + u, my + u); tick();
      for (const k of ['a', 'b', 'Enter', 'c', 'd']) key(k);
      tick(); out.steps.push(field('m'));
      key('ArrowUp'); tick(); key('X'); tick(); out.steps.push(field('m'));
      key('ArrowDown'); tick(); key('Y'); tick(); out.steps.push(field('m'));
      // A click on the first line (0.6 units above the middle line of three), after a.
      click(fx + chw + 1, my + u - 0.6 * u); tick(); out.steps.push(field('m'));
      clip('paste', 'p\\nq'); tick(); out.steps.push(field('m'));
      // Both lines are drawn: light pixels in the middle of each.
      const lit = (y) => { const d = g.getImageData(Math.round(fx * dpr), Math.round(y * dpr), Math.round(4 * u * dpr), 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180) n++; return n; };
      out.lit = [lit(my + 0.4 * u), lit(my + u), lit(my + 1.6 * u)];
      out.events = kiln.world.events.map((e) => e.name);
      out.ticks = t;
      out.log = kiln.inputLog();
      out.hash = kiln.hash();
      return out;
    })()`);
    assert.deepEqual(r.steps, [['abcdef', 2, -1], ['abcdef', 6, 2], ['abcdefX_Y_Z', 11, -1], ['abcdef', 6, -1],
      ['ab|cd', 5, -1], ['abX|cd', 3, -1], ['abX|cdY', 7, -1], ['abX|cdY', 1, -1], ['ap|qbX|cdY', 4, -1]], r.log);
    assert.deepEqual([r.copied, r.cut], ['abcdef', 'X Y Z']);
    assert.ok(r.lit[0] > 0 && r.lit[1] > 0, `lines drawn: ${r.lit}`);
    assert.deepEqual(r.events, [], 'enter in a field of lines emits nothing');
    assert.match(r.log, /^\d+ f@2 tap$/m);
    assert.match(r.log, /^\d+ m=ab\|cd tap$/m);
    assert.match(r.log, /^\d+ f=abcdefX_Y_Z tap$/m);
    const replay = run(scene, { input: `${r.log}\n`, ticks: r.ticks });
    assert.equal(r.hash, replay.hash, r.log);
  } finally { await player.close(); }
});

test('browser: wrap=1 wraps a field\'s long lines, the wheel and its bar scroll it, a drag selects (past its box it scrolls), and it replays', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-wrap-'));
  const scene = `entity w
  pin center
  box 4 2
  field max=60 lines=2 wrap=1
`;
  writeFileSync(join(dir, 't.kiln'), scene);
  const player = await openPlayer(join(dir, 't.kiln'), { browser, width: 960, height: 600 });
  try {
    const r = await player.page.eval<Record<string, any>>(`(async () => {
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
      const dpr = devicePixelRatio || 1, g = view.getContext('2d'), box = view.getBoundingClientRect();
      const ev = (type, x, y, o) => view.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: box.left + x, clientY: box.top + y, ...o }));
      const up = () => dispatchEvent(new PointerEvent('pointerup'));
      const key = (k) => { dispatchEvent(new KeyboardEvent('keydown', { key: k })); dispatchEvent(new KeyboardEvent('keyup', { key: k })); };
      const wheel = (x, y, dy) => view.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: box.left + x, clientY: box.top + y, deltaY: dy }));
      let t = 0;
      const tick = () => kiln.runTo(t += 2);
      const field = () => { const fd = kiln.world.get(kiln.world.ids.get('w'), 'field'); return [fd.at, fd.sel, fd.top]; };
      const out = { steps: [] };
      kiln.runTo(0);
      g.font = '600 ' + Math.max(11, u * 0.42) + 'px ui-monospace, Consolas, monospace';
      const chw = g.measureText('a').width, fx = (cw - 4 * u) / 2 + u * 0.2, lh = Math.max(11, u * 0.42) * 0.6 / 0.42, r0 = ch / 2 - lh / 2, r1 = ch / 2 + lh / 2;
      // Clicked (empty: the focus), typed: 13 characters a row, so the 19 of the first line wrap after bbbb; then x and y on lines of their own.
      ev('pointerdown', fx + u, ch / 2); up(); tick();
      for (const k of [...'aaaa bbbb cccc dddd', 'Enter', 'x', 'Enter', 'y']) key(k);
      tick(); out.steps.push(field());
      // Two rows shown of four, the last two: y and x. Both drawn.
      const lit = (y) => { const d = g.getImageData(Math.round(fx * dpr), Math.round(y * dpr), Math.round(3 * u * dpr), 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180) n++; return n; };
      out.lit = [lit(r0), lit(r1)];
      // The wheel up a row, again, and again (no further than the first).
      for (let i = 0; i < 3; i++) { wheel(fx + u, ch / 2, -100); tick(); }
      out.steps.push(field());
      // Now the first row (aaaa bbbb ) and the second (cccc dddd) show: a drag along the first from a to after the second a, then down past the box.
      ev('pointerdown', fx + 1, r0); tick();
      ev('pointermove', fx + 2 * chw + 1, r0); tick(); out.steps.push(field());
      ev('pointermove', fx + 3 * chw + 1, ch / 2 + 2 * u); tick(); out.steps.push(field());
      up(); tick();
      // A drag of the scroll bar (at the right edge of the box) up to the top.
      ev('pointerdown', (cw + 4 * u) / 2 - 4, ch / 2); tick();
      ev('pointermove', (cw + 4 * u) / 2 - 4, ch / 2 - 2 * u); tick(); up(); tick(); out.steps.push(field());
      out.ticks = t;
      out.log = kiln.inputLog();
      out.hash = kiln.hash();
      return out;
    })()`);
    // Typed to the end (25 characters: rows 0-10, 10-19, 20-21, 22-23), the last two rows shown; scrolled to the first;
    // a drag from 0 to 2 selects; on past the bottom scrolls a row and selects to the row nearest (cccc dddd, at its fourth); the bar back to the top.
    assert.deepEqual(r.steps, [[23, -1, 2], [23, -1, 0], [2, 0, 0], [13, 0, 1], [13, 0, 0]], r.log);
    assert.ok(r.lit[0] > 0 && r.lit[1] > 0, `rows drawn: ${r.lit}`);
    assert.match(r.log, /^\d+ w\^1 tap$/m);
    assert.match(r.log, /^\d+ w@0-2 tap$/m);
    const replay = run(scene, { input: `${r.log}\n`, ticks: r.ticks });
    assert.equal(r.hash, replay.hash, r.log);
  } finally { await player.close(); }
});

test('mcp: look answers with a line of text and the picture itself', { skip }, async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const reply = new Promise<any>((done) => {
      let seen = '';
      child.stdout.on('data', (chunk) => {
        seen += chunk;
        const end = seen.indexOf('\n');
        if (end >= 0) done(JSON.parse(seen.slice(0, end)));
      });
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'look', file: ex('maze.kiln'), ticks: 10 } } }) + '\n');
    const { result } = await reply;
    assert.match(result.content[0].text, /^ok look maze\.kiln tick=10 hash=\w+ renderer=2d size=\d+x\d+\ndrawn /);
    assert.equal(result.content[1].mimeType, 'image/png');
    assert.ok(decodePng(Buffer.from(result.content[1].data, 'base64')).width > 100);
  } finally { child.kill(); }
});

test('mcp: look draws scene text too, and leaves no file behind', { skip }, async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    const reply = new Promise<any>((done) => {
      let seen = '';
      child.stdout.on('data', (chunk) => {
        seen += chunk;
        const end = seen.indexOf(String.fromCharCode(10));
        if (end >= 0) done(JSON.parse(seen.slice(0, end)));
      });
    });
    const scene = ['world hz=60', 'entity a', '  pos 1 1', '  box 2 2'].join(String.fromCharCode(10));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'look', scene } } }) + String.fromCharCode(10));
    const { result } = await reply;
    assert.match(result.content[0].text, /^ok look scene.kiln tick=0 /);
    assert.equal(result.content[1].mimeType, 'image/png');
  } finally { child.kill(); }
});

test('browser: a load trigger opens the next level', { skip }, async () => {
  const player = await openPlayer(ex('level1.kiln'), { inputFile: ex('level1.input'), browser });
  try {
    await player.page.eval('kiln.runTo(600)');
    let where = '';
    for (let i = 0; i < 50 && !where.includes('level2.kiln'); i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { where = await player.page.eval<string>('location.search'); } catch { /* the page is navigating */ }
    }
    assert.match(where, /scene=level2\.kiln/);
  } finally { await player.close(); }
});

test('browser: the next level starts with what the last one kept, at the same hash as --follow', { skip }, async () => {
  const { run } = await import('../src/run.ts');
  const one = run(readFileSync(ex('level1.kiln'), 'utf8'), { input: readFileSync(ex('level1.input'), 'utf8') });
  const two = run(readFileSync(ex('level2.kiln'), 'utf8'), { kept: one.kept, ticks: 600 });
  const player = await openPlayer(ex('level1.kiln'), { inputFile: ex('level1.input'), browser });
  try {
    // Past the load event: the score must be the one from that tick, whatever happens after it.
    await player.page.eval('kiln.runTo(600)');
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { ready = await player.page.eval<boolean>('location.search.includes("level2.kiln") && typeof kiln === "object"'); } catch { /* the page is navigating */ }
    }
    assert.ok(ready, 'level2 did not open');
    assert.equal(new URLSearchParams(await player.page.eval<string>('location.search')).get('keep'), one.kept);
    const score = 'kiln.world.get(kiln.world.ids.get("score"), "tally").n';
    assert.equal(await player.page.eval<number>(score), 2);
    assert.equal(await player.page.eval<string>('kiln.runTo(600)'), two.hash);
    // Starting the level again starts from what was handed over, not from the file.
    await player.page.eval('kiln.reset()');
    assert.equal(await player.page.eval<number>(score), 2);
  } finally { await player.close(); }
});

test('browser: one input across scenes replays to the --follow hash, and a recording goes on after a load', { skip }, async () => {
  // The example game without its per-scene inputs, and one input for all of it (tests/segments.test.ts).
  const { copyFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-seg-'));
  for (const f of ['title.kiln', 'level1.kiln', 'level2.kiln', 'coin.wav', 'door.wav', 'tune.wav']) copyFileSync(ex(f), join(dir, f));
  const own = (s: string): string => readFileSync(ex(`${s}.input`), 'utf8');
  writeFileSync(join(dir, 'game.input'), `${own('title')}scene level1.kiln\n${own('level1')}scene level2.kiln\n${own('level2')}`);
  const reach = async (page: { eval<T>(js: string): Promise<T> }, scene: string): Promise<void> => {
    let ready = false;
    for (let i = 0; i < 150 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { ready = await page.eval<boolean>(`location.search.includes("scene=${scene}") && typeof kiln === "object"`); } catch { /* the page is navigating */ }
    }
    assert.ok(ready, `${scene} did not open`);
  };
  const replay = await openPlayer(join(dir, 'title.kiln'), { inputFile: join(dir, 'game.input'), browser });
  try {
    await replay.page.eval('kiln.runTo(20)');
    await reach(replay.page, 'level1.kiln');
    assert.match(await replay.page.eval<string>('location.search'), /&seg=1\b/);
    await reach(replay.page, 'level2.kiln');
    assert.match(await replay.page.eval<string>('location.search'), /&seg=2\b/);
    assert.equal(await replay.page.eval<string>('kiln.runTo(600)'), '0cdb16a2');
  } finally { await replay.close(); }
  // Live: a key on the title loads level 1, and the log there holds the title's part, then `scene level1.kiln`.
  const live = await openPlayer(join(dir, 'title.kiln'), { browser });
  try {
    const key = (type: string, k: string, code: string): Promise<unknown> => live.page.eval(`dispatchEvent(new KeyboardEvent('${type}', { key: '${k}', code: '${code}' }))`);
    await key('keydown', 'z', 'KeyZ');
    await live.page.eval('kiln.runTo(kiln.world.tick + 3)');
    await key('keyup', 'z', 'KeyZ');
    await live.page.eval('kiln.runTo(kiln.world.tick + 30)');
    await reach(live.page, 'level1.kiln');
    await key('keydown', 'ArrowRight', 'ArrowRight');
    await live.page.eval('kiln.runTo(kiln.world.tick + 10)');
    const log = await live.page.eval<string>('kiln.inputLog()');
    // Z is the action a and the key z; its release came after the load, in the fade, and is not kept.
    assert.match(log, /^0 a down\n0 z down\nscene level1\.kiln\n\d+ right down$/, log);
  } finally { await live.close(); }
});

test('browser: a scene left with stay is gone back to as it was, globals go on, and saves stay on disk, as headless', { skip }, async () => {
  const { run } = await import('../src/run.ts');
  const town = 'world hz=10\nentity hero\n  pos 0 0\n  box 1 1\n  vel 2 0\n  keep pos\n  stay\nentity coin\n  pos 3 0\n  box 1 1\n  trigger hero coin despawn-self\n'
    + 'entity door\n  pos 6 0\n  box 1 1\n  trigger hero door load:cave.kiln\nentity hud\n  tally coin\n  global\nentity best\n  tally coin\n  save tally on=coin\n';
  const cave = 'world hz=10\nentity hero\n  pos 0 5\n  box 1 1\n  vel 0 0\nentity out\n  pos 0 5\n  box 1 1\n  trigger hero out load:town.kiln\n';
  const dir = mkdtempSync(join(tmpdir(), 'kiln-stay-'));
  writeFileSync(join(dir, 'town.kiln'), town);
  writeFileSync(join(dir, 'cave.kiln'), cave);
  const one = run(town, { file: 'town.kiln', ticks: 100 }), two = run(cave, { file: 'cave.kiln', ticks: 10, kept: one.kept });
  const back = run(town, { file: 'town.kiln', ticks: 4, kept: two.kept });
  const player = await openPlayer(join(dir, 'town.kiln'), { browser });
  const reach = async (scene: string): Promise<void> => {
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try { ready = await player.page.eval<boolean>(`location.search.includes("scene=${scene}") && typeof kiln === "object"`); } catch { /* the page is navigating */ }
    }
    assert.ok(ready, `${scene} did not open`);
  };
  const n = (name: string): Promise<number> => player.page.eval<number>(`kiln.world.get(kiln.world.ids.get("${name}"), "tally").n`);
  try {
    await player.page.eval('kiln.runTo(100)');
    await reach('cave.kiln');
    assert.equal(new URLSearchParams(await player.page.eval<string>('location.search')).get('keep'), one.kept);
    // The cave loads the town again on its own; the town opens as it was left, and a restart there starts from that too.
    await reach('town.kiln');
    assert.equal(new URLSearchParams(await player.page.eval<string>('location.search')).get('keep'), two.kept);
    // The page plays on its own here, so the reset and the look are one evaluation: no tick comes between them.
    assert.deepEqual(await player.page.eval<[number, boolean]>('kiln.reset(), [kiln.world.tick, kiln.world.ids.has("coin")]'), [26, false]);
    assert.equal(await player.page.eval<string>('kiln.runTo(30)'), back.hash);
    assert.equal(await n('hud'), 1);
    // The best score was written to disk; a new start of the game (no hand-over) reads it back, and nothing else.
    assert.equal(await player.page.eval<string>(`localStorage.getItem("kiln " + new URL("game/", location.href))`), one.saves);
    await player.page.eval('location.search = "?scene=town.kiln&again=1"');
    await reach('town.kiln&again=1');
    const tally = (name: string): string => `kiln.world.get(kiln.world.ids.get("${name}"), "tally").n`;
    assert.deepEqual(await player.page.eval<[number, number, boolean]>(`kiln.reset(), [${tally('best')}, ${tally('hud')}, kiln.world.ids.has("coin")]`), [1, 0, true]);
    assert.equal(await player.page.eval<string>('kiln.runTo(4)'), run(town, { file: 'town.kiln', ticks: 4, kept: one.saves }).hash);
  } finally { await player.close(); }
});

// Replay reload (borrow 41): a file saved while `play` runs plays the input so far again on the
// new code, goes on at the same tick, and says the first tick that differs, as `kiln diff` does.
test('browser: a saved change runs the input again on the new code at the same tick and names the first tick that differs', { skip }, async () => {
  const { parting } = await import('../src/before.ts');
  const { run } = await import('../src/run.ts');
  const { loadMods } = await import('../src/load.ts');
  // The game played, and a copy of it as it was: Node keeps a script it imported, so each side has its own file.
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), was = mkdtempSync(join(tmpdir(), 'kiln-was-'));
  for (const f of ['patrol.kiln', 'patrol.ts', 'patrol.input']) for (const d of [game, was]) writeFileSync(join(d, f), readFileSync(ex(f)));
  const scene = join(game, 'patrol.kiln'), input = join(game, 'patrol.input'), script = readFileSync(ex('patrol.ts'), 'utf8');
  const player = await openPlayer(scene, { inputFile: input, browser, watch: true });
  const p = player.page;
  try {
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    const at200 = await p.eval<string>('kiln.runTo(200)');
    let seen = 0;
    // Save a file of the game and wait for the reload it brings.
    const save = async (name: string, text: string): Promise<{ files: string[]; tick: number; at: number | null; reached: number; error?: string }> => {
      writeFileSync(join(game, name), text);
      for (let i = 0; i < 250 && (await p.eval<unknown[]>('kiln.reloads()')).length <= seen; i++) await new Promise((r) => setTimeout(r, 20));
      // An editor may write twice; let a second event come, and look at the first.
      await new Promise((r) => setTimeout(r, 200));
      const all = await p.eval<{ files: string[]; tick: number; at: number | null; reached: number; error?: string }[]>('kiln.reloads()');
      assert.ok(all.length > seen, `no reload after saving ${name}`);
      const r = all[seen];
      seen = all.length;
      return r;
    };

    // A comment changes nothing: the same through the tick the game is at, and it stays there.
    assert.deepEqual(await save('patrol.ts', `// walks\n${script}`), { files: ['patrol.ts'], tick: 200, at: null, reached: 200 });
    assert.equal(await p.eval<string>('kiln.hash()'), at200);

    // The guard turns back faster. It reaches x=6 at tick 120, so the runs part there; where
    // exactly is what the headless comparison says.
    const faster = script.replace('v.x = -(p.speed as number);', 'v.x = -(p.speed as number) * 2;');
    assert.notEqual(faster, script);
    writeFileSync(join(was, 'patrol.ts'), `// walks\n${script}`);
    const r = await save('patrol.ts', faster);
    const text = readFileSync(scene, 'utf8'), keys = readFileSync(input, 'utf8');
    const headless = await parting({ file: join(was, 'patrol.kiln'), text, input: keys }, { file: scene, text, input: keys }, 200);
    assert.ok(headless.at > 100 && headless.at <= 121, `headless parts at ${headless.at}`);
    assert.deepEqual(r, { files: ['patrol.ts'], tick: 200, at: headless.at, reached: 200 });
    assert.equal(await p.eval<number>('kiln.world.tick'), 200);
    const now = run(text, { input: keys, ticks: 200, file: scene, mods: await loadMods(text, scene) });
    assert.equal(await p.eval<string>('kiln.hash()'), now.hash);
    assert.match(await p.eval<string>('document.getElementById("state").textContent'), new RegExp(`reload differs first at tick ${headless.at}`));

    // A change to the scene itself: the guard starts elsewhere, so they differ before any step.
    const moved = text.replace('  pos 2 1\n', '  pos 3 1\n');
    assert.equal((await save('patrol.kiln', moved)).at, 0);
    // The same bytes again, as when a system gives notice of one save twice (macos-latest, run 51052206977: `at` was
    // missing): no reload, which would hold the new code against itself, and what the save changed stays told.
    for (const [f, t] of [['patrol.kiln', moved], ['patrol.ts', faster]]) { writeFileSync(join(game, f), t); await new Promise((r) => setTimeout(r, 150)); }
    assert.equal((await p.eval<unknown[]>('kiln.reloads()')).length, seen);
    assert.match(await p.eval<string>('document.getElementById("state").textContent'), /reload differs first at tick 0/);

    // A script that does not load leaves the game where it was, on the code it had.
    const before = await p.eval<string>('kiln.hash()');
    const broken = await save('patrol.ts', 'export default (k) => { k.system(( => {}); };\n');
    assert.ok(broken.error, 'a broken script is reported');
    assert.equal(await p.eval<string>('kiln.hash()'), before);
    assert.equal(await p.eval<number>('kiln.world.tick'), 200);
    assert.match(await p.eval<string>('document.getElementById("error").textContent'), /^reload: /);
    // And the next good save takes over again.
    assert.equal((await save('patrol.ts', faster)).error, undefined);
    assert.equal(await p.eval<string>('document.getElementById("error").textContent'), '');
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: a saved change is shown before it is compared, and keys held or pressed meanwhile are neither lost nor stuck', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'garden.kiln'), text = readFileSync(ex('garden.kiln'), 'utf8');
  writeFileSync(scene, text);
  writeFileSync(join(game, 'count.ts'), "let n = 0;\nexport default (k) => { k.component('seen', 'ticks seen', [{ name: 'n', type: 'int', def: 0 }]); k.system((w) => { n++; for (const id of w.query('seen')) w.get(id, 'seen').n = n; }); };\n");
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  const until = async (what: string): Promise<void> => { for (let i = 0; i < 250 && !(await p.eval<boolean>(what)); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(await p.eval<boolean>(what), what); };
  const key = (type: string, k: string): string => `dispatchEvent(new KeyboardEvent('${type}', { key: '${k}' }))`;
  try {
    await until('kiln.watching()');
    await p.eval(`kiln.runTo(10), ${key('keydown', 'ArrowRight')}, kiln.runTo(30), 0`);
    // The new scene is asked for, and a key goes down: the page is between the two codes.
    await p.eval(`(() => { const f = window.fetch, say = console.info; window.asked = 0;
      window.fetch = (...a) => { if (/\\/v\\/\\d+\\/game\\//.test(String(a[0])) && !window.asked++) ${key('keydown', 'ArrowDown')}; return f(...a); };
      console.info = (...a) => { if (/^reload /.test(String(a[0]))) window.told = Date.now(); say(...a); }; })(), 0`);
    writeFileSync(scene, `# saved again\n${text}`);
    await until('kiln.reloads().length > 0');
    const [r] = await p.eval<{ tick: number; at: number | null; reached: number }[]>('kiln.reloads()'), [n] = await p.eval<{ files: string[]; first: number; there: number }[]>('kiln.news()');
    assert.deepEqual([r.tick, r.at, r.reached], [30, null, 30]);
    assert.ok(n.first <= n.there && n.there < await p.eval<number>('window.told'), 'the picture comes before the comparison ends');
    // Both keys are down, the second from the tick the game was at; let go, both are up.
    const held = 'kiln.world.pressed.has("right") && kiln.world.pressed.has("down")';
    assert.equal(await p.eval<boolean>(`kiln.runTo(32), ${held}`), true);
    await p.eval(`${key('keyup', 'ArrowRight')}, ${key('keyup', 'ArrowDown')}, kiln.runTo(40), 0`);
    assert.equal(await p.eval<number>('kiln.world.pressed.size'), 0);
    assert.equal(await p.eval<string>('kiln.inputLog()'), '10 right down\n30 down down\n32 right up\n32 down up');
    // What was played is what a run without the page makes of the same input.
    const { run } = await import('../src/run.ts');
    assert.equal(await p.eval<string>('kiln.hash()'), run(`# saved again\n${text}`, { input: await p.eval<string>('kiln.inputLog()'), ticks: 40, file: scene }).hash);
    // A script that counts in a variable of its own: the comparison counts on a copy of it, not on the one that is played.
    const counted = text.replace(/^prefab hero$/m, 'use ./count.ts\nprefab hero\n  seen');
    writeFileSync(scene, counted);
    await until('kiln.reloads().length > 1');
    writeFileSync(scene, `# again\n${counted}`);
    await until('kiln.reloads().length > 2');
    assert.equal(await p.eval<number>("kiln.world.get(kiln.world.ids.get('hero'), 'seen').n"), 40);
    assert.equal(await p.eval<number>("kiln.runTo(50), kiln.world.get(kiln.world.ids.get('hero'), 'seen').n"), 50);
    // Saved twice in a row: the second is shown without waiting for what the first would have told.
    writeFileSync(scene, text.replace('ctrl 4', 'ctrl 5'));
    await until('kiln.news().length > 3');
    writeFileSync(scene, text.replace('ctrl 4', 'ctrl 6'));
    await until('kiln.reloads().length > 4');
    const last = (await p.eval<{ at?: number | null; error?: string }[]>('kiln.reloads()')).at(-1)!;
    assert.equal(last.at, 0);
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: a long play is drawn on its way to its tick, says so, and comes to the state of a run from the start', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'slow.kiln');
  // A rule that takes its time, so that the run does not fit in one go; what it works out is in the state.
  const script = (add: number): string => `export default (k) => { k.component('sum', 'worked out', [{ name: 'n', type: 'int', def: 0 }]); k.system((w) => { for (const id of w.query('sum')) { const s = w.get(id, 'sum'); let n = s.n; for (let i = 0; i < 300000; i++) n = (Math.imul(n, 31) + i + ${add}) | 0; s.n = n; } }); };\n`;
  const text = 'world hz=60\nuse ./slow.ts\nentity dot\n  pos 1 1\n  vel 1\n  box 1 1\n  sum\n';
  writeFileSync(scene, text); writeFileSync(join(game, 'slow.ts'), script(0));
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  try {
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    await p.eval(`kiln.runTo(600), window.seen = [], (() => { const f = () => { const t = document.getElementById('state').textContent; if (/running on to tick/.test(t)) seen.push([+/tick {2}(\\d+)/.exec(t)[1], +/on to tick (\\d+)/.exec(t)[1]]); requestAnimationFrame(f); }; requestAnimationFrame(f); })(), 0`);
    writeFileSync(join(game, 'slow.ts'), script(1));
    for (let i = 0; i < 500 && !(await p.eval<number>('kiln.reloads().length')); i++) await new Promise((r) => setTimeout(r, 20));
    const seen = await p.eval<number[][]>('seen');
    assert.ok(seen.length > 0, 'the panel says that it is on its way');
    for (const [at, to] of seen) assert.ok(to === 600 && at < 600, `${at} of ${to}`);
    const [r] = await p.eval<{ tick: number; at: number | null; reached: number }[]>('kiln.reloads()'), [n] = await p.eval<{ first: number; there: number }[]>('kiln.news()');
    assert.deepEqual([r.tick, r.at, r.reached], [600, 1, 600]);
    assert.ok(n.first < n.there, 'a picture on the way');
    assert.doesNotMatch(await p.eval<string>('document.getElementById("state").textContent'), /running on/);
    const { run } = await import('../src/run.ts'), { loadMods } = await import('../src/load.ts');
    assert.equal(await p.eval<string>('kiln.hash()'), run(text, { ticks: 600, file: scene, mods: await loadMods(text, scene) }).hash);
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: clicks made while the new code catches up land where they were made, each in a tick of its own', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'click.kiln');
  // Writes down where the pointer is each time the button goes down.
  writeFileSync(join(game, 'click.ts'), "export default (k) => { k.component('hits', 'where it was clicked', [{ name: 'at', type: 'str', def: '' }]); k.system((w) => { const on = w.pressed.has('mouse'); for (const id of w.query('hits')) { const h = w.get(id, 'hits'); if (on && !h.at.endsWith('!')) h.at += `${Math.round(w.pointer.x / k.ONE)},${Math.round(w.pointer.y / k.ONE)}!`; if (!on && h.at.endsWith('!')) h.at = h.at.slice(0, -1) + ';'; } }); };\n");
  const text = 'world hz=60\nuse ./click.ts\nentity field\n  pos 0 0\n  box 40 30\n  hits\n';
  writeFileSync(scene, text);
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  try {
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    // Until its first frame the page does not know how big a unit is, and a click would be put down in pixels (a slow machine, CI's macOS).
    for (let i = 0; i < 500 && !(await p.eval<number>('kiln.stats().frames')); i++) await new Promise((r) => setTimeout(r, 20));
    // Clicks at places of the world: the view shows the field whole, with half a unit round it (`bounds` in web/player.ts).
    await p.eval(`(() => {
      const c = document.getElementById('view'), s = Math.min(c.clientWidth / 41, c.clientHeight / 31), left = (c.clientWidth - 41 * s) / 2, top = (c.clientHeight - 31 * s) / 2, box = c.getBoundingClientRect();
      window.mouse = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: box.left + left + (x + 0.5) * s, clientY: box.top + top + (y + 0.5) * s }));
      window.click = (x, y) => { mouse('pointermove', x, y); mouse('pointerdown', x, y); mouse('pointerup', x, y); };
      const f = window.fetch; window.asked = 0;
      window.fetch = (...a) => { if (/\\/v\\/\\d+\\/game\\//.test(String(a[0])) && !window.asked++) { click(23, 16); click(5, 7); mouse('pointermove', 30, 3); mouse('pointermove', 31, 4); } return f(...a); };
    })(), click(2, 3), kiln.runTo(30), 0`);
    assert.equal(await p.eval<string>("kiln.world.get(kiln.world.ids.get('field'), 'hits').at"), '2,3;');
    writeFileSync(scene, `# saved again\n${text}`);
    for (let i = 0; i < 250 && !(await p.eval<number>('kiln.reloads().length')); i++) await new Promise((r) => setTimeout(r, 20));
    // One made after it was there waits its turn behind the others.
    await p.eval('click(12, 20), kiln.runTo(60), 0');
    assert.equal(await p.eval<string>("kiln.world.get(kiln.world.ids.get('field'), 'hits').at"), '2,3;23,16;5,7;12,20;');
    const { run } = await import('../src/run.ts'), { loadMods } = await import('../src/load.ts');
    const log = await p.eval<string>('kiln.inputLog()');
    assert.equal(await p.eval<string>('kiln.hash()'), run(`# saved again\n${text}`, { input: log, ticks: 60, file: scene, mods: await loadMods(text, scene) }).hash, log);
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: a picture saved again is drawn in the running game, and a save in steps ends in what was saved last', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'pic.kiln');
  const sky = (color: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="${color}"/></svg>`;
  const text = 'world hz=60\nuse ./pic.ts\nentity sky\n  pos 0 0\n  box 8 8\n  sprite image=sky.svg\nentity dot\n  pos 1 1\n  vel 1\n  box 1 1\n  sprite color=#0000ff\n', script = (v: number): string => `export default (k) => { k.system((w) => { w.get(w.ids.get('dot'), 'vel').x = k.fx(${v}); }); };\n`;
  writeFileSync(scene, text); writeFileSync(join(game, 'pic.ts'), script(0)); writeFileSync(join(game, 'sky.svg'), sky('#00ff00'));
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page, wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  // The colour in the middle of the view, as the page's own frames leave it.
  const middle = `(() => { const c = document.getElementById('view'); return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3).join(); })()`;
  const until = async (what: string): Promise<void> => { for (let i = 0; i < 250 && !(await p.eval<boolean>(what)); i++) await wait(20); assert.ok(await p.eval<boolean>(what), `${what}: ${await p.eval<string>(middle)}`); };
  try {
    await until('kiln.watching()');
    await until(`${middle} === '0,255,0'`);
    await p.eval("document.getElementById('pause').click(), 0");
    await until('kiln.world.tick > 5');
    const at = await p.eval<number>('kiln.world.tick');
    writeFileSync(join(game, 'sky.svg'), sky('#ff00ff'));
    await until(`${middle} === '255,0,255'`);
    assert.ok(await p.eval<number>('kiln.world.tick') > at, 'the game goes on from where it was');
    // And a second time, and together with the scene.
    writeFileSync(join(game, 'sky.svg'), sky('#ff0000'));
    await until(`${middle} === '255,0,0'`);
    writeFileSync(join(game, 'sky.svg'), sky('#00ffff')); writeFileSync(scene, `# both\n${text}`);
    await until(`${middle} === '0,255,255'`);
    // Cut, written 30 ms later; and a script that comes 30 ms after its scene: whatever is told on the way, the last is what plays.
    writeFileSync(scene, ''); await wait(30); writeFileSync(scene, text.replace('entity dot', 'entity ball')); await wait(30); writeFileSync(join(game, 'pic.ts'), script(3).replace("'dot'", "'ball'"));
    await until("kiln.world.ids.has('ball') && kiln.world.get(kiln.world.ids.get('ball'), 'vel').x === 3 * 65536");
    assert.equal(await p.eval<string>('document.getElementById("error").textContent'), '');
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

for (const renderer of ['webgl2', 'webgpu']) test(`browser: a model saved again is drawn in the running game (${renderer})`, { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'model.kiln'), shape = (f: string): Buffer => readFileSync(new URL(`fixtures/shapes/${f}`, import.meta.url));
  // An OBJ is drawn by both; a glTF model only by WebGPU, where it is a box otherwise. `side.gltf` has its buffer in a file beside it.
  const text = `world hz=60\nentity a\n  pos -3 0 0\n  box 2 2 2\n  sprite mesh=a.obj\nentity b\n  pos 1 0 0\n  box 2 2 2\n  sprite mesh=b.glb\nentity c\n  pos -1 -3 0\n  box 2 2 2\n  sprite mesh=side.gltf\nentity eye\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -4 12\n`;
  const flat = (y: number): Buffer => Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, y, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1]).buffer);
  const side = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }], bufferViews: [{ buffer: 0, byteLength: 72 }], buffers: [{ uri: 'side.bin', byteLength: 72 }] });
  writeFileSync(scene, text); writeFileSync(join(game, 'a.obj'), shape('tetra.obj')); writeFileSync(join(game, 'b.glb'), readFileSync(ex('crate.glb'))); writeFileSync(join(game, 'side.gltf'), side); writeFileSync(join(game, 'side.bin'), flat(1));
  const query = `renderer=${renderer}`, player = await openPlayer(scene, { browser, watch: true, query }), p = player.page;
  const shot = (q = p): Promise<{ renderer: string; png: string }> => q.eval('kiln.shot()');
  try {
    let last = await shot();
    if (last.renderer !== renderer) return; // no WebGPU here
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    let seen = 0;
    const save = async (name: string, data: Buffer): Promise<{ at: number | null; error?: string }> => {
      writeFileSync(join(game, name), data);
      for (let i = 0; i < 250 && (await p.eval<number>('kiln.reloads().length')) <= seen; i++) await new Promise((r) => setTimeout(r, 20));
      return (await p.eval<{ at: number | null; error?: string }[]>('kiln.reloads()'))[seen++];
    };
    for (const [name, data] of [['a.obj', shape('bowl.obj')], ...renderer === 'webgpu' ? [['b.glb', readFileSync(ex('ball.glb'))], ['side.bin', flat(0.4)]] : []] as [string, Buffer][]) {
      const r = await save(name, data), now = await shot();
      assert.equal(r.at, null); assert.equal(r.error, undefined);
      assert.notEqual(now.png, last.png, `${name} looks as before`);
      last = now;
      // The picture is the one of a page opened now.
      const fresh = await openPlayer(scene, { browser, query });
      try { assert.equal((await shot(fresh.page)).png, now.png, `${name}: not the picture of a page opened now`); } finally { await fresh.close(); }
    }
    assert.deepEqual(p.errors(), []);
    if (renderer === 'webgpu') {
      // One cut short: said, and the model that was there stays.
      assert.match((await save('b.glb', readFileSync(ex('ball.glb')).subarray(0, 900))).error ?? '', /mesh b\.glb: /);
      assert.equal((await shot()).png, last.png);
      assert.match(await p.eval<string>('document.getElementById("error").textContent'), /^reload: mesh b\.glb/);
    }
  } finally { await player.close(); }
});

test('browser: a model that shapes a rigid body, saved again: the game runs again on the new shape, held against the old', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'fall.kiln'), shape = (f: string): string => readFileSync(new URL(`fixtures/shapes/${f}`, import.meta.url), 'utf8');
  const text = 'world hz=60 gravity=0,30 physics=box3d\nentity floor\n  pos -10 10 -10\n  box 20 1 20\n  solid\nentity t\n  pos 0 4 -1\n  box 2 2 2\n  rigid hull\n  quat 1 0 0 0\n  sprite color=teal mesh=t.obj\nentity eye\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -6 24\n';
  // The tetrahedron, and one with its tip moved.
  const tetra = shape('tetra.obj'), other = tetra.replace(/^v .*$/m, 'v 0.9 0.1 0.8');
  assert.notEqual(other, tetra);
  writeFileSync(scene, text); writeFileSync(join(game, 't.obj'), tetra);
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  try {
    for (let i = 0; i < 100 && !(await p.eval<boolean>('kiln.watching()')); i++) await new Promise((r) => setTimeout(r, 20));
    const was = await p.eval<string>('kiln.runTo(150)'), { run } = await import('../src/run.ts'), { loadBackend, physicsOf } = await import('../src/physics.ts');
    const headless = async (): Promise<string> => { await loadBackend(physicsOf(text), scene, text); return run(text, { ticks: 150, file: scene }).hash; };
    assert.equal(was, await headless());
    writeFileSync(join(game, 't.obj'), other);
    for (let i = 0; i < 500 && !(await p.eval<number>('kiln.reloads().length')); i++) await new Promise((r) => setTimeout(r, 20));
    const [r] = await p.eval<{ tick: number; at: number | null; reached: number; error?: string }[]>('kiln.reloads()'), now = await p.eval<string>('kiln.hash()');
    assert.equal(r.error, undefined);
    assert.notEqual(now, was);
    assert.equal(now, await headless());
    // They fall alike until one touches: the old shape is still the old one's in the comparison.
    assert.ok(r.at !== null && r.at > 0 && r.at < 150 && r.reached === 150, JSON.stringify(r));
    // And back: the first state again.
    writeFileSync(join(game, 't.obj'), tetra);
    for (let i = 0; i < 500 && (await p.eval<number>('kiln.reloads().length')) < 2; i++) await new Promise((q) => setTimeout(q, 20));
    assert.equal(await p.eval<string>('kiln.hash()'), was);
    assert.equal((await p.eval<{ at: number | null }[]>('kiln.reloads()'))[1].at, r.at);
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: a sound saved again is the one that plays next, and the track that plays goes on with it', { skip }, async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-reload-')), scene = join(game, 'tune.kiln');
  // Silence of so many samples at 8000 a second: its length tells which file it is.
  const wav = (n: number): Buffer => { const b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; };
  writeFileSync(join(game, 'hit.wav'), wav(800)); writeFileSync(join(game, 'song.wav'), wav(16000));
  writeFileSync(scene, 'world hz=60\nentity band\n  pos 0 0\n  sound hit:hit.wav song.wav\nentity hero\n  pos 0 0\n  vel 6\n  box 1 1\nentity g1\n  pos 5 0\n  box 1 1\n  trigger hero hit\nentity g2\n  pos 12 0\n  box 1 1\n  trigger hero hit\n');
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  const until = async (what: string): Promise<void> => { for (let i = 0; i < 250 && !(await p.eval<boolean>(what)); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(await p.eval<boolean>(what), what); };
  try {
    await until('kiln.watching()');
    // Each source as it starts: how long its sound is, whether it loops, how far in it starts.
    // And a clock to set: the page's own stands still until somebody has clicked in it.
    await p.eval(`window.clock = 0, Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { get: () => clock }), (() => { const s = AudioBufferSourceNode.prototype.start; window.began = []; AudioBufferSourceNode.prototype.start = function (w, at) { began.push([this.buffer.duration, this.loop, at ?? 0]); return s.call(this, w, at); }; })(), dispatchEvent(new KeyboardEvent('keydown', { key: 'q' })), 0`);
    await until('began.length === 1');
    await p.eval('kiln.runTo(60), 0');
    assert.deepEqual(await p.eval<number[][]>('began.map((b) => b.slice(0, 2))'), [[2, true], [0.1, false]]);
    writeFileSync(join(game, 'hit.wav'), wav(1600));
    // A system may tell of one save twice: what is waited for is the file, not how many times the page read one again.
    await until("kiln.reloads().some((r) => r.files.includes('hit.wav'))");
    assert.equal(await p.eval<number>('kiln.world.tick'), 60);
    assert.equal(await p.eval<number>('began.length'), 2, 'what is saved does not play by itself');
    await p.eval('kiln.runTo(130), 0');
    assert.deepEqual(await p.eval<number[]>('began[2].slice(0, 2)'), [0.2, false]);
    await p.eval('window.clock = 1.25, 0');
    writeFileSync(join(game, 'song.wav'), wav(24000));
    await until("kiln.reloads().some((r) => r.files.includes('song.wav'))");
    assert.deepEqual(await p.eval<number[]>('began[3]'), [3, true, 1.25], 'it goes on from where it was');
    assert.deepEqual(p.errors(), []);
  } finally { await player.close(); }
});

test('browser: rotation changes what is drawn, in 2D and by WebGPU', { skip }, async () => {
  for (const [scene, query, renderer] of [['windmill', '', '2d'], ['orrery3d', 'renderer=webgpu', 'webgpu']]) {
    const player = await openPlayer(ex(`${scene}.kiln`), { inputFile: ex(`${scene}.input`), browser, query });
    try {
      const shots = await player.page.eval<{ renderer: string; turned: string; flat: string }>(`(async () => {
        kiln.runTo(100);
        const first = await kiln.shot();
        for (const c of ['rot', 'quat']) for (const id of kiln.world.query(c)) kiln.world.drop(id, c);
        return { renderer: first.renderer, turned: first.png, flat: (await kiln.shot()).png };
      })()`);
      if (shots.renderer !== renderer) continue; // no WebGPU in this browser
      const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      assert.ok(compare(png(shots.turned), png(shots.flat)).changed > 0.01, `${scene}: turning made no difference to the frame`);
      assert.deepEqual(player.page.errors(), [], scene);
    } finally { await player.close(); }
  }
});

test('browser: glTF models are drawn by WebGPU with their materials, and as boxes by WebGL2', { skip }, async () => {
  const at = { tick: 10, inputFile: ex('gallery3d.input'), browser };
  const boxes = await look(ex('gallery3d.kiln'), { ...at, query: 'renderer=webgl2' });
  assert.equal(boxes.renderer, 'webgl2');
  assert.deepEqual(boxes.errors, []);
  const player = await openPlayer(ex('gallery3d.kiln'), { ...at, query: 'renderer=webgpu' });
  try {
    const shots = await player.page.eval<{ renderer: string; models: string; plain: string }>(`(async () => {
      kiln.runTo(10);
      const first = await kiln.shot();
      for (const id of kiln.world.query('sprite')) kiln.world.get(id, 'sprite').mesh = '';
      return { renderer: first.renderer, models: first.png, plain: (await kiln.shot()).png };
    })()`);
    if (shots.renderer !== 'webgpu') return; // no WebGPU in this browser
    assert.deepEqual(player.page.errors(), []);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    const models = png(shots.models), plain = png(shots.plain);
    assert.ok(compare(models, plain).changed > 0.03, 'the models made no difference to the frame');
    // Textures and highlights give many more distinct colors than flat-shaded boxes have.
    assert.ok(summarize(models).colors > summarize(plain).colors * 2, `colors ${summarize(models).colors} with models, ${summarize(plain).colors} without`);
  } finally { await player.close(); }
});

test('browser: clip poses a model by the tick: it moves, comes round, the same moment looks the same, and fade blends', { skip }, async () => {
  const player = await openPlayer(ex('rig3d.kiln'), { browser, query: 'renderer=webgpu' });
  try {
    const shots = await player.page.eval<{ renderer: string; a: string; b: string; again: string; still: string; blend: string; cut: string }>(`(async () => {
      // The flag of 'signal' takes four seconds to come round; the two reeds take one.
      kiln.world.despawn(kiln.world.match('signal')[0]);
      // The hopper lands at tick 31 and fades from its jump clip into idle over half a second:
      // at 46 it is halfway, unlike the same tick played with no fade.
      kiln.runTo(46);
      const blend = (await kiln.shot()).png;
      kiln.reset();
      kiln.world.despawn(kiln.world.match('signal')[0]);
      kiln.world.get(kiln.world.match('hopper')[0], 'clip').fade = 0;
      kiln.runTo(46);
      const cut = (await kiln.shot()).png;
      kiln.reset();
      kiln.world.despawn(kiln.world.match('signal')[0]);
      kiln.runTo(75);
      const a = await kiln.shot();
      kiln.runTo(90);
      const b = (await kiln.shot()).png;
      kiln.runTo(315);
      const again = (await kiln.shot()).png;
      for (const id of kiln.world.query('clip')) kiln.world.drop(id, 'clip');
      return { renderer: a.renderer, a: a.png, b, again, still: (await kiln.shot()).png, blend, cut };
    })()`);
    if (shots.renderer !== 'webgpu') return; // no WebGPU in this browser
    assert.deepEqual(player.page.errors(), []);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(png(shots.blend), png(shots.cut)).changed > 0.003, 'fade made no difference halfway through it');
    assert.ok(compare(png(shots.a), png(shots.b)).changed > 0.005, 'the animation did not move');
    // The walker has stopped by tick 40, and 315 is four periods of the reeds after 75.
    assert.ok(compare(png(shots.a), png(shots.again)).changed < 0.001, 'the same moment of the animation looks the same');
    assert.ok(compare(png(shots.again), png(shots.still)).changed > 0.005, 'without clip the model is at rest');
  } finally { await player.close(); }
});

test('browser: mix draws part of a second clip, and ik turns the reacher toward the lantern as it passes', { skip }, async () => {
  const player = await openPlayer(ex('reach3d.kiln'), { browser, query: 'renderer=webgpu' });
  try {
    const shots = await player.page.eval<{ renderer: string; left: string; right: string; straight: string; plain: string }>(`(async () => {
      const w = kiln.world, one = (name) => w.match(name)[0];
      kiln.runTo(20);
      const left = await kiln.shot();
      w.drop(one('reacher'), 'ik');
      const straight = (await kiln.shot()).png;
      // A pose is worked out again when the tick changes, as it does when a script sets w.
      kiln.reset();
      kiln.world.drop(kiln.world.match('reacher')[0], 'ik');
      kiln.world.get(kiln.world.match('swayer')[0], 'clip').w = 0;
      kiln.runTo(20);
      const plain = (await kiln.shot()).png;
      kiln.reset();
      kiln.runTo(240);
      return { renderer: left.renderer, left: left.png, right: (await kiln.shot()).png, straight, plain };
    })()`);
    if (shots.renderer !== 'webgpu') return; // no WebGPU in this browser
    assert.deepEqual(player.page.errors(), []);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(png(shots.left), png(shots.straight)).changed > 0.005, 'ik made no difference');
    assert.ok(compare(png(shots.straight), png(shots.plain)).changed > 0.003, 'mix made no difference');
    assert.ok(compare(png(shots.left), png(shots.right)).changed > 0.005, 'the reacher did not follow the lantern');
  } finally { await player.close(); }
});

test('browser: lights are seen by WebGPU, on the plain material and on a model', { skip }, async () => {
  const player = await openPlayer(ex('lamps3d.kiln'), { inputFile: ex('lamps3d.input'), browser, query: 'renderer=webgpu' });
  try {
    const shots = await player.page.eval<{ renderer: string; lit: string; dark: string; moved: string }>(`(async () => {
      kiln.runTo(90);
      const lit = await kiln.shot();
      kiln.runTo(150);
      const moved = (await kiln.shot()).png;
      for (const id of kiln.world.query('light')) kiln.world.comps.get('light').delete(id);
      return { renderer: lit.renderer, lit: lit.png, moved, dark: (await kiln.shot()).png };
    })()`);
    if (shots.renderer !== 'webgpu') return; // no WebGPU in this browser
    assert.deepEqual(player.page.errors(), []);
    const png = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(png(shots.moved), png(shots.dark)).changed > 0.1, 'the lights made no difference to the frame');
    assert.ok(compare(png(shots.lit), png(shots.moved)).changed > 0.02, 'the walking light did not move');
  } finally { await player.close(); }
});

// The hosts of built folders below are tests/site.ts: files by extension, under a sub-path as on a project page.
// Run a built scene to tick 90 with nothing pressed (a built folder has no recorded input).
const PLAY = `(async () => {
  const hash = kiln.runTo(90);
  return { hash, renderer: (await kiln.shot()).renderer };
})()`;

test('browser: a built folder plays a physics scene and a glTF scene from a plain static host', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend } = await import('../src/physics.ts');
  const { existsSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  if (!existsSync(ex('../backends/rapier/node_modules'))) return; // the optional backend is not installed
  const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  build(ex('tumble3d.kiln'), out);
  const site = await host(out);
  try {
    await loadBackend('rapier');
    for (const scene of ['tumble3d.kiln', 'gallery3d.kiln']) {
      const page = await openSite(browser, site, `?paused&offscreen&scene=${scene}`, { width: 960, height: 600 });
      const got = await page.eval<{ hash: string; renderer: string }>(PLAY);
      assert.equal(got.hash, run(readFileSync(ex(scene), 'utf8'), { ticks: 90 }).hash, scene);
      assert.deepEqual(page.errors(), [], scene);
    }
  } finally { site.close(); }
});

test('browser: a built folder plays rigid bodies shaped by their models and a joint that breaks, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend } = await import('../src/physics.ts');
  const { existsSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  if (!existsSync(ex('../backends/rapier/node_modules'))) return; // the optional backend is not installed
  const scene = fileURLToPath(new URL('fixtures/shapes/bridge.kiln', import.meta.url)), text = readFileSync(scene, 'utf8');
  const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // The part that reads models for shapes goes with it, and only with a game that has such a body.
  assert.ok(build(scene, out).parts.includes('shapes'));
  assert.ok(existsSync(join(out, 'engine/src/shapes.js')) && existsSync(join(out, 'game/bowl.obj')));
  const site = await host(out);
  try {
    await loadBackend('rapier', scene, text);
    const page = await openSite(browser, site, `?paused&offscreen&scene=bridge.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ hash: string }>(PLAY);
    const want = run(text, { ticks: 90 });
    assert.ok(want.world.events.some((e) => e.name === 'snap'), 'the rope did not snap by tick 90');
    assert.equal(got.hash, want.hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a built 2D game plays rigid bodies kept on the plane, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend } = await import('../src/physics.ts');
  const { existsSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  if (!existsSync(ex('../backends/rapier/node_modules'))) return; // the optional backend is not installed
  const scene = fileURLToPath(new URL('fixtures/flat/room.kiln', import.meta.url)), text = readFileSync(scene, 'utf8');
  const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // The part that keeps bodies on the plane goes with a 2D game that has physics, and the 3D view does not.
  const made = build(scene, out);
  assert.ok(made.parts.includes('flat') && !made.parts.includes('3d'), made.parts.join(' '));
  assert.ok(existsSync(join(out, 'engine/src/flat.js')));
  const site = await host(out);
  try {
    await loadBackend('rapier', scene, text);
    const page = await openSite(browser, site, `?paused&offscreen&scene=room.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ hash: string }>(PLAY);
    assert.equal(got.hash, run(text, { ticks: 90 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

// 2026-12-19: a 2D scene with rigid bodies and no backend named runs on Box2D, and a build ships it: the compat build on a
// plain static host, the threaded one on a cross-origin isolated host (as kiln desktop serves it). Both reach the hash
// headless Node does on one thread, also with enough bodies (1,000) that the isolated page steps them on its workers.
test('browser: a built 2D game runs on Box2D by default, compat on a plain host and threaded when isolated, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend, physicsOf } = await import('../src/physics.ts');
  const { existsSync, mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const room = readFileSync(fileURLToPath(new URL('fixtures/flat/room.kiln', import.meta.url)), 'utf8').replace(' physics=rapier', '');
  let crates = 'world gravity=0,30\nentity floor\n  pos -2 41\n  box 64 1\n  solid\n';
  for (let i = 0; i < 1000; i++) crates += `entity c${i}\n  pos ${(i % 50) * 1.2} ${40 - Math.floor(i / 50) * 1.1}\n  box 1 1\n  rigid\n`;
  const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  const src = mkdtempSync(join(tmpdir(), 'kiln-box2d-'));
  writeFileSync(join(src, 'room.kiln'), room);
  writeFileSync(join(src, 'crates.kiln'), crates);
  assert.equal(physicsOf(room), 'box2d');
  const made = build(join(src, 'room.kiln'), out);
  assert.ok(made.parts.includes('box2d') && !made.parts.includes('rapier'), made.parts.join(' '));
  for (const f of ['index.js', 'worker.js', 'kbox2d.wasm', 'kbox2d-compat.wasm', 'LICENSE']) assert.ok(existsSync(join(out, 'engine/backends/box2d', f)), f);
  await loadBackend('box2d', 'room.kiln', room);
  const want = { 'room.kiln': run(room, { ticks: 90 }).hash, 'crates.kiln': run(crates, { ticks: 90 }).hash };
  for (const isolated of [false, true]) {
    const site = await host(out, isolated);
    try {
      for (const scene of ['room.kiln', 'crates.kiln']) {
        // Count the workers the page starts, and any that fails.
        const init = `window.workers = 0; window.workerErrors = []; const W = Worker; window.Worker = class extends W { constructor(...a) { super(...a); workers++; this.addEventListener('error', (e) => workerErrors.push(String(e.message))); } };`;
        const page = await openSite(browser, site, `?paused&offscreen&scene=${scene}`, { width: 960, height: 600 }, { init });
        // One tick makes the world (and starts the workers of a big one); the page then waits until they are up, as frames
        // would, so that the 89 ticks after it are stepped on them.
        const got = await page.eval<{ hash: string; build: string; threads: number; cores: number; workers: number; ready: number; workerErrors: string[] }>(`(async () => {
          const b = await import('./engine/backends/box2d/index.js');
          kiln.runTo(1);
          for (let i = 0; i < 250 && b.READY < workers; i++) await new Promise((r) => setTimeout(r, 20));
          const hash = kiln.runTo(90);
          return { hash, build: b.BUILD, threads: b.THREADS, cores: navigator.hardwareConcurrency, workers, ready: b.READY, workerErrors };
        })()`);
        assert.equal(got.build, isolated ? 'deluxe' : 'compat', scene);
        if (isolated) assert.equal(got.threads, Math.min(4, got.cores), scene);
        // Workers only for a world of 1,000 dynamic bodies or more, and only where the page is isolated.
        assert.equal(got.workers, isolated && scene === 'crates.kiln' ? got.threads - 1 : 0, scene);
        assert.equal(got.ready, got.workers, `${scene}: workers up before tick 2`);
        assert.deepEqual(got.workerErrors, [], scene);
        assert.equal(got.hash, want[scene as keyof typeof want], `${scene} isolated=${isolated}`);
        assert.deepEqual(page.errors(), [], scene);
      }
    } finally { site.close(); }
  }
});

// Windows now and then refuses Chrome a connection to its own machine (5 of 28,855 opens of a built page, 2026-12-22):
// a game (`kiln desktop` serves it so) then showed a line of text and no game.
test('browser: a game one of whose files does not arrive is opened once more, and only then says so', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { createServer } = await import('node:http');
  const { existsSync, extname } = { ...await import('node:fs'), ...await import('node:path') };
  const src = mkdtempSync(join(tmpdir(), 'kiln-lost-')), out = mkdtempSync(join(tmpdir(), 'kiln-lost-site-'));
  writeFileSync(join(src, 'one.kiln'), 'entity a\n  pos 0 0\n  box 1 1\n  car\n');
  build(join(src, 'one.kiln'), out);
  // Every connection the file `lost` is asked for on is cut, in the first `pages` openings of the page.
  let lost = '', pages = 0, opened = 0;
  const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.slice(1) || 'index.html';
    if (path === 'index.html') opened++;
    if (path === lost && opened <= pages) return void req.socket.destroy();
    if (!existsSync(join(out, path))) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' }).end(readFileSync(join(out, path)));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/?paused`;
  const end = `(async () => { for (let i = 0; i < 500 && !window.kiln && !document.getElementById('error').textContent; i++) await new Promise((r) => setTimeout(r, 20));
    return { runs: !!window.kiln, says: document.getElementById('error').textContent, mark: sessionStorage.getItem('kiln again'), save: localStorage.getItem('a save') }; })()`;
  const go = async (file: string, lostIn: number): Promise<{ got: { runs: boolean; says: string; mark: string | null; save: string | null }; opened: number }> => {
    lost = file; pages = lostIn; opened = 0;
    const page = await browser.open(url, { width: 320, height: 200 }, { init: "localStorage.setItem('a save', 'kept')" });
    try {
      for (let i = 0; ; i++) {
        // The page may be leaving for its second time just then.
        try { const got = await page.eval<any>(end); if (got.runs || got.mark === null || i > 5) return { got, opened }; } catch (e) { if (i > 20) throw e; }
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally { await page.close(); }
  };
  try {
    assert.ok(existsSync(join(out, 'engine/src/car.js')));
    // A module of the player, one it asks for itself, and a file it fetches.
    for (const file of ['engine/src/scene.js', 'engine/src/car.js', 'game/one.kiln']) {
      const { got, opened } = await go(file, 0);
      assert.deepEqual([got, opened], [{ runs: true, says: '', mark: null, save: 'kept' }, 1], file);
      const back = await go(file, 1);
      assert.deepEqual([back.got, back.opened], [{ runs: true, says: '', mark: null, save: 'kept' }, 2], `${file}: lost once`);
      const gone = await go(file, Infinity);
      assert.equal(gone.opened, 2, `${file}: opened once more and no more`);
      assert.match(gone.got.says, /^the player did not start: one of its files did not arrive/, file);
      assert.deepEqual([gone.got.runs, gone.got.mark, gone.got.save], [false, null, 'kept'], file);
    }
    // An error of the game's own is said at once.
    writeFileSync(join(out, 'game/one.kiln'), 'entity a\n  nosuch 1\n');
    const wrong = await go('', 0);
    assert.equal(wrong.opened, 1);
    assert.match(wrong.got.says, /nosuch/);
  } finally { server.close(); server.closeAllConnections(); }
});

// 2026-12-21: kiln desktop's page is cross-origin isolated (Box2D's threads). With COEP require-corp a picture on another site
// that sends no Cross-Origin-Resource-Policy was blocked and the sprite fell back to its box; credentialless loads it.
test('browser: a desktop game shows a picture from another site and stays cross-origin isolated', { skip }, async () => {
  const { stage } = await import('../src/desktop.ts');
  const { createServer } = await import('node:http');
  const src = mkdtempSync(join(tmpdir(), 'kiln-far-')), dir = mkdtempSync(join(tmpdir(), 'kiln-far-stage-'));
  const far = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="red"/></svg>'); });
  await new Promise<void>((ok) => far.listen(0, '127.0.0.1', ok));
  const art = `http://127.0.0.1:${(far.address() as import('node:net').AddressInfo).port}/hero.svg`;
  writeFileSync(join(src, 'farart.kiln'), `entity a\n  pos 0 0\n  box 1 1\n  sprite @ white ${art}\n`);
  let child: ReturnType<typeof spawn> | undefined;
  try {
    assert.deepEqual(stage(join(src, 'farart.kiln'), dir).remote, [art]);
    child = spawn(process.execPath, [fileURLToPath(new URL('../src/launcher.cjs', import.meta.url)), dir, '--serve']);
    const url = await new Promise<string>((ok, no) => { child!.stdout!.once('data', (d) => ok(/http:\S+/.exec(String(d))![0])); child!.once('exit', () => no(new Error('launcher stopped'))); });
    // The launcher's own server, over TCP as a player has it.
    const requests = new Requests(), page = await browser.open(`${url}?paused&offscreen`, { width: 960, height: 600 }, { network: requests.network });
    await started(page, requests);
    const got = await page.eval<{ isolated: boolean; loaded: boolean }>(`(async () => {
      const im = new Image();
      const loaded = await new Promise((r) => { im.onload = () => r(im.naturalWidth > 0); im.onerror = () => r(false); im.src = ${JSON.stringify(art)}; });
      return { isolated: crossOriginIsolated, loaded };
    })()`);
    assert.equal(got.isolated, true);
    assert.equal(got.loaded, true, 'the picture on another site was blocked');
  } finally { child?.kill(); far.close(); far.closeAllConnections(); }
});

// 2026-12-22: a built game drew a model on another site as its box: the build said the player loads it from there, and left
// out the glTF reader, which it brought only for a model file in the folder.
test('browser: a built game draws a model from another site as it draws the same one from its folder', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { readFileSync: read, copyFileSync } = await import('node:fs');
  const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
  const far = await listen((url) => ({ path: url, body: read(ex(url.slice(1))) }), { 'access-control-allow-origin': '*' });
  const scene = (at: string): string => `entity cam\n  pos 0 0 0\n  eye 0 -3 8\n${['crate.glb', 'totem.gltf', 'rock.meshopt.glb'].map((f, i) => `entity m${i}\n  pos ${i * 2.5 - 3.5} 0 0\n  box 2 2 2\n  sprite white mesh=${at}${f}\n`).join('')}`;
  const shown = async (text: string, files: string[], how?: string): Promise<{ png: string; errors: string[]; parts: string[]; remote: string[] }> => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-farm-')), out = join(dir, 'out');
    writeFileSync(join(dir, 'a.kiln'), text);
    if (how) writeFileSync(join(dir, 'a.ts'), how);
    for (const f of files) copyFileSync(ex(f), join(dir, f));
    const made = build(join(dir, 'a.kiln'), out), site = await host(out, false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen&renderer=webgpu', { width: 480, height: 300 });
      return { png: await page.eval<string>('(async () => { kiln.runTo(2); return (await kiln.shot()).png; })()'), errors: page.errors(), parts: made.parts, remote: made.remote };
    } finally { site.close(); }
  };
  try {
    const files = ['crate.glb', 'totem.gltf', 'rock.meshopt.glb'], near = await shown(scene(''), [...files, 'totem.bin', 'totem.png', 'totem_n.png']), there = await shown(scene(far.url), []);
    assert.deepEqual([near.errors, there.errors, there.remote], [[], [], files.map((f) => far.url + f).sort()]);
    assert.equal(there.png, near.png, 'the same picture');
    assert.notEqual(near.png, (await shown(scene('').replace(/ mesh=\S+/g, ''), [])).png, 'and not that of the boxes');
    // Named by a script alone.
    const by = `export default (k) => k.system((w) => { for (const id of w.query('sprite')) w.get(id, 'sprite').mesh = '${far.url}' + ['crate.glb', 'totem.gltf', 'rock.meshopt.glb'][+w.names[id].slice(1)]; });\n`;
    assert.ok(!(await shown(`use ./a.ts\n${scene('').replace(/ mesh=\S+/g, '')}`, [], by)).parts.includes('gltf'), 'an address put together is not seen');
    const whole = await shown(`use ./a.ts\n${scene('').replace(/ mesh=\S+/g, '')}`, [], by.replace(`'${far.url}' + ['crate.glb', 'totem.gltf', 'rock.meshopt.glb']`, JSON.stringify(files.map((f) => far.url + f))));
    assert.equal(whole.png, near.png, 'named by a script');
  } finally { far.close(); }
});

// 2026-12-21: a 2D scene runs on Box2D unasked, judged from its text. A pre script that lifts something off z = 0 (or adds an
// eye) before the first tick makes it 3D: run and test stop with K104, and a built page used to drop that check and step it
// flat. It stops with the same K104 now.
test('browser: a built game whose pre script makes its 2D scene 3D before the first tick stops with K104, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { command } = await import('../src/commands.ts');
  const src = mkdtempSync(join(tmpdir(), 'kiln-lift-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  writeFileSync(join(src, 'lift.ts'), "export default (k) => {\n  let done = false;\n  k.system((w) => {\n    if (done) return;\n    done = true;\n    for (const id of w.query('solid')) w.get(id, 'pos').z = 65536;\n  });\n};\n");
  // The same with an eye: a script adds one to the crate.
  writeFileSync(join(src, 'look.ts'), "export default (k) => {\n  let done = false;\n  k.system((w) => {\n    if (done) return;\n    done = true;\n    w.add(w.ids.get('crate'), 'eye', {});\n  });\n};\n");
  const body = 'world gravity=0,30\nentity floor\n  pos 0 10\n  box 20 1\n  solid\nentity crate\n  pos 0 0\n  box 1 1\n  rigid\n';
  writeFileSync(join(src, 'lift.kiln'), `use ./lift.ts\n${body}`);
  writeFileSync(join(src, 'look.kiln'), `use ./look.ts\n${body}`);
  for (const scene of ['lift.kiln', 'look.kiln']) assert.match((await command('run', { file: join(src, scene), ticks: 10 })).text, /^E K104 .*physics=box2d is 2D only/m, scene);
  build(join(src, 'lift.kiln'), out);
  const site = await host(out);
  try {
    for (const scene of ['lift.kiln', 'look.kiln']) {
      const page = await openSite(browser, site, `?paused&offscreen&scene=${scene}`, { width: 960, height: 600 });
      const got = await page.eval<string>(`(async () => {
        try { return 'ran to ' + kiln.runTo(10); } catch (e) { return String(e?.message ?? e) + ' ' + JSON.stringify(e?.diags ?? ''); }
      })()`);
      assert.match(got, /K104/, `${scene}: ${got}`);
    }
  } finally { site.close(); }
});

// 2026-12-21: a page that cannot start workers. Where `new Worker` throws (a SecurityError, as some browsers and policies give)
// it threw inside the tick that first steps a big world and killed it; now the world steps on one thread, at the same hash.
// Chrome under a real CSP worker-src 'none' makes the workers and fails them later: they never come up, and the world steps
// on the stepping thread, at the same hash.
test('browser: a built 2D game whose page cannot start workers steps a big world on one thread, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend } = await import('../src/physics.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  let crates = 'world gravity=0,30\nentity floor\n  pos -2 41\n  box 64 1\n  solid\n';
  for (let i = 0; i < 1000; i++) crates += `entity c${i}\n  pos ${(i % 50) * 1.2} ${40 - Math.floor(i / 50) * 1.1}\n  box 1 1\n  rigid\n`;
  const out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  const src = mkdtempSync(join(tmpdir(), 'kiln-box2d-'));
  writeFileSync(join(src, 'crates.kiln'), crates);
  build(join(src, 'crates.kiln'), out);
  await loadBackend('box2d', 'crates.kiln', crates);
  const want = run(crates, { ticks: 90 }).hash;
  for (const how of ['throws', 'csp'] as const) {
    const site = await host(out, true, how === 'csp' ? { 'content-security-policy': "worker-src 'none'" } : {});
    try {
      const init = how === 'throws'
        ? `window.tried = 0; window.Worker = class { constructor() { tried++; throw new DOMException("Refused to create a worker (worker-src 'none')", 'SecurityError'); } };`
        : `window.tried = 0; const W = Worker; window.Worker = class extends W { constructor(...a) { tried++; super(...a); } };`;
      const page = await openSite(browser, site, `?paused&offscreen&scene=crates.kiln`, { width: 960, height: 600 }, { init });
      const got = await page.eval<{ hash: string; build: string; threads: number; tried: number; ready: number; error: string }>(`(async () => {
        const b = await import('./engine/backends/box2d/index.js');
        try { kiln.runTo(1); await new Promise((r) => setTimeout(r, 300)); return { hash: kiln.runTo(90), build: b.BUILD, threads: b.THREADS, tried, ready: b.READY, error: '' }; }
        catch (e) { return { hash: '', build: b.BUILD, threads: b.THREADS, tried, ready: b.READY, error: String(e) }; }
      })()`);
      assert.equal(got.build, 'deluxe', how);
      if (got.threads < 2) return; // one core: no worker is asked for
      assert.equal(got.error, '', how);
      assert.equal(got.tried, how === 'throws' ? 1 : got.threads - 1, `${how}: one failed worker is enough to stop asking`);
      assert.equal(got.ready, 0, how);
      assert.equal(got.hash, want, how);
    } finally { site.close(); }
  }
});

// A built page goes back by the input it recorded, to the states a run of that input has. (Until
// 2026-12-22 nothing tested that in a build.)
test('browser: a built page goes back to an earlier tick and on again, and takes other input from there', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const text = 'world hz=60 gravity=0,20\nentity cam\n  pos 0 0\n  camera 24 16\nentity floor\n  pos -12 6\n  box 24 1\n  solid\n  sprite white\nentity hero\n  pos 0 5\n  box 1 1\n  vel\n  body\n  ctrl 5 9\n  sprite red\nentity go\n  pos 4 -6\n  box 4 2\n  button Go reset:hero\n';
  const dir = mkdtempSync(join(tmpdir(), 'kiln-back-')), out = join(dir, 'out');
  writeFileSync(join(dir, 'g.kiln'), text);
  build(join(dir, 'g.kiln'), out);
  const site = await host(out, false);
  try {
    const page = await openSite(browser, site, '?paused&offscreen', { width: 640, height: 400 });
    const key = (type: string, k: string): string => `dispatchEvent(new KeyboardEvent('${type}', { key: '${k}' }))`, now = '[kiln.world.tick, kiln.hash()]';
    const click = "(() => { const c = document.getElementById('view'), r = c.getBoundingClientRect(); for (const t of ['pointermove', 'pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(t, { clientX: r.left + 450, clientY: r.top + 80, bubbles: true })); })()";
    await page.eval(`kiln.runTo(10), ${key('keydown', 'ArrowRight')}, kiln.runTo(30), ${key('keydown', 'z')}, kiln.runTo(40), ${key('keyup', 'z')}, ${click}, kiln.runTo(70), ${key('keyup', 'ArrowRight')}, kiln.runTo(100), 0`);
    const input = await page.eval<string>('kiln.inputLog()');
    assert.match(input, /^10 right down\n30 a down\n.*\n40 .*70 right up$/s);
    const at = (t: number, i = input): [number, string] => [t, run(text, { input: i, ticks: t, file: 'g.kiln' }).hash];
    assert.deepEqual(await page.eval(now), at(100));
    for (const t of [35, 90, 0, 60]) assert.deepEqual(await page.eval(`kiln.seek(${t}), ${now}`), at(t), `at ${t}`);
    // From 60 on another way: what was pressed after it is forgotten.
    await page.eval(`${key('keydown', 'ArrowLeft')}, kiln.runTo(80), ${key('keyup', 'ArrowLeft')}, kiln.runTo(120), 0`);
    const other = await page.eval<string>('kiln.inputLog()');
    assert.match(other, /60 left down\n80 left up$/);
    assert.deepEqual(await page.eval(now), at(120, other));
    assert.deepEqual(await page.eval(`kiln.seek(50), kiln.seek(110), ${now}`), at(110, other));
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

// 2026-12-22: a 3D game on physics=box3d ships one build of Box3D, the threaded one. A plain page runs it on one thread with a
// memory of its own, a cross-origin isolated one on up to 4 threads, and one whose workers cannot start on the stepping
// thread; each reaches the hash headless Node does. `crates` has bodies enough to be handed to the threads.
test('browser: a built 3D game runs on Box3D, on one thread on a plain host and on several when isolated, as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { loadBackend } = await import('../src/physics.ts');
  const { copyFileSync, existsSync } = await import('node:fs');
  const from = (f: string): string => fileURLToPath(new URL(`fixtures/shapes/${f}`, import.meta.url));
  const bridge = readFileSync(from('bridge.kiln'), 'utf8').replace('physics=rapier', 'physics=box3d');
  let crates = 'world hz=60 gravity=0,30 physics=box3d\nentity eye\n  pos 10 -6 -14\n  eye 0 -2 0\nentity floor\n  pos -2 1 -2\n  box 48 1 48\n  solid\n';
  for (let i = 0; i < 3200; i++) crates += `entity c${i}\n  pos ${(i % 20) * 1.2} ${-1 - Math.floor(i / 400) * 1.1} ${(Math.floor(i / 20) % 20) * 1.2}\n  box 1 1 1\n  rigid${i % 4 ? '' : ' ball'}\n`;
  const src = mkdtempSync(join(tmpdir(), 'kiln-box3d-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  writeFileSync(join(src, 'bridge.kiln'), bridge);
  writeFileSync(join(src, 'crates.kiln'), crates);
  // A script that gives most of many bodies, come to rest, a speed in one tick: waking them, the module asks for memory in the
  // middle of that, and on a plain page its arrays are then made anew.
  let kicks = 'world hz=60 gravity=0,30 physics=box3d\nuse ./kicks.ts\nentity eye\n  pos 0 -20 -40\n  eye 0 0 0\nentity floor\n  pos -2 0 -2\n  box 60 1 60\n  solid\n';
  for (let i = 0; i < 1600; i++) kicks += `entity r${i}\n  pos ${(i % 40) * 1.3} -1.5 ${Math.floor(i / 40) * 1.3}\n  box 1 0.9 1\n  rigid\n`;
  writeFileSync(join(src, 'kicks.kiln'), kicks);
  writeFileSync(join(src, 'kicks.ts'), "export default (k) => { k.system((w) => { if (w.tick > 59 && w.tick % 30 === 0) for (const id of w.query('rigid')) { if ((id * 7 + w.tick) % 10 > 5) continue; const v = w.get(id, 'vel'); v.y = -(3 + (id * 5 + w.tick) % 7) * 65536; v.x = ((id * 3 + w.tick) % 5 - 2) * 40000; } }); };\n");
  for (const f of ['bowl.obj', 'tetra.obj']) copyFileSync(from(f), join(src, f));
  const made = build(join(src, 'bridge.kiln'), out);
  assert.ok(made.parts.includes('box3d') && !made.parts.includes('rapier'), made.parts.join(' '));
  for (const f of ['index.js', 'kbox3d.mjs', 'kbox3d.wasm', 'LICENSE']) assert.ok(existsSync(join(out, 'engine/backends/box3d', f)), f);
  for (const f of ['kbox3d-compat.mjs', 'kbox3d-compat.wasm']) assert.ok(!existsSync(join(out, 'engine/backends/box3d', f)), `${f} is not shipped`);
  await loadBackend('box3d', join(src, 'bridge.kiln'), bridge);
  // (In a process of its own, so that its script does not stay loaded here.)
  const kicked = /hash=(\w{8})/.exec((await import('node:child_process')).execFileSync(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'run', join(src, 'kicks.kiln'), '--ticks', '130'], { encoding: 'utf8' }))![1]!;
  const ticks = { 'bridge.kiln': 90, 'crates.kiln': 40, 'kicks.kiln': 130 }, scenes = Object.keys(ticks) as (keyof typeof ticks)[];
  const want = { 'bridge.kiln': run(bridge, { ticks: 90 }).hash, 'crates.kiln': run(crates, { ticks: 40 }).hash, 'kicks.kiln': kicked };
  const count = 'window.tried = 0; const W = Worker; window.Worker = class extends W { constructor(...a) { tried++; super(...a); } };';
  const hosts = [
    { how: 'plain', isolated: false, headers: {}, init: count },
    { how: 'isolated', isolated: true, headers: {}, init: count },
    { how: 'csp', isolated: true, headers: { 'content-security-policy': "worker-src 'none'" }, init: count },
    { how: 'throws', isolated: true, headers: {}, init: `window.tried = 0; window.Worker = class { constructor() { tried++; throw new DOMException("Refused to create a worker (worker-src 'none')", 'SecurityError'); } };` },
  ];
  for (const { how, isolated, headers, init } of hosts) {
    const site = await host(out, isolated, headers);
    try {
      for (const scene of how === 'plain' || how === 'isolated' ? scenes : ['crates.kiln'] as const) {
        const page = await openSite(browser, site, `?paused&offscreen&scene=${scene}`, { width: 960, height: 600 }, { init });
        const got = await page.eval<{ hash: string; build: string; threads: number; ready: number; tried: number; isolated: boolean; error: string }>(`(async () => {
          const b = await import('./engine/backends/box3d/index.js');
          let hash = '', error = '';
          // The first tick asks for the workers; they come up between ticks.
          try { kiln.runTo(1); for (let i = 0; i < 100 && b.READY < tried && ${how === 'isolated'}; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 200)); hash = kiln.runTo(${ticks[scene]}); } catch (e) { error = String(e); }
          return { hash, build: b.BUILD, threads: b.THREADS, ready: b.READY, tried, isolated: crossOriginIsolated, error };
        })()`), at = `${scene} ${how}`;
        assert.equal(got.error, '', at);
        assert.equal(got.isolated, isolated, at);
        assert.doesNotMatch(got.build, /compat/, at);
        assert.equal(got.hash, want[scene], at);
        if (!isolated) assert.equal(got.threads, 1, at);
        // (The small scene may ask for one worker, late, on a machine where its steps take long.)
        if (scene === 'crates.kiln') {
          // Two threads to begin with; a third is asked for if there is time to try it.
          assert.ok(got.tried >= Math.min(1, got.threads - 1) && got.tried <= (how === 'isolated' ? got.threads - 1 : 1), `${at}: ${got.tried} workers asked for`);
          assert.ok(how === 'isolated' ? got.ready >= Math.min(1, got.tried) : got.ready === 0, `${at}: ${got.ready} workers up`);
        }
        // A page's policy that refuses a worker is written on its console by the browser itself.
        if (how !== 'csp') assert.deepEqual(page.errors(), [], at);
      }
    } finally { site.close(); }
  }
});

// 2026-12-21 (#290's second check, #322's three reviews): a scene with rigid bodies, no backend named and scripts. The
// build asks which backend with the scene's scripts loaded, one process per scene (src/backendof.ts), and writes its
// answer into the built scene as physics= (src/build.ts `stamp`), so the page never chooses on its own. Each game here
// is built, opened, and checked against headless (`kiln run` in a process of its own, so no script stays loaded here):
// the backend the page runs on, its hash at tick 60, no errors, and the build's warnings. Before: the page chose from
// the eye alone, or the build chose from the text by hand, or read a script's console.log as its answer, or judged one
// scene with another's scripts still loaded, and the page stopped with K130.
test('browser: a built game with rigid bodies and scripts runs on the backend headless runs it on', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { execFileSync } = await import('node:child_process');
  // A component only the script defines, so the scene does not parse without it.
  const stroll = "export default (k: any): void => { k.component('stroll', 'walks', [{ name: 'speed', type: 'fx' }]); };\n";
  const fx = (name: string, def: number | string, type = 'fx'): string => `{ name: '${name}', type: '${type}', def: ${JSON.stringify(def)} }`;
  const rigidFields = [fx('shape', 'box', 'str'), fx('density', 65536), fx('bounce', 0), fx('friction', 32768), fx('damp', 0), fx('spin', 0), fx('ccd', 0, 'int')];
  const floor = 'world hz=60 gravity=0,15,0\nuse ./s.ts\nentity floor\n  pos -5 1\n  box 10 1 10\n  solid\nentity guard\n  pos 3 -1\n  stroll 2\n';
  const crate = (pos: string, ind = '  '): string => `entity crate\n${ind}pos ${pos}\n${ind}box 1 1 1\n${ind}rigid\n`;
  type Game = { name: string; files: Record<string, string>; entry?: string; physics: string; warn?: RegExp; headless?: false; ms?: number };
  const games: Game[] = [
    // The second check's scenes, and the table in #322: indent, z by name, a prefab no entity takes, a floor plan.
    { name: 'control', files: { 's.ts': stroll, 'game.kiln': floor + crate('0 -3 2') }, physics: 'box3d' },
    { name: 'tabs, z by name', files: { 's.ts': stroll, 'game.kiln': (floor + crate('x=0.5 y=-3 z=2')).replace(/\n {2}/g, '\n\t') }, physics: 'box3d' },
    { name: '4 spaces', files: { 's.ts': stroll, 'game.kiln': (floor + crate('0 -3 2')).replace(/\n {2}/g, '\n    ') }, physics: 'box3d' },
    { name: 'prefab no entity takes, with quat or eye', files: { 's.ts': stroll, 'game.kiln': `prefab q\n  quat 0 0 0.38 0.92\nprefab v\n  eye 0 -5 10\n${floor}${crate('0 -3')}` }, physics: 'box2d' },
    { name: 'floor plan spawns a rigid prefab', files: { 's.ts': stroll, 'game.kiln': `prefab c\n  box 1 1 1\n  rigid\n${floor}entity map\n  pos 0 -4\n  tiles 1 plane=xz spawn=c:c\n    .c\n    c.\n` }, physics: 'box3d' },
    // The first review of #322: pos z= then numbers, a comment after a number, a tile map's spawns at its z, one row of
    // a floor plan (tile rows indented by 4 spaces are the floor plans' own rows above).
    { name: 'pos z=0 1 2 3', files: { 's.ts': stroll, 'game.kiln': floor + crate('z=0 1 2 3') }, physics: 'box3d' },
    { name: '2# comment', files: { 's.ts': stroll, 'game.kiln': floor + crate('0 -3 2# up') }, physics: 'box3d' },
    { name: 'tile map at z = 2', files: { 's.ts': stroll, 'game.kiln': `prefab c\n  box 1 1\n  rigid\n${floor}entity map\n  pos 0 -4 2\n  vel\n  tiles 1 spawn=c:c\n    .c\n` }, physics: 'box3d' },
    { name: 'one row of a floor plan', files: { 's.ts': stroll, 'game.kiln': `prefab c\n  box 1 1 1\n  rigid\n${floor}entity map\n  pos 0 -4\n  tiles 1 plane=xz spawn=c:c\n    .c\n` }, physics: 'box2d' },
    // The second review of #322 (A, B): a script that redefines vel or rigid with a field more.
    { name: 'A: vel with grip', files: { 's.ts': `export default (k: any): void => { k.component('vel', 'moves', [${[fx('x', 0), fx('y', 0), fx('z', 0), fx('grip', 0)].join(', ')}]); };\n`, 'game.kiln': 'world gravity=0,15,0\nuse ./s.ts\nentity floor\n  pos -5 1\n  box 10 1\n  solid\nentity crate\n  pos 0 -3\n  box 1 1\n  rigid\nentity mover\n  pos 0 0 2\n  box 1 1\n  vel 1 0 0 grip=2\n' }, physics: 'box2d' },
    { name: 'B: rigid with team', files: { 's.ts': `export default (k: any): void => { k.component('rigid', 'falls', [${[...rigidFields, fx('team', 0, 'int')].join(', ')}]); };\n`, 'game.kiln': 'world gravity=0,15,0\nuse ./s.ts\nentity floor\n  pos -5 1\n  box 10 1\n  solid\nentity crate\n  pos 0 -3\n  box 1 1\n  rigid team=2\n' }, physics: 'box2d' },
    // The third review of #322. ①: a script that prints (the build read that line as its answer).
    { name: '① a script that prints', files: { 's.ts': `export default (k: any): void => { console.log('box3d'); ${stroll.slice(stroll.indexOf('k.component'), stroll.lastIndexOf('}'))} k.system(() => { console.log('box3d'); }); };\n`, 'game.kiln': floor + crate('0 -3') }, physics: 'box2d' },
    // ②: a word headless refuses (K121), inside a block comment: not run, so not refused.
    { name: '② a block comment', files: { 's.ts': `/* Not Math.random() nor Date.now():\n   w.rand() and w.tick. */\n${stroll}`, 'game.kiln': floor + crate('0 -3 2') }, physics: 'box3d' },
    // ③ and ④: b.kiln is 2D and is judged with its own scripts only, not with a.kiln's (one process judged every scene,
    // in turn, so a.ts's pos stayed defined); a.kiln parses without its script, which makes pos stand at z = 1 unless
    // told otherwise, so it is 3D (④: supported, the build asks every scene with rigid bodies, scripts and no physics=).
    { name: '③ b after a', entry: 'b.kiln', files: { 'a.ts': `export default (k: any): void => { k.component('pos', 'where', [${[fx('x', 0), fx('y', 0), fx('z', 65536)].join(', ')}]); };\n`, 'a.kiln': 'world gravity=0,15\nuse ./a.ts\nentity floor\n  pos -5 1\n  box 10 1 1\n  solid\nentity crate\n  pos 0 -3\n  box 1 1 1\n  rigid\n', 'b.ts': "export default (k: any): void => { k.component('tag2', 'marks', []); };\n", 'b.kiln': 'world gravity=0,15\nuse ./b.ts\nentity floor\n  pos -5 1\n  box 10 1\n  solid\nentity crate\n  pos 0 -3\n  box 1 1\n  rigid\n' }, physics: 'box2d' },
    { name: '④ a script changes what pos defaults to', entry: 'a.kiln', files: {}, physics: 'box3d' },
    // No answer in time (a script that never ends loading where there is no page): the build guesses, and says so.
    { name: 'timeout', files: { 's.ts': `export default (k: any): void => { if (typeof document === 'undefined') for (;;) {} ${stroll.slice(stroll.indexOf('k.component'), stroll.lastIndexOf('}'))} };\n`, 'game.kiln': floor + crate('0 -3') }, physics: 'box2d', warn: /^W K302 game\.kiln: .* as box2d, because they gave no answer within 2 s/, headless: false, ms: 2000 },
  ];
  const named = (n: string): Game => games.find((g) => g.name.startsWith(n))!;
  named('④').files = named('③').files;
  const kiln = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  for (const g of games) {
    const src = mkdtempSync(join(tmpdir(), 'kiln-backendof-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
    for (const [f, t] of Object.entries(g.files)) writeFileSync(join(src, f), t);
    const entry = g.entry ?? 'game.kiln';
    const made = build(join(src, entry), out, { scriptMs: g.ms });
    if (g.warn) assert.match(made.warnings.join('\n'), g.warn, g.name); else assert.deepEqual(made.warnings, [], g.name);
    assert.ok(made.parts.includes(g.physics), `${g.name}: ${made.parts.join(' ')}`);
    assert.match(readFileSync(join(out, 'game', entry), 'utf8'), new RegExp(`^world physics=${g.physics}\\b`, 'm'), g.name);
    const want = g.headless === false ? '' : /hash=(\w+)/.exec(execFileSync(process.execPath, [kiln, 'run', join(src, entry), '--ticks', '60'], { encoding: 'utf8' }))?.[1];
    const site = await host(out);
    try {
      const page = await openSite(browser, site, `?paused&offscreen${g.entry ? `&scene=${g.entry}` : ''}`, { width: 960, height: 600 });
      const got = await page.eval<{ hash: string; physics: string }>(`(async () => {
        return window.kiln ? { hash: kiln.runTo(60), physics: kiln.world.physics } : { hash: '', physics: '' };
      })()`);
      assert.deepEqual(page.errors(), [], g.name);
      assert.equal(got.physics, g.physics, g.name);
      if (want !== '') assert.equal(got.hash, want, g.name); else assert.ok(got.hash, g.name);
    } finally { site.close(); }
  }
  // A script that throws: the build guesses from the scene without it, and says so.
  const src = mkdtempSync(join(tmpdir(), 'kiln-backendof-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  writeFileSync(join(src, 's.ts'), 'export default (k: any): void => { throw new Error("no"); };\n');
  writeFileSync(join(src, 'game.kiln'), named('A:').files['game.kiln']!);
  assert.match(build(join(src, 'game.kiln'), out).warnings.join('\n'), /^W K302 game\.kiln: its physics backend is guessed from the scene without its scripts, as box3d, because they did not load: /m);
});

// Rules 2 and 4 of docs/EDITIONS.md together: a game is built with only the parts it uses,
// and what is left out changes nothing it computes. A part that a scene asks for and the
// build does not have is reported, not skipped in silence.
// 2026-12-17: a game that turns boxes is built with turnbox.ts only where something meets one as turned (build.ts
// `turnedMet`), and with round.ts only where something is round or a polygon. Each example that turns one, built alone
// with its recorded input, reaches the hash headless does.
test('browser: each example that turns a box, built alone, replays to the same hash as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { loadBackend, physicsOf } = await import('../src/physics.ts');
  const { copyFileSync, existsSync } = await import('node:fs');
  const { needs } = await import('../scripts/gamesize.ts');
  const rapier = existsSync(ex('../backends/rapier/node_modules'));
  let without = 0, alone = 0;
  for (const line of readFileSync(ex('HASHES'), 'utf8').trim().split('\n')) {
    const [, scene, tick, hash] = /^(\S+) tick=(\d+) hash=(\w+)/.exec(line)!;
    const text = readFileSync(ex(scene), 'utf8');
    if (!/^\s+(rot|quat)\s/m.test(text) || (physicsOf(text) && !rapier)) continue;
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
    for (const f of needs(scene)) copyFileSync(ex(f), join(dir, f));
    const parts = build(join(dir, scene), out).parts;
    if (!parts.includes('turnbox')) without++;
    else if (!parts.includes('round')) alone++;
    const input = ex(scene.replace(/\.kiln$/, '.input'));
    if (existsSync(input)) {
      writeFileSync(join(out, 'input'), readFileSync(input));
      writeFileSync(join(out, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(out, 'config.json'), 'utf8')), input: true }));
    }
    const site = await host(out);
    try {
      if (physicsOf(text)) await loadBackend(physicsOf(text), scene, text);
      const page = await openSite(browser, site, `?paused&offscreen`, { width: 640, height: 400 });
      // The picture waits for every file the scene draws with, so one that is missing is among the errors each time.
      const got = await page.eval<string>(`(async () => { const h = kiln.runTo(${tick}); await kiln.shot(); return h; })()`);
      assert.equal(got, hash, `${scene} built with ${parts.join(',') || 'no parts'}`);
      assert.deepEqual(page.errors(), [], scene);
    } finally { site.close(); }
  }
  assert.ok(without >= 1 && alone >= 1, `examples that turn a box built without turnbox: ${without}; with turnbox and without round: ${alone}`);
});

test('browser: Lite games built without the parts they do not use reach the same hash', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { copyFileSync, existsSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const game = (files: string[]): string => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    for (const f of files) copyFileSync(ex(f), join(dir, f));
    return dir;
  };
  const flat = game(['platformer.kiln', 'arena3d.kiln', 'gem.obj']), flatOut = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // Built from a folder whose only scene with `eye` is hidden from the build, so the 3D scene meets a build with no renderer.
  const two = game(['platformer.kiln']), twoOut = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  assert.deepEqual(build(join(two, 'platformer.kiln'), twoOut).parts, []);
  assert.ok(!existsSync(join(twoOut, 'engine/web/gl.js')) && !existsSync(join(twoOut, 'engine/web/gpu.js')) && !existsSync(join(twoOut, 'engine/web/gltf.js')));
  copyFileSync(ex('arena3d.kiln'), join(twoOut, 'game/arena3d.kiln'));
  assert.deepEqual(build(join(flat, 'platformer.kiln'), flatOut).parts, ['3d']);
  assert.ok(!existsSync(join(flatOut, 'engine/web/gltf.js')));

  const bare = await host(twoOut), full = await host(flatOut);
  try {
    const open = async (site: Site, scene: string) => {
      const page = await openSite(browser, site, `?paused&offscreen&scene=${scene}`, { width: 960, height: 600 });
      return { page, got: await page.eval<{ hash: string; renderer: string }>(PLAY) };
    };
    const want = (scene: string): string => run(readFileSync(ex(scene), 'utf8'), { ticks: 90 }).hash;

    const p2 = await open(bare, 'platformer.kiln');
    assert.deepEqual([p2.got.hash, p2.got.renderer], [want('platformer.kiln'), '2d']);
    assert.deepEqual(p2.page.errors(), []);

    const p3 = await open(full, 'arena3d.kiln');
    assert.equal(p3.got.hash, want('arena3d.kiln'));
    assert.notEqual(p3.got.renderer, '2d', 'the 3D scene was not drawn in 3D');
    assert.deepEqual(p3.page.errors(), []);

    // The state is still right without the renderer; the picture is the 2D view and the page says why.
    const missing = await open(bare, 'arena3d.kiln');
    assert.deepEqual([missing.got.hash, missing.got.renderer], [want('arena3d.kiln'), '2d']);
    assert.ok(missing.page.errors().some((e) => e.includes('engine part missing from this build')), `errors: ${missing.page.errors().join(' | ')}`);
  } finally { bare.close(); full.close(); }
});

test('browser: an animated sprite shows the frame of its tick, mirrored when it looks left', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-anim-'));
  // Four frames of one color each, except frame 1: green on its left half, blue on its right.
  writeFileSync(join(dir, 'sheet.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10">
<rect x="0" width="10" height="10" fill="#ff0000"/><rect x="10" width="5" height="10" fill="#00ff00"/><rect x="15" width="5" height="10" fill="#0000ff"/>
<rect x="20" width="10" height="10" fill="#ffff00"/><rect x="30" width="10" height="10" fill="#ff00ff"/></svg>`);
  writeFileSync(join(dir, 's.kiln'), 'world hz=60\nentity hero\n  pos 5 0\n  box 2 2\n  vel\n  ctrl 2\n  sprite @ white sheet.svg\n  anim 4 fps=10 idle=1\nentity floor\n  pos 0 2\n  box 12 1\n  solid\n');
  writeFileSync(join(dir, 's.input'), '0 right down\n30 right up\n30 left down\n60 left up\n');
  const player = await openPlayer(join(dir, 's.kiln'), { inputFile: join(dir, 's.input'), browser, query: 'paused' });
  try {
    const ticks = [0, 6, 12, 18, 36, 70];
    const shots = await player.page.eval<string[]>(`(async () => {
      const out = [];
      for (const t of ${JSON.stringify(ticks)}) { kiln.runTo(t); out.push((await kiln.shot()).png); }
      return out;
    })()`);
    const COLORS: Record<string, number[]> = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], yellow: [255, 255, 0], magenta: [255, 0, 255] };
    // For each frame color: how many pixels have it, and where their middle is from left to right.
    const read = (url: string): Record<string, { n: number; x: number }> => {
      const p = decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      const out: Record<string, { n: number; x: number }> = {};
      for (const [name, [r, g, b]] of Object.entries(COLORS)) {
        let n = 0, sum = 0;
        for (let i = 0; i < p.rgba.length; i += 4) if (Math.abs(p.rgba[i] - r) < 8 && Math.abs(p.rgba[i + 1] - g) < 8 && Math.abs(p.rgba[i + 2] - b) < 8) { n++; sum += (i / 4) % p.width; }
        out[name] = { n, x: n ? sum / n : 0 };
      }
      return out;
    };
    const got = shots.map(read);
    const only = (i: number, ...names: string[]): void => {
      for (const name of Object.keys(COLORS)) assert.equal(got[i][name].n > 100, names.includes(name), `tick ${ticks[i]}: ${name} covers ${got[i][name].n} pixels`);
    };
    only(0, 'red');             // standing
    only(1, 'yellow');          // walking: frames 1..3, one every 6 ticks
    only(2, 'magenta');
    only(3, 'green', 'blue');
    assert.ok(got[3].green.x < got[3].blue.x, 'looking right, the frame is drawn as it is in the sheet');
    only(4, 'green', 'blue');
    assert.ok(got[4].green.x > got[4].blue.x, 'looking left, the frame is mirrored');
    only(5, 'red');             // standing again
    // One frame is a quarter of the sheet: its two halves take the same room.
    assert.ok(Math.abs(got[3].green.n - got[3].blue.n) < 0.05 * got[3].green.n, `green ${got[3].green.n}, blue ${got[3].blue.n}`);
  } finally { await player.close(); }
});

test('browser: a sheet of rows shows the frame its clip names, the same as headless', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { frameOf, step } = await import('../src/sim.ts');
  const { parseScene } = await import('../src/scene.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-clips-'));
  // Two rows of three: red green blue over yellow magenta cyan.
  writeFileSync(join(dir, 'sheet.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20">
<rect x="0" y="0" width="10" height="10" fill="#ff0000"/><rect x="10" y="0" width="10" height="10" fill="#00ff00"/><rect x="20" y="0" width="10" height="10" fill="#0000ff"/>
<rect x="0" y="10" width="10" height="10" fill="#ffff00"/><rect x="10" y="10" width="10" height="10" fill="#ff00ff"/><rect x="20" y="10" width="10" height="10" fill="#00ffff"/></svg>`);
  const scene = 'world hz=60\nentity hero\n  pos 5 0\n  box 2 2\n  vel\n  ctrl 2\n  sprite @ white sheet.svg\n  anim 6 fps=10 cols=3 clips=idle:4,run:5;1;3*2\nentity floor\n  pos 0 2\n  box 12 1\n  solid\n';
  writeFileSync(join(dir, 's.kiln'), scene);
  writeFileSync(join(dir, 's.input'), '10 right down\n60 right up\n');
  const ticks = [0, 10, 16, 22, 28, 34, 70];
  // What the headless run shows at those ticks.
  const w = parseScene(scene).world, want: number[] = [];
  for (let t = 0; t <= 70; t++) { if (ticks.includes(t)) want.push(frameOf(w, 0)); step(w, (await import('../src/sim.ts')).parseInput('10 right down\n60 right up\n')); }
  assert.deepEqual(want, [4, 4, 5, 1, 3, 3, 4]);
  const player = await openPlayer(join(dir, 's.kiln'), { inputFile: join(dir, 's.input'), browser, query: 'paused' });
  try {
    const shots = await player.page.eval<string[]>(`(async () => {
      const out = [];
      for (const t of ${JSON.stringify(ticks)}) { kiln.runTo(t); out.push((await kiln.shot()).png); }
      return out;
    })()`);
    const COLORS = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255], [0, 255, 255]];
    // The one frame color that covers the most pixels.
    const shown = (url: string): number => {
      const p = decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      const n = COLORS.map(([r, g, b]) => {
        let k = 0;
        for (let i = 0; i < p.rgba.length; i += 4) if (Math.abs(p.rgba[i] - r) < 8 && Math.abs(p.rgba[i + 1] - g) < 8 && Math.abs(p.rgba[i + 2] - b) < 8) k++;
        return k;
      });
      assert.equal(n.filter((k) => k > 100).length, 1, `one frame shows: ${n}`);
      return n.indexOf(Math.max(...n));
    };
    assert.deepEqual(shots.map(shown), want);
  } finally { await player.close(); }
});

test('browser: a built game with navigation walks the same way as headless', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  const text = 'entity wall\n  pos 3 0\n  box 1 4\n  solid\nentity a\n  pos 0 0\n  box 0.8 0.8\n  vel\n  nav b 3\nentity b\n  pos 6 0\n  box 0.8 0.8\n';
  writeFileSync(join(dir, 'walk.kiln'), text);
  assert.deepEqual(build(join(dir, 'walk.kiln'), out).parts, ['nav']);
  const site = await host(out);
  try {
    const page = await openSite(browser, site, `?paused&offscreen&scene=walk.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ hash: string }>(PLAY);
    assert.equal(got.hash, run(text, { ticks: 90 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a built game with rules runs them as headless does, and one without does not carry them', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // The mover leaves, a timer puts everything back each half second, and a tally counts the rounds.
  const text = 'entity a\n  pos 0 0\n  box 1 1\n  vel 4 0\nentity clock\n  timer 0.5 round loop=1\n  when round reset:a\nentity rounds\n  tally round\n';
  writeFileSync(join(dir, 'round.kiln'), text);
  const b = build(join(dir, 'round.kiln'), out);
  assert.deepEqual(b.parts, ['rules']);
  assert.ok(b.written.includes('engine/src/rules.js'));
  const site = await host(out);
  try {
    const page = await openSite(browser, site, `?paused&offscreen&scene=round.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ hash: string }>(PLAY);
    assert.equal(got.hash, run(text, { ticks: 90 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a built game with a poly and nothing round carries the outline part, plays as headless does and draws the polygon', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // A body with step walks up a ramp. The camera stays put and shows x 0 to 12, y 0 to 8.
  const text = `world gravity=0,30
entity eye
  pos 6 4
  camera 12 8
entity hero
  pos 1 5
  box 1 1
  vel 3 0
  body step=0.25
  sprite color=#00ff00
entity floor
  pos 0 6
  box 12 1
  solid
  sprite color=#0000ff
entity ramp
  pos 4 4
  box 4 2
  poly 0,2,4,0,4,2
  solid
  sprite color=#ff0000
`;
  writeFileSync(join(dir, 'ramp.kiln'), text);
  const b = build(join(dir, 'ramp.kiln'), out);
  // Before, only 'round' brought the part, and this build stopped on its first tick.
  assert.deepEqual(b.parts, ['round', 'turnbox']);
  assert.ok(b.written.includes('engine/src/round.js'));
  const site = await host(out);
  try {
    const page = await openSite(browser, site, `?paused&offscreen&scene=ramp.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ seen: Record<string, string>; hash: string }>(`(async () => {
      kiln.runTo(0);
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, dpr = devicePixelRatio || 1, g = view.getContext('2d');
      const s = Math.min(cw / 12, ch / 8), ox = (cw - 12 * s) / 2, oy = (ch - 8 * s) / 2;
      const color = (x, y) => [...g.getImageData(Math.round((ox + x * s) * dpr), Math.round((oy + y * s) * dpr), 1, 1).data].slice(0, 3).join();
      // Both points are inside the ramp's box: one under its slope, one over it.
      const seen = { under: color(7.5, 5.5), over: color(4.5, 4.5), floor: color(2, 6.5) };
      return { seen, hash: kiln.runTo(90) };
    })()`);
    assert.deepEqual({ ...got.seen, over: behind(got.seen.over) }, { under: '255,0,0', over: true, floor: '0,0,255' });
    assert.equal(got.hash, run(text, { ticks: 90 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a built game holds its camera inside the level (limit), draws a sprite at its alpha as a tween eases it, and moves a parallax sprite by half the camera', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // A level 40 wide and 8 high. The camera, 12 by 8, on a hero that starts at its left edge and runs right at 12 a
  // second. A yellow mark in the level's top left corner; magenta hills at x 6 with parallax=50; a red curtain pinned
  // bottom right at alpha=50, which a tween takes to 0 between ticks 30 and 60.
  const text = `world hz=60
entity hero
  pos 1 4
  box 1 1
  vel 12 0
  camera 12 8 limit=1
  sprite color=#00ff00
entity floor
  pos 0 7
  box 40 1
  solid
  sprite color=#0000ff
entity corner
  pos 0 0
  box 1 1
  sprite color=#ffff00
entity hills
  pos 6 2
  box 1 1
  sprite color=#ff00ff parallax=50
entity curtain
  pin bottom-right
  box 2 2
  sprite color=#ff0000 alpha=50
  tween sprite.alpha 0 0.5 linear wait=0.5
`;
  writeFileSync(join(dir, 'view.kiln'), text);
  const b = build(join(dir, 'view.kiln'), out);
  assert.ok(['limit', 'alpha', 'parallax'].every((p) => b.parts.includes(p)), `${b.parts}`);
  const site = await host(out);
  try {
    const page = await openSite(browser, site, `?paused&offscreen&scene=view.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ start: Record<string, string>; end: Record<string, string>; hash: string }>(`(async () => {
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, dpr = devicePixelRatio || 1, g = view.getContext('2d');
      const s = Math.min(cw / 12, ch / 8), ox = (cw - 12 * s) / 2, oy = (ch - 8 * s) / 2, un = Math.min(cw, ch) / 12;
      const px = (x, y) => [...g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data].slice(0, 3).join();
      // x, y in the view's units from its top left.
      const at = (x, y) => px(ox + x * s, oy + y * s);
      const look = () => ({ corner: at(0.5, 0.5), hills: at(6.5, 2.5), slid: at(2.75, 2.5), hero: at(6, 4.5), curtain: px(cw - un, ch - un) });
      kiln.runTo(0);
      const start = look();
      const hash = kiln.runTo(60);
      return { start, end: look(), hash };
    })()`);
    // Tick 0: the hero's middle is at 1.5, so a free camera's left would be -4.5; held, it is 0 and the corner shows.
    // The hills are where they are (the view's left is 0).
    assert.equal(got.start.corner, '255,255,0');
    assert.equal(got.start.hills, '255,0,255');
    // Tick 60: the hero is at 13, the view's left at 7.5; the hills moved by half of that, to 9.75, which is 2.25 in the view.
    assert.equal(got.end.hero, '0,255,0');
    assert.equal(got.end.slid, '255,0,255');
    assert.notEqual(got.end.hills, '255,0,255');
    // The curtain at alpha 50 over what is behind it, and at tick 60 eased to 0: only what is behind.
    const [a, z] = [got.start.curtain, got.end.curtain].map((c) => c.split(',').map(Number));
    assert.ok([255, 0, 0].every((red, i) => Math.abs(a[i] - (red + z[i]) / 2) <= 3), `curtain ${a} over ${z}`);
    assert.equal(got.hash, run(text, { ticks: 60 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a built game with a capsule and a turned polygon carries the part capsule, draws them so and plays as headless does', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { run } = await import('../src/run.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-game-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  // An upright capsule walks into a ramp turned half round (a roof over x 6 to 10); a capsule lies turned 90 (upright) at x 2.
  const text = `world gravity=0,30
entity eye
  pos 6 4
  camera 12 8
entity hero
  pos 1 4
  box 1 2
  round
  vel 3 0
  body step=0.25
  sprite color=#00ff00
entity floor
  pos 0 6
  box 12 1
  solid
  sprite color=#0000ff
entity roof
  pos 6 0
  box 4 2
  poly 0,2,4,0,4,2
  rot 180
  solid
  sprite color=#ff0000
entity post
  pos 2 1
  box 3 1
  round
  rot 90
  sprite color=#ffff00
`;
  writeFileSync(join(dir, 'pill.kiln'), text);
  const b = build(join(dir, 'pill.kiln'), out);
  assert.deepEqual(b.parts, ['capsule', 'round', 'turnbox', 'turned']);
  const site = await host(out);
  try {
    const page = await openSite(browser, site, `?paused&offscreen&scene=pill.kiln`, { width: 960, height: 600 });
    const got = await page.eval<{ seen: Record<string, string>; hash: string }>(`(async () => {
      kiln.runTo(0);
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, dpr = devicePixelRatio || 1, g = view.getContext('2d');
      const s = Math.min(cw / 12, ch / 8), ox = (cw - 12 * s) / 2, oy = (ch - 8 * s) / 2;
      const color = (x, y) => [...g.getImageData(Math.round((ox + x * s) * dpr), Math.round((oy + y * s) * dpr), 1, 1).data].slice(0, 3).join();
      // The hero's box from (1, 4) to (2, 6): its corner is outside the capsule, its middle and the side between its ends inside.
      // The roof turned half round fills (6, 0), (10, 0), (6, 2): (6.5, 0.2) is in it and (9.5, 1.5) not; unturned, the other way about.
      // The post 3 by 1 turned 90 about (3.5, 1.5) stands from y 0 to 3 at x 3 to 4: (3.5, 0.2) is in it, (2.2, 1.5) in its box only.
      const seen = { corner: color(1.03, 4.03), middle: color(1.5, 5), side: color(1.05, 5), top: color(6.5, 0.2), under: color(9.5, 1.5), post: color(3.5, 0.2), beside: color(2.2, 1.5) };
      return { seen, hash: kiln.runTo(90) };
    })()`);
    const { corner, under, beside, ...rest } = got.seen;
    assert.deepEqual([corner, under, beside].map(behind), [true, true, true]);
    assert.deepEqual(rest, { middle: '0,255,0', side: '0,255,0', top: '255,0,0', post: '255,255,0' });
    assert.equal(got.hash, run(text, { ticks: 90 }).hash);
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: two pages play one game through the relay of play, and stay in step', { skip }, async () => {
  const { serve } = await import('../src/serve.ts');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-net-'));
  writeFileSync(join(dir, 'duel.kiln'), 'world players=2\nentity a\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 3\nentity b\n  pos 5 0\n  box 1 1\n  vel\n  ctrl 3 player=2\n');
  const conns: { requests: number }[] = [];
  const site = await serve(join(dir, 'duel.kiln'), undefined, 0, undefined, { onConnection: (c) => conns.push(c) });
  let other: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    const url = `http://127.0.0.1:${site.port}/?net&offscreen`;
    // A second browser: a tab behind another one does not run its frames.
    other = await launch({ args: GPU_SWITCHES });
    // The pages' files come over DevTools: over TCP a Windows browser failed to connect for one of the
    // player's modules in about one page of 6,000 (net::ERR_NO_BUFFER_SPACE), and the player never ran.
    // The relay is what this test is of, and its sockets are real.
    const one = await browser.open(url, { width: 640, height: 400 }, { serve: site.files });
    // The relay numbers players as they arrive: the first page must be in before the second.
    const joins = async (page: Page, n: number): Promise<void> => {
      const said = await page.eval<string>(`(async () => {
        const text = (id) => document.getElementById(id).textContent;
        for (let i = 0; i < 900 && !text('state').includes('player ${n} of 2') && !text('error'); i++) await new Promise((r) => setTimeout(r, 20));
        return text('error') || text('state');
      })()`);
      assert.ok(said.includes(`player ${n} of 2`), `page ${n} did not join: ${JSON.stringify(said)} ${page.errors().join('; ')}`);
    };
    await joins(one, 1);
    const two = await other.open(url, { width: 640, height: 400 }, { serve: site.files });
    await joins(two, 2);
    // Player 2 holds right for 60 ticks from when it pressed (until tick 60, a page slow to start held it too
    // short to get there): player 1 sees it move.
    const PLAY2 = `(async () => {
      const wait = async (ok) => { for (let i = 0; i < 1500 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); };
      await wait(() => window.kiln?.net());
      const from = kiln.world.tick;
      dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await wait(() => kiln.world.tick > from + 60);
      dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
      await wait(() => kiln.net().inputText().includes('right up') && kiln.net().confirmed > 100);
      const s = kiln.net();
      return { desync: s.desync, text: s.inputText(), tick: kiln.world.tick };
    })()`;
    const WATCH = `(async () => {
      for (let i = 0; i < 1500 && !(window.kiln?.net() && kiln.net().inputText().includes('right up') && kiln.net().confirmed > 100); i++) await new Promise((r) => setTimeout(r, 20));
      const s = kiln.net();
      return { desync: s.desync, text: s.inputText(), tick: kiln.world.tick, b: kiln.world.get(kiln.world.ids.get('b'), 'pos').x };
    })()`;
    const [watched, played] = await Promise.all([one.eval<{ desync: number | null; text: string; tick: number; b: number }>(WATCH), two.eval<{ desync: number | null; text: string; tick: number }>(PLAY2)]);
    assert.deepEqual([watched.desync, played.desync], [null, null]);
    assert.match(watched.text, /^\d+ 2:right down\n\d+ 2:right up\n$/);
    assert.equal(watched.text, played.text);
    assert.ok(watched.b > 6 * 65536, `b is at ${watched.b / 65536}`);
    assert.deepEqual([one.errors(), two.errors()], [[], []]);
    assert.deepEqual(conns.filter((c) => c.requests > 0), [], 'a file of the pages was asked for over TCP');
  } finally { await other?.close(); site.close(); }
});

test('browser: two pages talk: what is tapped and typed goes to the other, and each sees only its own line', { skip }, async () => {
  const { serve } = await import('../src/serve.ts');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-talk-'));
  writeFileSync(join(dir, 'talk.ts'), `export default (k) => k.system((w) => {
    for (const e of w.events) if (e.tick === w.tick && e.name === 'said') {
      const f = w.get(w.ids.get(e.a), 'field'), log = w.get(w.ids.get('log'), 'label');
      log.text += '_' + w.get(w.ids.get(e.a), 'for').player + ':' + f.text;
      f.text = '';
    }
  }, 'post');`);
  writeFileSync(join(dir, 'talk.kiln'), `world players=2
entity log
  pin top 0 1
  label Log
entity dice
  pin center
  box 4 2
  button roll key=r
  tally roll
  label %
${[1, 2].map((p) => `entity line${p}\n  pin bottom\n  box 8 1\n  label Say\n  field event=said max=30\n  for ${p}\n`).join('')}use ./talk.ts\n`);
  const site = await serve(join(dir, 'talk.kiln'), undefined, 0), other = await launch({ args: GPU_SWITCHES });
  try {
    const url = `http://127.0.0.1:${site.port}/?net&offscreen`, size = { width: 640, height: 400 };
    const joined = (page: Page, n: number): Promise<boolean> => page.eval<boolean>(`(async () => {
      for (let i = 0; i < 900 && !document.getElementById('state').textContent.includes('player ${n} of 2'); i++) await new Promise((r) => setTimeout(r, 20));
      return document.getElementById('state').textContent.includes('player ${n} of 2');
    })()`);
    const one = await browser.open(url, size, { serve: site.files });
    assert.ok(await joined(one, 1));
    const two = await other.open(url, size, { serve: site.files });
    assert.ok(await joined(two, 2));
    // Player 1 clicks the dice, player 2 presses its key once it sees player 1 in its line: the key is a key still, not a letter
    // in that line (it was, whenever player 1 came first, and the dice then never fell twice). Then each clicks its line, types faster than a tick is long, and enter.
    const talk = (p: number, words: string): string => `(async () => {
      // All the waits together end before the call does, and say which of them it was and what the game had got to.
      const until = performance.now() + 25000;
      const wait = async (ok) => {
        while (!ok()) {
          if (performance.now() > until) throw new Error('player ${p} still waits for ' + ok + ' at tick ' + window.kiln?.world.tick + ', confirmed ' + window.kiln?.net()?.confirmed + ', inputs ' + JSON.stringify(window.kiln?.net()?.inputText()) + ', page says ' + document.getElementById('state').textContent);
          await new Promise((r) => setTimeout(r, 20));
        }
        return true;
      };
      await wait(() => window.kiln?.net() && kiln.world.tick > 5);
      const w = kiln.world, view = document.querySelector('canvas'), at = view.getBoundingClientRect(), u = Math.min(at.width, at.height) / 12;
      const click = (x, y) => { view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: at.left + x, clientY: at.top + y })); dispatchEvent(new PointerEvent('pointerup')); };
      const key = (k) => { dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true })); dispatchEvent(new KeyboardEvent('keyup', { key: k })); };
      const line = w.ids.get('line${p}'), field = () => w.get(line, 'field').text;
      ${p === 1 ? 'click(at.width / 2, at.height / 2);' : "await wait(() => w.has(w.ids.get('line1'), 'focus')); key('r');"}
      click(at.width / 2, at.height - u / 2);
      await wait(() => w.has(line, 'focus'));
      for (const c of ${JSON.stringify(words)}) key(c);
      const typed = await wait(() => field() === ${JSON.stringify(words)});
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await wait(() => field() === '');
      dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));
      const log = () => w.get(w.ids.get('log'), 'label').text, n = () => w.get(w.ids.get('dice'), 'tally').n;
      await wait(() => log().includes('1:') && log().includes('2:') && n() === 2);
      return { typed };
    })()`;
    const [a, b] = await Promise.all([one.eval<{ typed: unknown }>(talk(1, 'hello')), two.eval<{ typed: unknown }>(talk(2, '안녕2'))]);
    assert.deepEqual([a.typed, b.typed], [true, true]);
    const END = `(async () => {
      const lines = () => kiln.net().inputText().split('\\n');
      for (let i = 0; i < 1500 && !(lines().some((l) => / 1:dice tap/.test(l)) && kiln.net().confirmed > 60); i++) await new Promise((r) => setTimeout(r, 20));
      return { desync: kiln.net().desync, log: kiln.world.get(kiln.world.ids.get('log'), 'label').text, taps: lines().filter((l) => l.endsWith(' tap')).map((l) => l.replace(/^\\d+ /, '')) };
    })()`;
    type End = { desync: number | null; log: string; taps: string[] };
    const [x, y] = [await one.eval<End>(END), await two.eval<End>(END)];
    assert.deepEqual([x.desync, y.desync], [null, null]);
    assert.deepEqual(y.taps, x.taps);
    assert.equal(y.log, x.log);
    assert.deepEqual(x.log.split('_').sort(), ['1:hello', '2:안녕2', 'Log']);
    assert.deepEqual([...new Set(x.taps.map((l) => l.replace(/=.*/, '=')))].sort(), ['1:dice tap', '1:line1 tap', '1:line1=', '2:dice tap', '2:line2 tap', '2:line2='].sort());
    assert.deepEqual([one.errors(), two.errors()], [[], []]);
  } finally { await other.close(); site.close(); }
});

test('browser: a player one of whose files does not arrive says so', { skip }, async () => {
  const { serve } = await import('../src/serve.ts');
  const { createServer } = await import('node:http');
  const site = await serve(ex('maze.kiln'), undefined, 0);
  // The same pages, but the connection a module is asked for on is cut: the browser drops all the player's modules then.
  const cut = createServer(async (req, res) => {
    if (req.url === '/engine/src/scene.ts') return void req.socket.destroy();
    // A module still on its way when the page has said so is cut off by the end of the test: nobody is left to hear of it.
    try {
      const r = await fetch(`http://127.0.0.1:${site.port}${req.url}`);
      res.writeHead(r.status, { 'content-type': r.headers.get('content-type')! }).end(Buffer.from(await r.arrayBuffer()));
    } catch { req.socket.destroy(); }
  });
  await new Promise<void>((ok) => cut.listen(0, '127.0.0.1', ok));
  try {
    const page = await browser.open(`http://127.0.0.1:${(cut.address() as { port: number }).port}/?paused`, { width: 640, height: 400 });
    const said = await page.eval<string>(`(async () => { for (let i = 0; i < 500 && !window.kiln && !document.getElementById('error').textContent; i++) await new Promise((r) => setTimeout(r, 20)); return document.getElementById('error').textContent; })()`);
    assert.match(said, /^the player did not start: one of its files did not arrive/);
  } finally { cut.close(); cut.closeAllConnections(); site.close(); }
});

test('browser: over a 3D view the pinned score, lives and timer are drawn, and look shows them', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-hud-'));
  const text = readFileSync(ex('roll3d.kiln'), 'utf8');
  writeFileSync(join(dir, 'with.kiln'), text);
  // The same game with nothing pinned: the 3D picture alone.
  writeFileSync(join(dir, 'bare.kiln'), text.replace(/^  (pin|label) .*\n/gm, ''));
  const hud = await look(join(dir, 'with.kiln'), { browser }), bare = await look(join(dir, 'bare.kiln'), { browser });
  assert.deepEqual(hud.errors, []);
  assert.notEqual(hud.renderer, '2d');
  const d = compare(bare.picture, hud.picture);
  assert.ok(d.sameSize, 'the picture with the screen layer has the size of the 3D view');
  assert.ok(d.changed > 0.0005 && d.changed < 0.05, `three short texts changed ${(d.changed * 100).toFixed(3)}% of the pixels`);
  // The text is in the top strip of the view and nowhere else.
  const p = hud.picture, q = bare.picture;
  let below = 0;
  for (let i = Math.floor(p.height / 4) * p.width * 4; i < p.rgba.length; i += 4) if (Math.abs(p.rgba[i] - q.rgba[i]) > 8) below++;
  assert.equal(below, 0);
});

// A built game is for players: the developer's panel is there only if asked for, and an
// error still shows.
test('browser: a built game hides the side panel unless asked for', { skip }, async () => {
  const { build } = await import('../src/build.ts');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const plain = mkdtempSync(join(tmpdir(), 'kiln-bare-')), kept = mkdtempSync(join(tmpdir(), 'kiln-panel-'));
  build(ex('platformer.kiln'), plain);
  build(ex('platformer.kiln'), kept, { panel: true });
  const sites = [await host(plain), await host(kept)];
  const panel = `({ shown: getComputedStyle(document.querySelector('aside')).display !== 'none', width: document.getElementById('view').clientWidth })`;
  try {
    const look = async (site: Site, query: string): Promise<{ shown: boolean; width: number }> => {
      const page = await openSite(browser, site, query, { width: 960, height: 600 });
      await page.eval(`(async () => { kiln.runTo(1); })()`);
      return page.eval(panel);
    };
    assert.deepEqual(await look(sites[0], '?paused'), { shown: false, width: 960 });
    assert.equal((await look(sites[0], '?paused&panel')).shown, true);
    assert.equal((await look(sites[1], '?paused')).shown, true);
    const broken = await browser.open(`${sites[0].url}?scene=none.kiln`, { width: 960, height: 600 }, { serve: sites[0].files });
    await broken.eval(`(async () => { for (let i = 0; i < 300 && !document.getElementById('error').textContent; i++) await new Promise((r) => setTimeout(r, 20)); })()`);
    assert.equal((await broken.eval<{ shown: boolean }>(panel)).shown, true);
  } finally { for (const s of sites) s.close(); }
});

test('browser: particles drawn as an image, turning to another colour, and in a 3D view', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-dots2-'));
  writeFileSync(join(dir, 'star.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#ffff00"/></svg>');
  // Left: a drip of yellow images. Right: a drip of squares from red to blue, slow and long-lived.
  writeFileSync(join(dir, 'a.kiln'), `world hz=60
entity img
  pos 1 1
  box 1 1
  particles rate=20 angle=90 spread=0 speed=1 size=0.6 life=2 image=star.svg
entity ramp
  pos 8 1
  box 1 1
  particles rate=20 angle=90 spread=0 speed=2 size=0.5 life=3 color=#ff0000 to=#0000ff
entity floor
  pos 0 9
  box 10 1
  solid
`);
  writeFileSync(join(dir, 'b.kiln'), `world hz=60
entity cam
  pos 0 0
  box 1 1
  eye 0 -6 10
entity tap
  pos 0 0
  box 1 1
  particles rate=30 angle=270 spread=60 speed=2 size=0.4 life=2 color=#ff00ff
`);
  const shots = async (scene: string, tick: number): Promise<ReturnType<typeof decodePng>> => {
    const player = await openPlayer(join(dir, scene), { browser, query: 'paused' });
    try {
      const url = await player.page.eval<string>(`(async () => { kiln.runTo(${tick}); return (await kiln.shot()).png; })()`);
      return decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    } finally { await player.close(); }
  };
  const p = await shots('a.kiln', 150);
  // Yellow pixels on the left half (the images), none on the right; on the right, reddish near the top and bluish lower down.
  let yellowLeft = 0, yellowRight = 0, redTop = 0, blueTop = 0, redLow = 0, blueLow = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const i = 4 * (y * p.width + x), [r, g, b] = [p.rgba[i], p.rgba[i + 1], p.rgba[i + 2]];
    if (r > 110 && g > 110 && b < 60) (x < p.width / 2 ? yellowLeft++ : yellowRight++);
    if (x > p.width / 2 && g < 40) {
      const top = y < p.height * 0.35;
      if (r > b + 30) top ? redTop++ : redLow++;
      if (b > r + 30) top ? blueTop++ : blueLow++;
    }
  }
  assert.ok(yellowLeft > 100 && yellowRight === 0, `images: ${yellowLeft} left, ${yellowRight} right`);
  assert.ok(redTop > blueTop && blueLow > redLow, `the ramp: red ${redTop} / blue ${blueTop} near the tap, red ${redLow} / blue ${blueLow} further on`);
  const q = await shots('b.kiln', 60);
  let magenta = 0;
  for (let i = 0; i < q.rgba.length; i += 4) if (q.rgba[i] > 110 && q.rgba[i + 2] > 110 && q.rgba[i + 1] < 80) magenta++;
  assert.ok(magenta > 50, `particles in the 3D view: ${magenta} pixels`);
});

test('browser: particles burst where an entity was, drip at a rate, and a rewind draws them the same', { skip }, async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-dots-'));
  // The coin goes the tick the hero reaches it; its burst has to come from where it was.
  writeFileSync(join(dir, 's.kiln'), `world hz=60
entity hero
  pos 0 5
  box 1 1
  vel
  ctrl 4
entity coin
  pos 4 5
  box 1 1
  trigger hero coin despawn-self
  particles on=coin count=40 speed=3 size=0.3 color=#ff00ff
entity tap
  pos 8 1
  box 1 1
  particles rate=30 angle=90 spread=0 speed=4 size=0.3 color=#00ffff
`);
  writeFileSync(join(dir, 's.input'), '0 right down\n');
  const player = await openPlayer(join(dir, 's.kiln'), { inputFile: join(dir, 's.input'), browser, query: 'paused' });
  try {
    // The hero's box meets the coin's after tick 45 (3 units at 4 a second).
    const shots = await player.page.eval<string[]>(`(async () => {
      const out = [];
      const take = async () => out.push((await kiln.shot()).png);
      kiln.runTo(40); await take();
      kiln.runTo(52); await take();
      kiln.runTo(120); await take();
      kiln.seek(52); await take();
      return out;
    })()`);
    const count = (url: string, r: number, g: number, b: number): number => {
      const p = decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      let n = 0;
      // A dot fades into the dark ground, so it is told by which channels lead.
      for (let i = 0; i < p.rgba.length; i += 4) {
        const c = [p.rgba[i], p.rgba[i + 1], p.rgba[i + 2]], want = [r, g, b];
        if (want.every((w, k) => (w ? c[k] > 110 : c[k] < 60))) n++;
      }
      return n;
    };
    const burst = shots.map((s) => count(s, 1, 0, 1)), drip = shots.map((s) => count(s, 0, 1, 1));
    assert.equal(burst[0], 0, 'nothing before the coin is reached');
    assert.ok(burst[1] > 50, `a burst where the coin was: ${burst[1]} pixels`);
    assert.equal(burst[2], 0, 'the burst is over');
    assert.ok(drip.every((n) => n > 20), `the drip goes on: ${drip}`);
    const raw = (url: string) => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    assert.ok(compare(raw(shots[1]), raw(shots[3])).changed < 0.001, 'the same tick after a rewind looks the same');
  } finally {
    await player.close();
  }
});

// The 3D camera (2026-12-03): eye turn, drag and wall, sky fog, and the arrow keys going by the view.
// Pictures are told apart by shares of a color, which software rendering keeps steady.
const RENDERERS = ['webgl2', 'webgpu'];
const pictureOf = (url: string): Picture => decodePng(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
/** Share of the picture where one channel (0 red, 1 green, 2 blue) clearly leads the other two. */
const lead = (p: Picture, c: number): number => {
  let n = 0;
  for (let i = 0; i < p.rgba.length; i += 4) {
    const v = p.rgba[i + c], o = [0, 1, 2].filter((k) => k !== c).map((k) => p.rgba[i + k]);
    if (v > 60 && o.every((x) => v > 2 * x)) n++;
  }
  return n / (p.width * p.height);
};
/** A scene (and its input) written to a fresh folder; the scene's path. */
const sceneFile = (text: string, input?: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-cam-'));
  writeFileSync(join(dir, 's.kiln'), text);
  if (input !== undefined) writeFileSync(join(dir, 's.input'), input);
  return join(dir, 's.kiln');
};
/**
 * Pictures of a scene drawn by one renderer: each step is code run in the page first, with `w`
 * the world and `id(NAME)` an entity. Null when the browser lacks the renderer.
 */
const picturesOf = async (file: string, renderer: string, steps: string[], width = 480, height = 300): Promise<Picture[] | null> => {
  const player = await openPlayer(file, { browser, query: `renderer=${renderer}`, width, height });
  try {
    const r = await player.page.eval<{ renderer: string; pngs: string[] }>(`(async () => {
      const w = kiln.world, id = (n) => w.ids.get(n), pngs = [];
      let renderer = '';
      for (const step of ${JSON.stringify(steps)}) { eval(step); const s = await kiln.shot(); renderer = s.renderer; pngs.push(s.png); }
      return { renderer, pngs };
    })()`);
    assert.deepEqual(player.page.errors(), [], renderer);
    return r.renderer === renderer ? r.pngs.map(pictureOf) : null;
  } finally { await player.close(); }
};
// A blue hero on a grey floor, a tall red post on its +x side. The camera starts behind it on +z.
const POSTED = `world hz=60
entity floor
  pos -8 0 -8
  box 16 1 16
  sprite color=#808080
entity hero
  pos 0 -1 0
  box 1 1 1
  vel
  ctrl 4 0 xz
  eye 0 -1.5 6
  sprite color=#0000ff
entity post
  pos 3 -2 0
  box 1 2 1
  sprite color=#ff0000
`;

for (const renderer of RENDERERS) test(`browser: eye turn swings the camera round the entity, 90 from +z to +x (${renderer})`, { skip }, async () => {
  const set = (turn: number): string => `w.get(id('hero'), 'eye').turn = ${turn * 65536}`;
  const shots = await picturesOf(sceneFile(POSTED), renderer, [set(0), set(90), set(360), set(-90),
    // An eye added by a script before turn, drag and wall were there: drawn as turn=0.
    `w.add(id('hero'), 'eye', { x: 0, y: -1.5 * 65536, z: 6 * 65536, fov: 55 })`]);
  if (!shots) return; // this browser lacks the renderer
  const [t0, t90, t360, back, old] = shots;
  assert.ok(compare(t0, t360).changed < 0.001, `turn=360 differs from turn=0 in ${compare(t0, t360).changed}`);
  assert.ok(compare(t0, old).changed < 0.001, `an eye without the newer fields is not drawn as turn=0: ${compare(t0, old).changed}`);
  assert.ok(compare(t0, t90).changed > 0.05, `turn=90 looks like turn=0: ${compare(t0, t90).changed}`);
  // turn=0: the post stands right of the hero (+x is to the right, looking along -z).
  let sx = 0, n = 0;
  for (let i = 0; i < t0.rgba.length; i += 4) if (t0.rgba[i] > 60 && t0.rgba[i] > 2 * t0.rgba[i + 1] && t0.rgba[i] > 2 * t0.rgba[i + 2]) { sx += (i / 4) % t0.width; n++; }
  assert.ok(n > 0 && sx / n > t0.width * 0.55, `the post is not right of the middle at turn=0 (${(sx / n).toFixed(0)} of ${t0.width})`);
  // turn=90: the camera is on +x, so the post stands between it and the hero and hides it;
  // at -90 it is on -x and the post is behind the hero.
  const blue = [t0, t90, back].map((p) => lead(p, 2)), red = [t0, t90, back].map((p) => lead(p, 0));
  assert.ok(blue[1] < blue[0] / 3 && blue[1] < blue[2] / 3, `blue (hero) at turn 0/90/-90: ${blue.map((b) => b.toFixed(4))}`);
  assert.ok(red[1] > red[0] * 2 && red[1] > red[2] * 2, `red (post) at turn 0/90/-90: ${red.map((b) => b.toFixed(4))}`);
});

// A pinned grid menu over the 3D view: the screen's layer draws it by the same code as in 2D (part `ui`).
for (const renderer of RENDERERS) test(`browser: a grid menu over a 3D view is where the layout puts it, hover and focus show, and a click replays (${renderer})`, { skip }, async () => {
  const { run } = await import('../src/run.ts');
  const menu = `entity menu
  pin center
  grid cols=1 gap=0.2 pad=0.3
  box 6 1
  sprite color=#202430
entity play
  in menu
  box 4 1.2
  sprite color=#008080
  button play
  focus
entity quit
  in menu
  box 4 1.2
  sprite color=#808000
  button quit
`, scene = POSTED + menu, width = 480, height = 300;
  const bare = await picturesOf(sceneFile(POSTED), renderer, ['']);
  if (!bare) return; // this browser lacks the renderer
  const player = await openPlayer(sceneFile(scene), { browser, query: `renderer=${renderer}`, width, height });
  try {
    const r = await player.page.eval<Record<string, any>>(`(async () => {
      for (let i = 0; i < 300 && !kiln.view3; i++) await new Promise((ok) => setTimeout(ok, 20));
      // Drawn with the 3D view there: the screen's layer is shown, over it.
      kiln.runTo(0);
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight, u = Math.min(cw, ch) / 12;
      const dpr = devicePixelRatio || 1, g = view.getContext('2d'), box = view.getBoundingClientRect();
      const rgba = (x, y) => [...g.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data].join();
      const color = (x, y) => rgba(x, y).split(',').slice(0, 3).join();
      const on = (type, x, y) => view.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: box.left + x, clientY: box.top + y }));
      // The grid is 6 x 3.2 units in the middle of the view; its cells 4 x 1.2, one unit in, 0.3 down, 1.4 apart.
      const left = (cw - 6 * u) / 2, top = (ch - 3.2 * u) / 2, cell = (row) => [left + u, top + (0.3 + 1.4 * row) * u];
      const mid = (row) => [cell(row)[0] + 2 * u, cell(row)[1] + 0.6 * u];
      const out = { size: [cw, ch], over: !view.hidden && getComputedStyle(view).zIndex === '1' };
      const shot = await kiln.shot();
      out.renderer = shot.renderer;
      out.png = shot.png;
      out.cells = [0, 1].map((i) => color(cell(i)[0] + 3.8 * u, mid(i)[1] - 0.3 * u));
      // Round the menu the layer is clear: the 3D view shows through.
      out.clear = [rgba(10, 10), rgba(cw - 10, ch - 10)];
      out.ring = color(cell(0)[0] - 3, mid(0)[1]);
      // Under the pointer: a light edge; the middle keeps its colour.
      on('pointermove', ...mid(0)); kiln.runTo(0);
      out.hover = [color(cell(0)[0] + 1, mid(0)[1]), color(...mid(0))];
      on('pointermove', 5, 5); kiln.runTo(0);
      out.off = color(cell(0)[0] + 1, mid(0)[1]);
      // Tab moves the focus to quit; a click on quit, over the 3D view, is input.
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })); dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab' }));
      kiln.runTo(2);
      out.focus = kiln.world.query('focus').map((i) => kiln.world.names[i]);
      out.ring2 = color(cell(1)[0] - 3, mid(1)[1]);
      on('pointerdown', ...mid(1)); dispatchEvent(new PointerEvent('pointerup'));
      kiln.runTo(4);
      out.log = kiln.inputLog();
      out.events = kiln.world.events.map((e) => e.tick + ' ' + e.name);
      out.hash = kiln.hash();
      return out;
    })()`);
    assert.deepEqual(player.page.errors(), [], renderer);
    assert.equal(r.renderer, renderer);
    assert.ok(r.over, 'the screen layer is shown over the 3D view');
    assert.deepEqual(r.cells, ['0,128,128', '128,128,0'], `${renderer}: the cells where the layout puts them`);
    assert.deepEqual(r.clear, ['0,0,0,0', '0,0,0,0'], renderer);
    assert.equal(r.ring, '240,192,64', `${renderer}: play has the focus`);
    const sum = (c: string): number => c.split(',').reduce((a, b) => a + +b, 0);
    assert.ok(sum(r.hover[0]) > sum('0,128,128') + 100 && r.hover[1] === '0,128,128', `${renderer}: hover ${r.hover}`);
    assert.equal(r.off, '0,128,128', renderer);
    assert.deepEqual([r.focus, r.ring2], [['quit'], '240,192,64'], renderer);
    assert.match(r.log, /^\d+ quit tap$/m, renderer);
    assert.ok(r.events.some((e: string) => / quit$/.test(e)), `${renderer}: ${r.events}`);
    const replay = run(scene, { input: `${r.log}\n`, ticks: 4 });
    assert.equal(r.hash, replay.hash, renderer);
    // The picture: the 3D view as it is without the menu, and the menu over it.
    const p = pictureOf(r.png), q = bare[0], k = p.width / r.size[0], u = Math.min(...r.size) / 12;
    const px = (x: number, y: number): string => [...p.rgba.slice((Math.round(y * k) * p.width + Math.round(x * k)) * 4, (Math.round(y * k) * p.width + Math.round(x * k)) * 4 + 3)].join();
    assert.equal(px(r.size[0] / 2, (r.size[1] - 3.2 * u) / 2 + 0.6 * u), '0,128,128', `${renderer}: play over the 3D view`);
    const d = compare(q, p);
    assert.ok(d.sameSize && d.changed > 0.02 && d.changed < 0.1, `${renderer}: the menu changed ${(d.changed * 100).toFixed(2)}% of the pixels`);
    // (Its shadow reaches a third of a unit beyond it.)
    let outside = 0;
    const far = 2 + 0.34 * u * k;
    const [x0, y0, x1, y1] = [(r.size[0] - 6 * u) / 2, (r.size[1] - 3.2 * u) / 2, (r.size[0] + 6 * u) / 2, (r.size[1] + 3.2 * u) / 2].map((v) => v * k);
    for (let i = 0; i < p.rgba.length; i += 4) {
      const x = (i / 4) % p.width, y = Math.floor(i / 4 / p.width);
      if ((x < x0 - far || x > x1 + far || y < y0 - far || y > y1 + far) && Math.abs(p.rgba[i] - q.rgba[i]) > 8) outside++;
    }
    assert.equal(outside, 0, `${renderer}: the 3D view round the menu is as it was`);
  } finally { await player.close(); }
});

for (const renderer of RENDERERS) test(`browser: eye wall=1 brings the camera in front of a solid wall, not of a box that is not solid (${renderer})`, { skip }, async () => {
  const scene = `world hz=60
entity floor
  pos -8 0 -8
  box 16 1 16
  sprite color=#808080
entity hero
  pos 0 -1 0
  box 1 1 1
  eye 0 -1 6 wall=1
  sprite color=#0000ff
entity wall
  pos -6 -6 3
  box 13 6 0.5
  solid
  sprite color=#808080
`;
  const shots = await picturesOf(sceneFile(scene), renderer, ['', `w.get(id('hero'), 'eye').wall = 0`, `w.get(id('hero'), 'eye').wall = 1; w.drop(id('wall'), 'solid')`]);
  if (!shots) return;
  const blue = shots.map((p) => lead(p, 2));
  assert.ok(blue[0] > 0.02, `wall=1: the hero shows in ${blue[0].toFixed(4)} of the picture`);
  assert.ok(blue[1] < 0.001, `wall=0: the wall should hide the hero, which shows in ${blue[1].toFixed(4)}`);
  assert.ok(blue[2] < 0.001, `a box that is not solid pulled the camera in: the hero shows in ${blue[2].toFixed(4)}`);
});

for (const renderer of RENDERERS) test(`browser: eye wall=1 counts a wall whose edge is in line with the entity's middle (${renderer})`, { skip }, async () => {
  // The offset does not move along x (eye 0 ...), and the wall's least x is the hero's middle x
  // (0.5): its x bounds are 0 / 0, which once made the wall not count.
  const scene = `world hz=60
entity floor
  pos -8 0 -8
  box 16 1 16
  sprite color=#808080
entity hero
  pos 0 -1 0
  box 1 1 1
  eye 0 -3 6 wall=1
  sprite color=#0000ff
entity wall
  pos 0.5 -6 3
  box 6 6 0.5
  solid
  sprite color=#808080
`;
  const eye = `w.get(id('hero'), 'eye')`, wall = `w.get(id('wall'), 'pos')`;
  const shots = await picturesOf(sceneFile(scene), renderer, ['', `${eye}.wall = 0`,
    // The same wall on the other side, its greatest x the middle's: the rule is that it does not count.
    `${wall}.x = -5.5 * 65536`, `${eye}.wall = 1`]);
  if (!shots) return;
  const blue = shots.map((p) => lead(p, 2));
  // Without wall=1 the wall hides the hero's right half; with it the camera comes in front and the hero is large.
  assert.ok(blue[0] > 3 * blue[1] && compare(shots[0], shots[1]).changed > 0.05, `the camera did not come in: the hero shows in ${blue.map((b) => b.toFixed(4))}`);
  assert.equal(compare(shots[2], shots[3]).changed, 0, 'a wall whose greatest x is in line with the middle pulled the camera in');
});

for (const renderer of RENDERERS) test(`browser: sky fog is how far the fade to the sky color reaches; no fog is fog=60 (${renderer})`, { skip }, async () => {
  // A white wall 18 units away fills the view; the hero (in the middle) is a speck.
  const scene = `world hz=60
entity hero
  pos 0 -1 0
  box 0.2 0.2 0.2
  eye 0 0 2
entity far
  pos -30 -30 -16
  box 60 60 1
  sprite color=#ffffff
entity mist
  sky #203080
`;
  const sky = [0x20, 0x30, 0x80];
  const shots = await picturesOf(sceneFile(scene), renderer, ['', `w.get(id('mist'), 'sky').fog = 12 * 65536`, `w.get(id('mist'), 'sky').fog = 60 * 65536`,
    // A sky added by a script before fog was there.
    `w.add(id('mist'), 'sky', { color: '#203080', light: 65536 })`]);
  if (!shots) return;
  // Mean distance of a pixel from the sky color.
  const off = shots.map((p) => {
    let d = 0;
    for (let i = 0; i < p.rgba.length; i += 4) d += Math.abs(p.rgba[i] - sky[0]) + Math.abs(p.rgba[i + 1] - sky[1]) + Math.abs(p.rgba[i + 2] - sky[2]);
    return d / (p.width * p.height);
  });
  assert.ok(off[1] < off[0] * 0.75, `fog=12 is not nearer the sky than the default: ${off.map((d) => d.toFixed(1))}`);
  assert.equal(compare(shots[0], shots[2], 0).changed, 0, 'sky without fog draws other than fog=60');
  assert.equal(compare(shots[0], shots[3], 0).changed, 0, 'a sky without the fog field draws other than fog=60');
});

test('browser: mist3d draws the same picture in WebGL2 and WebGPU', { skip }, async () => {
  const at = { tick: 130, inputFile: ex('mist3d.input'), browser };
  const gl = await look(ex('mist3d.kiln'), { ...at, query: 'renderer=webgl2' });
  const gpu = await look(ex('mist3d.kiln'), { ...at, query: 'renderer=webgpu' });
  assert.equal(gl.renderer, 'webgl2');
  assert.deepEqual([gl.errors, gpu.errors], [[], []]);
  if (gpu.renderer !== 'webgpu') return; // no WebGPU here
  // The tolerance scripts/images.ts holds the renderers to: a channel off by more than 8 in at most 0.5% of pixels.
  const d = compare(gl.picture, gpu.picture, 8);
  assert.ok(d.sameSize && d.changed <= 0.005, `WebGPU differs from WebGL2 in ${(d.changed * 100).toFixed(3)}% of pixels`);
});

for (const renderer of RENDERERS) test(`browser: eye drag=1 lets a pointer drag over the view swing it; without drag it does not (${renderer})`, { skip }, async () => {
  // movementX -270 is 90 degrees.
  const drag = `document.getElementById('view3d').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 1, movementX: -270 }))`;
  const eye = `w.get(id('hero'), 'eye')`;
  const shots = await picturesOf(sceneFile(POSTED), renderer, ['', drag,
    // drag=1 from here: what was dragged while it was off is forgotten (no jump); each drag adds 90.
    `${eye}.drag = 1`, drag, drag,
    `${eye}.drag = 0; ${eye}.turn = 90 * 65536`, `${eye}.turn = 180 * 65536`]);
  if (!shots) return;
  const [still, dragged, on, once, twice, t90, t180] = shots;
  assert.equal(compare(still, dragged).changed, 0, 'a drag swung a view without drag=1');
  assert.ok(compare(still, on).changed < 0.001, `turning drag on made the view jump (${compare(still, on).changed})`);
  assert.ok(compare(still, t90).changed > 0.05);
  assert.ok(compare(once, t90).changed < 0.001, `a drag of 270 pixels is not 90 degrees (${compare(once, t90).changed})`);
  assert.ok(compare(twice, t180).changed < 0.001, `a second drag of 270 pixels is not 90 degrees more (${compare(twice, t180).changed})`);
});

test('browser: over a turned 3D view the arrow keys go by it, are recorded as world actions and let go as pressed', { skip }, async () => {
  const { run } = await import('../src/run.ts');
  const scene = POSTED.replace('eye 0 -1.5 6', 'eye 0 -1.5 6 turn=90 drag=1');
  const player = await openPlayer(sceneFile(scene), { browser, query: 'renderer=webgl2' });
  try {
    const r = await player.page.eval<{ renderer: string; log: string; x: number[]; z: number[]; held: string[]; hash: string; flat: string; touch: string[] }>(`(async () => {
      const key = (type, key, repeat = false) => dispatchEvent(new KeyboardEvent(type, { key, repeat }));
      const drag = (dx) => document.getElementById('view3d').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 1, movementX: dx }));
      const w = () => kiln.world, hero = () => w().get(w().ids.get('hero'), 'pos');
      const { renderer } = await kiln.shot();
      kiln.runTo(1);
      // turn=90: the camera is on +x, so up (away from it) is -x.
      key('keydown', 'ArrowUp');
      kiln.runTo(20);
      const x = [hero().x], z = [hero().z];
      // Swung a further 90 while held: a repeat does not press anything new, and the key comes
      // up as left, what it went down as.
      drag(-270);
      kiln.runTo(21);
      key('keydown', 'ArrowUp', true);
      kiln.runTo(22);
      key('keyup', 'ArrowUp');
      // Now at 180 the camera is on -z: up is +z, and right is -x.
      key('keydown', 'ArrowUp');
      kiln.runTo(30);
      key('keyup', 'ArrowUp');
      x.push(hero().x); z.push(hero().z);
      key('keydown', 'ArrowRight');
      kiln.runTo(32);
      key('keyup', 'ArrowRight');
      kiln.runTo(40);
      const log = kiln.inputLog(), held = [...w().pressed], hash = kiln.hash();
      // Without its eye the scene is drawn in 2D, and ArrowUp is up again.
      w().drop(w().ids.get('hero'), 'eye');
      await kiln.shot();
      key('keydown', 'ArrowUp');
      key('keyup', 'ArrowUp');
      return { renderer, log, x, z, held, hash, flat: kiln.inputLog().slice(log.length), touch: [...document.querySelectorAll('canvas')].map((c) => getComputedStyle(c).touchAction) };
    })()`);
    if (r.renderer !== 'webgl2') return;
    assert.equal(r.log, ['1 left down', '22 left up', '22 down down', '30 down up', '30 left down', '32 left up'].join('\n'));
    assert.ok(r.x[0] < -0.5 * 65536 && r.z[0] === 0, `ArrowUp at turn=90 did not walk along -x: x ${r.x[0] / 65536} z ${r.z[0] / 65536}`);
    assert.ok(r.z[1] > 0.3 * 65536, `ArrowUp at turn=180 did not walk along +z: z ${r.z[1] / 65536}`);
    assert.deepEqual(r.held, [], 'a key stayed held');
    // Let go in the tick it went down: held for that tick, let go at the next, so the game sees it (2026-12-09).
    assert.equal(r.flat, '\n40 up down\n41 up up');
    // A finger dragged over the game reaches pointermove rather than scroll the page.
    assert.deepEqual(r.touch, ['none', 'none']);
    // What was recorded replays headless to the hash the player reached.
    assert.equal(run(scene, { input: `${r.log}\n`, ticks: 40 }).hash, r.hash);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }

  // A 2D scene records the keys as they are.
  const flat = await openPlayer(ex('maze.kiln'), { browser });
  try {
    const log = await flat.page.eval<string>(`(async () => {
      await kiln.shot();
      dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      kiln.runTo(3);
      dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
      return kiln.inputLog();
    })()`);
    assert.equal(log, '0 up down\n3 up up');
  } finally { await flat.close(); }
});

// The camera's arm in full (2026-12-17, the part `arm`): keys by a view turned off a quarter, pointer lock,
// the right stick, a turned wall. (Where the arm stands, ease and ceilings: tests/arm.test.ts.)
test('browser: over a view turned 45 degrees the arrow keys walk the way it faces, recorded as `walk` and replayed headless to the same hash', { skip }, async () => {
  const { run } = await import('../src/run.ts');
  const scene = POSTED.replace('eye 0 -1.5 6', 'eye 0 -1.5 6 turn=45');
  const player = await openPlayer(sceneFile(scene), { browser, query: 'renderer=webgl2' });
  try {
    const r = await player.page.eval<{ renderer: string; log: string; x: number; z: number; hash: string }>(`(async () => {
      const key = (type, key) => dispatchEvent(new KeyboardEvent(type, { key }));
      const w = () => kiln.world, hero = () => w().get(w().ids.get('hero'), 'pos');
      const { renderer } = await kiln.shot();
      kiln.runTo(1);
      key('keydown', 'ArrowUp');
      kiln.runTo(30);
      key('keyup', 'ArrowUp');
      kiln.runTo(32);
      return { renderer, log: kiln.inputLog(), x: hero().x, z: hero().z, hash: kiln.hash() };
    })()`);
    if (r.renderer !== 'webgl2') return;
    // turn=45: the camera is between +z and +x, so up (away from it) is between -z and -x.
    assert.ok(r.x < -1 * 65536 && Math.abs(r.x - r.z) < 0.02 * 65536, `ArrowUp at turn=45 walked to x ${r.x / 65536} z ${r.z / 65536}`);
    assert.equal(r.log, ['1 left down', '1 walk -0.71 -0.71', '30 left up', '30 walk 0 0'].join('\n'));
    assert.equal(run(scene, { input: `${r.log}\n`, ticks: 32 }).hash, r.hash);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

for (const renderer of RENDERERS) test(`browser: eye drag=2 locks the pointer with a press on the view, and the pointer then swings it with no button held (${renderer})`, { skip }, async () => {
  // A stand-in for the browser's pointer lock, which a page without a person at it is not given.
  const lock = `HTMLCanvasElement.prototype.requestPointerLock = function () { window.locked = this; }; Object.defineProperty(document, 'pointerLockElement', { get: () => window.locked ?? null })`;
  const view = `document.getElementById('view3d')`, move = `${view}.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 0, movementX: -270 }))`;
  const press = `${view}.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`, eye = `w.get(id('hero'), 'eye')`;
  const shots = await picturesOf(sceneFile(POSTED), renderer, [lock, `${eye}.drag = 1; ${press}; ${move}`, `${eye}.drag = 2`, `${press}; ${move}`, `${eye}.drag = 0; ${eye}.turn = 90 * 65536`]);
  if (!shots) return;
  const [still, unlocked, two, locked, t90] = shots;
  assert.equal(compare(still, unlocked).changed, 0, 'drag=1 locked the pointer');
  assert.equal(compare(still, two).changed, 0);
  assert.ok(compare(still, t90).changed > 0.05);
  assert.ok(compare(locked, t90).changed < 0.001, `a locked pointer moved 270 pixels did not swing the view 90 degrees (${compare(locked, t90).changed})`);
});

test('browser: eye drag=1 lets the right stick swing the view; without drag it does not', { skip }, async () => {
  const player = await openPlayer(sceneFile(POSTED), { browser, query: 'renderer=webgl2' });
  try {
    const r = await player.page.eval<{ renderer: string; pngs: string[] }>(`(async () => {
      const w = kiln.world, eye = w.get(w.ids.get('hero'), 'eye'), pngs = [];
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [pad];
      const held = async (x) => { pad.axes[2] = x; await new Promise((k) => setTimeout(k, 300)); pad.axes[2] = 0; await new Promise((k) => setTimeout(k, 50)); };
      const { renderer, png } = await kiln.shot();
      pngs.push(png);
      await held(1);
      pngs.push((await kiln.shot()).png);
      eye.drag = 1;
      await held(1);
      pngs.push((await kiln.shot()).png);
      return { renderer, pngs };
    })()`);
    if (r.renderer !== 'webgl2') return;
    const [still, off, on] = r.pngs.map(pictureOf);
    assert.equal(compare(still, off).changed, 0, 'the stick swung a view without drag');
    assert.ok(compare(still, on).changed > 0.01, `the right stick did not swing the view: ${compare(still, on).changed}`);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});

for (const renderer of RENDERERS) test(`browser: eye wall=1 meets a solid turned by its quat as it stands (${renderer})`, { skip }, async () => {
  // Thin in x and long in z, off to the side: unturned it stands beside the line from the camera to the hero;
  // a quarter turn lays it across that line.
  const scene = `world hz=60
entity floor
  pos -8 0 -8
  box 16 1 16
  sprite color=#808080
entity hero
  pos 0 -1 0
  box 1 1 1
  eye 0 -1 6 wall=1
  sprite color=#0000ff
entity wall
  pos 3.75 -6 -3
  box 0.5 6 13
  quat 0 0.7071068 0 0.7071068
  solid
  sprite color=#808080
`;
  const eye = `w.get(id('hero'), 'eye')`;
  const shots = await picturesOf(sceneFile(scene), renderer, ['', `${eye}.wall = 0`, `w.drop(id('wall'), 'quat'); ${eye}.wall = 1`]);
  if (!shots) return;
  const blue = shots.map((p) => lead(p, 2));
  assert.ok(blue[1] < 0.001, `wall=0: the turned wall should hide the hero, which shows in ${blue[1].toFixed(4)}`);
  assert.ok(blue[0] > 0.02, `wall=1: the camera did not come in front of the turned wall; the hero shows in ${blue[0].toFixed(4)}`);
  // Unturned it is beside the line: the camera stays out, as with no wall in the way.
  assert.ok(blue[2] > 0.001 && blue[2] < blue[0], `unturned: the hero shows in ${blue[2].toFixed(4)}`);
});

test('browser: a car steers itself, so its turned eye leaves the arrow keys as they are (S2 v1.2: an eye turned 270 made Left drive the car)', { skip }, async () => {
  const scene = 'world hz=60 gravity=0,20,0\nentity ground\n  pos -20 0 -20\n  box 40 1 40\n  solid\nentity car\n  pos 0 -0.6 0\n  box 1 0.6 1\n  vel\n  body\n  car dir=270\n  eye 0 -3 6\n';
  const player = await openPlayer(sceneFile(scene), { browser, query: 'renderer=webgl2' });
  try {
    const r = await player.page.eval<{ log: string; x: number }>(`(async () => {
      await kiln.shot();
      kiln.runTo(1);
      dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      kiln.runTo(40);
      dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
      return { log: kiln.inputLog(), x: kiln.world.get(kiln.world.ids.get('car'), 'pos').x };
    })()`);
    assert.equal(r.log, '1 up down\n40 up up');
    assert.ok(r.x < -0.5 * 65536, `Up drove the car where it faces (-x): x ${r.x / 65536}`);
    assert.deepEqual(player.page.errors(), []);
  } finally { await player.close(); }
});
