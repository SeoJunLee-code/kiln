// The window and given code: node --test lab/sentence-make/page.test.ts   (needs Playwright's Chromium)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { serve } from './serve.ts';
const { chromium } = createRequire(import.meta.url)('playwright');
let b: any, page: any, server: any;
const S = '가나다라 마바사 아자차카'; // nothing the reader knows: all of the game is given
const base = { things: [{ id: 'hare', at: [0, 4], who: 1, move: 'keys-x' }, { id: 'star', at: [5, 8], n: 'many', move: 'down' }], counts: [{ id: 'score', start: 0 }], rules: [{ when: ['touch', 'hare', 'star'], do: [['gone', 'star'], ['add', 'score', 1]] }, { when: ['after', 8], do: [['win']] }], read: [[0, 13]] };
const code = (body: string): string => `export default (k) => { k.system((w) => { const F = w.get(w.ids.get('game'), 'arena'); if (!F.end && w.on('up')) { F.end = 2; w.emit('lose', '', ''); } ${body} }); };`;
before(async () => { server = await serve(4793); b = await chromium.launch(); page = await b.newPage(); await page.goto('http://127.0.0.1:4793/'); await page.waitForFunction('window.ready'); await page.fill('#s', S); await page.press('#s', 'Enter'); await page.waitForTimeout(200); });
after(async () => { await b?.close(); server?.close(); });
const give = (g: object): Promise<{ ok: boolean; says: string }> => page.evaluate((x: object) => (window as any).kilnSentence.give(x), g), state = (): Promise<any> => page.evaluate(() => { const s = (window as any).kilnSentence.state(); return { given: s.given, stopped: s.stopped, tick: s.tick }; });

test('given code that is proved takes the place of the game, and plays', async () => {
  const r = await give({ ...base, code: code(''), win: '', lose: '20 up down' });
  assert.ok(r.ok, r.says);
  await page.waitForTimeout(400); const a = await state(); assert.ok(a.given && a.tick > 5, JSON.stringify(a));
});
test('a loop without end is refused after 5 s while the window goes on', async () => {
  const was = (await state()).tick, frames = page.evaluate(() => new Promise((d) => { let n = 0; const t = performance.now(), f = () => { n++; performance.now() - t < 4500 ? requestAnimationFrame(f) : d(n); }; f(); }));
  const r = await give({ ...base, code: code('for (;;) {}'), win: '', lose: '20 up down' });
  assert.ok(!r.ok && /5 s/.test(r.says), r.says); assert.ok((await frames) > 100); assert.ok((await state()).tick >= was);
});
test('code that stops later, when it is played, loses its place and the window goes on', async () => {
  const r = await give({ ...base, code: code('if (w.on("down")) for (;;) {}'), win: '', lose: '20 up down' });
  assert.ok(r.ok, r.says);
  await page.focus('#view'); await page.keyboard.down('ArrowDown'); await page.waitForTimeout(2600); await page.keyboard.up('ArrowDown');
  const a = await state(); assert.equal(a.given, false); assert.match(a.stopped, /stopped answering/);
});
test('the thread it is proved in reaches nothing of the page or the network', async () => {
  for (const c of ["const n = 'fe' + 'tch'; k.fx['constr' + 'uctor']('return ' + n)();", "const m = Math; m['ran' + 'dom']();"]) { const r = await give({ ...base, code: code(c), win: '', lose: '20 up down' }); assert.ok(!r.ok, r.says); assert.match(r.says, /code from text|differs from run to run/); }
});
