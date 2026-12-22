// The sounds the engine makes itself (`sound coin:kit/coin`, web/synth.ts): each can be heard, none is cut, a track loops
// without a seam, a game that names none carries none of it, and check knows the names.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build, usedParts } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { quiet } from '../src/looks.ts';
import { RATE, SOUNDS, TRACKS, synth } from '../web/synth.ts';

test('synth: every sound is short, loud enough and not cut, and the same twice', () => {
  for (const name of Object.keys(SOUNDS)) {
    const a = synth(name)!, peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0), s = a.length / RATE;
    assert.ok(a.every(Number.isFinite) && peak > 0.79 && peak < 0.81 && s > 0.04 && s < 1.5, `${name}: peak ${peak}, ${s} s`);
    // It begins and ends near nothing, so it does not click.
    assert.ok(Math.abs(a[0]) < 0.05 && Math.abs(a.at(-1)!) < 0.05, `${name}: ${a[0]} ${a.at(-1)}`);
    assert.deepEqual(synth(name), a);
  }
  assert.equal(synth('nothing'), null);
  assert.equal(synth('constructor'), null);
});

test('synth: a track is sixteen bars, sounds all through, and its end meets its start', () => {
  for (const [name, t] of Object.entries(TRACKS)) {
    const a = synth(name)!, bar = Math.floor(a.length / 16);
    assert.ok(Math.abs(a.length / RATE - (16 * 4 * 60) / t.bpm) < 0.001, name);
    for (let b = 0; b < 16; b++) { let sum = 0; for (let i = 0; i < bar; i++) sum += a[b * bar + i] ** 2; assert.ok(Math.sqrt(sum / bar) > 0.03, `${name}: bar ${b} is silent`); }
    let most = 0;
    for (let i = 1; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - a[i - 1]));
    assert.ok(Math.abs(a[0] - a.at(-1)!) <= most, `${name}: a step of ${Math.abs(a[0] - a.at(-1)!)} at the seam, ${most} inside`);
  }
});

const GAME = `entity hero\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 4\nentity coin\n  pos 0.5 0\n  box 1 1\n  trigger hero coin despawn-self\nentity audio\n  sound coin:kit/coin music=kit/calm\nexpect event coin by 5\n`;
test('synth: only a game that names one carries it', () => {
  assert.ok(usedParts('a.kiln', GAME).includes('synth'));
  assert.ok(!usedParts('a.kiln', GAME.replaceAll('kit/', '').replace('coin:coin', 'coin:coin.wav').replace('=calm', '=calm.ogg')).includes('synth'));
  const dir = mkdtempSync(join(tmpdir(), 'kiln-synth-'));
  writeFileSync(join(dir, 'a.kiln'), GAME);
  assert.ok(build(join(dir, 'a.kiln'), join(dir, 'out')).parts.includes('synth'));
});

test('synth: check knows the names, and done says when a game has only beeps', async () => {
  assert.doesNotMatch((await command('check', { scene: GAME })).text, /^W /m);
  assert.match((await command('check', { scene: GAME.replace('kit/coin', 'kit/coins') })).text, /W K325 .*'kit\/coins', which the kit does not have.*coin/);
  const silent = GAME.replace(/entity audio\n.*\n/, '');
  assert.deepEqual(quiet([['a.kiln', silent]]).map((n) => `${n.file}:${n.line} ${n.kind}`), ['a.kiln:9 quiet']);
  assert.match(quiet([['a.kiln', silent]])[0].fix, /sound coin:kit\/coin music=kit\/calm/);
  assert.deepEqual([quiet([['a.kiln', silent], ['b.kiln', GAME]]), quiet([['a.kiln', 'entity a\n  pos 0 0\n']])], [[], []]);
});

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
test('synth: a page plays them, with no file asked for', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-synth-')), out = join(dir, 'out');
  writeFileSync(join(dir, 'a.kiln'), GAME);
  build(join(dir, 'a.kiln'), out);
  const browser = await launch({});
  const { createServer } = await import('node:http'), { readFileSync, existsSync } = await import('node:fs'), asked: string[] = [];
  const s = createServer((q, r) => { const f = join(out, q.url!.split('?')[0].replace(/\/$/, '/index.html')); asked.push(q.url!); if (!existsSync(f)) return void r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/json' }).end(readFileSync(f)); }).listen(0);
  try {
    const at = `http://127.0.0.1:${(s.address() as { port: number }).port}`, page = await browser.open(`${at}/index.html`);
    const got = await page.eval(`(async () => { const { makeSounds } = await import('/engine/web/audio.js'); const ctx = new OfflineAudioContext(1, 22050, 22050);
      const s = makeSounds(ctx, new URL('/game/', location.href), { on: 'coin:kit/coin', music: 'kit/calm', vol: 65536, mvol: 32768 }); await s.ready; s.play('coin');
      const b = (await ctx.startRendering()).getChannelData(0); return JSON.stringify({ played: s.played, loud: b.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }); })()`);
    const r = JSON.parse(String(got)) as { played: string[]; loud: number };
    assert.deepEqual(r.played, ['kit/calm', 'kit/coin']);
    assert.ok(r.loud > 0.5, `${r.loud}`);
    assert.ok(!asked.some((u) => u.includes('kit/')), asked.join(' '));
    // The page itself: silent until a press, then its button turns the sound off, and the next page of the tab keeps that.
    const button = async (): Promise<string | null> => { for (let i = 0; i < 60; i++) { const v = await page.eval<string | null>(`document.getElementById('hush')?.getAttribute('aria-pressed') ?? null`); if (v !== null) return v; await new Promise((f) => setTimeout(f, 50)); } return null; };
    // The page's own audio context, kept where the test can ask it.
    await page.eval(`(() => { const A = AudioContext; window.AudioContext = class extends A { constructor() { super(); window.ctx = this; } }; })()`);
    // A key pressed as a person's is: one an event only pretends does not let a page make a sound.
    const press = async (): Promise<void> => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }); };
    assert.equal(await page.eval(`document.getElementById('hush')`), null);
    await press();
    assert.equal(await button(), 'false');
    // The tab hidden, and seen again: the browser's own event, with what it says of the page in place of a real other tab.
    const seen = async (hidden: boolean): Promise<string> => { await page.eval(`(Object.defineProperty(document, 'hidden', { configurable: true, value: ${hidden} }), document.dispatchEvent(new Event('visibilitychange')), 0)`); for (let i = 0; i < 60; i++) { const v = await page.eval<string>('window.ctx.state'); if (v === (hidden ? 'suspended' : 'running')) return v; await new Promise((f) => setTimeout(f, 50)); } return page.eval<string>('window.ctx.state'); };
    assert.deepEqual([await seen(false), await seen(true), await seen(false)], ['running', 'suspended', 'running']);
    assert.equal(await page.eval(`(document.getElementById('hush').click(), document.getElementById('hush').getAttribute('aria-pressed'))`), 'true');
    await page.eval(`void setTimeout(() => location.reload(), 0)`);
    for (let i = 0; i < 100 && !(await page.eval<boolean>(`!document.getElementById('hush') && document.readyState === 'complete'`).catch(() => false)); i++) await new Promise((f) => setTimeout(f, 50));
    await new Promise((f) => setTimeout(f, 500));
    await press();
    assert.equal(await button(), 'true');
  } finally { s.close(); await browser.close(); }
});
