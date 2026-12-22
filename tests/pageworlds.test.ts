// A page that stays open keeps one physics world, however long it is played. Box2D and Box3D hold 128 at once and one more stops
// the game (K144, src/rigid.ts `counted`), so what a page made and did not free would end a long play: starting again, going to
// another scene, rolling back in a network game, and taking up a saved file in `kiln play`.
// The counts here keep the test short. KILN_LONG=1 plays them long: 300 scenes, 300 saved files (about 5 minutes).
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../src/look.ts';
import { host, openSite } from './site.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine', LONG = process.env.KILN_LONG === '1';
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

const GAME = (b: string, more = ''): string => `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -9 6\n  box 24 1\n  solid\nentity hero\n  pos 0 5\n  box 1 1\n  vel\n  body\n  ctrl 5\nentity c\n  pos 0.4 2\n  box 1 1\n  rigid\nentity d\n  pos 3 4\n  box 1 1\n  rigid ball\n${more}`;
const folder = (files: Record<string, string>): string => { const dir = mkdtempSync(join(tmpdir(), 'kiln-long-')); for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t); return dir; };
const soon = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('browser: a built page starts its game again 300 times, and each time it is the same', { skip }, async () => {
  for (const b of ['box2d', 'box3d']) {
    const dir = folder({ 'g.kiln': GAME(b) });
    build(join(dir, 'g.kiln'), join(dir, 'out'));
    const site = await host(join(dir, 'out'), false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen', { width: 320, height: 200 });
      const seen = await page.eval<string[]>('(() => { const o = new Set(); for (let i = 0; i < 300; i++) { kiln.reset(); o.add(kiln.runTo(40)); } return [...o]; })()');
      assert.equal(seen.length, 1, `${b}: ${seen.length} different states`);
      assert.deepEqual(page.errors(), []);
    } finally { site.close(); }
  }
});

test('browser: a built game goes to and fro between two scenes, each on a page of its own', { skip }, async () => {
  const dir = folder({ 'a.kiln': GAME('box2d', 'entity t\n  timer 0.1 go load:b.kiln\n'), 'b.kiln': GAME('box2d', 'entity t\n  timer 0.1 go load:a.kiln\n') });
  build(join(dir, 'a.kiln'), join(dir, 'out'));
  const site = await host(join(dir, 'out'), false);
  try {
    const page = await openSite(browser, site, '?offscreen', { width: 320, height: 200 });
    let was = 0;
    for (let i = 0; i < (LONG ? 300 : 4); i++) {
      // A document of its own: nothing of the last one, its engine's memory least of all, is still there.
      let now = 0;
      for (let k = 0; k < 400 && !(now > was); k++) { now = await page.eval<number>('window.kiln ? performance.timeOrigin : 0').catch(() => 0); if (!(now > was)) await soon(25); }
      assert.ok(now > was, `the scene after ${i} did not open: ${await page.eval<string>('document.body.innerText').catch(() => '')}`);
      was = now;
    }
    assert.deepEqual(page.errors(), []);
  } finally { site.close(); }
});

test('browser: a network game in a built page takes its world back 1,000 times and ends where the other side does', { skip }, async () => {
  for (const b of ['box2d', 'box3d']) {
    const text = GAME(b, 'entity two\n  pos 5 5\n  box 1 1\n  vel\n  body\n  ctrl 5 player=2\n').replace('world hz', 'world players=2 hz');
    const dir = folder({ 'g.kiln': text });
    build(join(dir, 'g.kiln'), join(dir, 'out'));
    const site = await host(join(dir, 'out'), false);
    try {
      const page = await openSite(browser, site, '?paused&offscreen', { width: 320, height: 200 });
      const r = await page.eval<{ back: number[]; ticks: number[]; same: boolean; desync: (number | null)[] }>(`(async () => {
        const { Session } = await import('./engine/src/net.js'), { parseScene } = await import('./engine/src/scene.js'), { hash } = await import('./engine/src/sim.js');
        const s = [1, 2].map((player) => new Session(parseScene(${JSON.stringify(text)}).world, { player, players: 2 })), mail = [];
        const N = 1100;
        // What each side presses changes nearly every tick and reaches the other five rounds late, so nearly every guess is wrong.
        for (let round = 0; round < N + 60; round++) {
          while (mail.length && mail[0].due <= round) { const x = mail.shift(); s[x.to].receive(x.m); }
          s.forEach((me, i) => {
            const post = (m) => { if (m) mail.push({ due: round + 5, to: 1 - i, m }); };
            if (me.world.tick >= N) me.settle(); else { post(me.local(round < N ? (round * (i + 3) + (round >> 2)) & 3 : 0)); me.advance(); }
            post(me.check());
          });
        }
        return { back: s.map((x) => x.rollbacks), ticks: s.map((x) => x.world.tick), same: hash(s[0].world) === hash(s[1].world), desync: s.map((x) => x.desync) };
      })()`);
      assert.ok(r.back.every((n) => n > 100) && r.back[0] + r.back[1] > 1000, `${b}: only ${r.back} times`);
      assert.deepEqual([r.ticks, r.same, r.desync], [[1100, 1100], true, [null, null]], b);
      assert.deepEqual(page.errors(), []);
    } finally { site.close(); }
  }
});

test('browser: kiln play takes up one saved file after another, wrong ones and hurried ones too, and keeps one world', { skip }, async () => {
  const dir = folder({ 'g.kiln': GAME('box2d') }), scene = join(dir, 'g.kiln');
  const player = await openPlayer(scene, { browser, watch: true }), p = player.page;
  const until = async (what: string): Promise<void> => { for (let i = 0; i < 1000 && !(await p.eval<boolean>(what)); i++) await soon(10); assert.ok(await p.eval<boolean>(what), what); };
  try {
    await until('kiln.watching()');
    // Every world of the engine's made and freed from here on: its own is made at the first tick.
    await p.eval(`import(new URL('engine/src/physics.ts', location.href).href).then(({ watch }) => { window.made = 0; window.live = 0; watch.made = () => { made++; live++; }; watch.freed = () => { live--; }; })`);
    await p.eval('kiln.runTo(300), 0');
    const rounds = LONG ? 300 : 12;
    for (let i = 1; i <= rounds; i++) {
      const wrong = i % 6 === 0, hurried = i % 6 === 3, shown = await p.eval<number>('kiln.news().length');
      // Most change nothing, so that they are compared with the code before to the last tick, in worlds of their own. After a
      // hurried one the next is saved while that still goes on.
      writeFileSync(scene, wrong ? GAME('box2d', 'entity x\n  nonsense 1\n') : i % 4 === 1 ? GAME('box2d').replace('pos 0.4 2', `pos 0.${i % 7} 2`) : `# saved ${i} times\n${GAME('box2d')}`);
      await until(hurried ? `kiln.news().length > ${shown}` : `kiln.reloads().length >= ${i}`);
      // (Its own, two to compare in, and for a moment the two of a comparison that a newer save cut short.)
      const live = await p.eval<number>('live');
      assert.ok(live <= 5, `${live} worlds after ${i}`);
      if (!wrong && !hurried) assert.equal(await p.eval<number>('kiln.world.tick'), 300);
    }
    await until(`kiln.reloads().length >= ${rounds} && live === 1`);
    const made = await p.eval<number>('made');
    assert.ok(made >= rounds + 4, `${made} worlds were made, so few were compared in`);
    assert.equal(await p.eval<boolean>("kiln.reloads().some((r) => /nonsense/.test(r.error ?? ''))"), true);
  } finally { await player.close(); }
});
