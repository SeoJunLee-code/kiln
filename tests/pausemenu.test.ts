// The pause menu in a real browser (the part `pause`): Escape pauses, the `menu` button is drawn only then, a click on
// it resumes, and the recorded keys and tap replay headless to the same hash. Without a browser on the machine it is skipped.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { run } from '../src/run.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const SCENE = `world hz=60
entity hero
  pos 0 0
  box 1 1
  vel 2 0
  sprite color=#ffffff
  camera 10 6
entity esc
  pin top-left 0.2 0.2
  box 0.5 0.5
  button paused pause key=escape
entity resume
  pin center
  box 4 1.2
  sprite color=#00ff00
  label Resume
  button resumed resume key=escape
  menu
`;

test('browser: escape pauses and shows the menu, a click on Resume goes on, and the input replays to the headless hash', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pausemenu-'));
  writeFileSync(join(dir, 'p.kiln'), SCENE);
  const player = await openPlayer(join(dir, 'p.kiln'), { browser });
  try {
    const r = await player.page.eval<{ shown: string[]; x: number[]; paused: number[]; log: string; hash: string }>(`(() => {
      const view = document.getElementById('view'), cw = view.clientWidth, ch = view.clientHeight;
      const dpr = devicePixelRatio || 1, g = view.getContext('2d');
      // The middle of the menu's box, a little above its label.
      const mid = () => [...g.getImageData(Math.round((cw / 2 - Math.min(cw, ch) / 12 * 1.5) * dpr), Math.round(ch / 2 * dpr), 1, 1).data].slice(0, 3).join();
      const x = () => kiln.world.get(kiln.world.ids.get('hero'), 'pos').x;
      const shown = [], xs = [], paused = [];
      const note = () => { shown.push(mid()); xs.push(x()); paused.push(kiln.world.paused); };
      kiln.runTo(30); note();
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }));
      kiln.runTo(32); note();
      kiln.runTo(60); note();
      view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: view.getBoundingClientRect().left + cw / 2, clientY: view.getBoundingClientRect().top + ch / 2 }));
      kiln.runTo(62); note();
      kiln.runTo(90); note();
      return { shown, x: xs, paused, log: kiln.inputLog(), hash: kiln.hash() };
    })()`);
    // Hidden, shown while paused (the hero stands still), hidden again once a click on it resumed (the hero goes on).
    assert.deepEqual(r.paused, [0, 1, 1, 0, 0], r.log);
    assert.equal(r.shown[0] === '0,255,0', false, `before: ${r.shown}`);
    assert.deepEqual(r.shown.slice(1, 3), ['0,255,0', '0,255,0'], `paused: ${r.shown}`);
    assert.equal(r.shown[4] === '0,255,0', false, `after: ${r.shown}`);
    assert.equal(r.x[2], r.x[1]);
    assert.ok(r.x[4] > r.x[3], `${r.x}`);
    assert.match(r.log, /^30 escape down\n3[01] escape up\n60 resume tap$/);
    const replay = run(SCENE, { input: `${r.log}\n`, ticks: 90 });
    assert.equal(r.hash, replay.hash);
    assert.deepEqual(replay.world.events.map((e) => `${e.tick} ${e.name}`), ['31 paused', '61 resumed']);
  } finally { await player.close(); }
});
