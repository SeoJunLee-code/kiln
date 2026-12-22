// What must stay true when a file is saved while the game plays (`kiln play`), whatever is done to make it fast.
//   node lab/sentence-review/reload.ts --engine DIR [--only state,twice,half,keys,tap,click,broken] [--clicktick 20000]
// The page is driven as a person would: files written to disk, keys and clicks through the browser. The right state is worked out apart from
// the page: the new files and the page's own input log, run without a browser (`kiln run`), at the same tick.
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { join } from 'node:path';
import { launch } from '../../src/chrome.ts';
import type { Page } from '../../src/chrome.ts';

const ROOT = new URL('../..', import.meta.url).pathname, opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const engine = opt('engine', ROOT)!, only = opt('only')?.split(','), sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const freePort = (): Promise<number> => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const p = (s.address() as any).port; s.close(() => ok(p)); }); });
interface Play { dir: string; page: Page; file(name: string): string; save(name: string, text: string): void; tick(): Promise<number>; end(): Promise<void> }
async function play(game: string, scene: string): Promise<Play> {
  const dir = mkdtempSync(join(os.tmpdir(), 'kiln-reload-')); cpSync(join(ROOT, game), dir, { recursive: true });
  const port = await freePort(), p = spawn(process.execPath, [join(engine, 'src/cli.ts'), 'play', join(dir, scene), '--port', String(port)], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((ok) => p.stdout!.on('data', (d) => { if (/http/.test(String(d))) ok(); }));
  const browser = await launch({ timeout: 120000, args: ['--no-sandbox', '--disable-component-update', '--disable-background-networking'] }), page = await browser.open(`http://localhost:${port}/`, { width: 1280, height: 720 });
  await sleep(500);
  return { dir, page, file: (n) => readFileSync(join(dir, n), 'utf8'), save: (n, t) => writeFileSync(join(dir, n), t), tick: () => page.eval<number>('kiln.world.tick'), end: async () => { await browser.close(); try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* gone */ } } };
}
const key = (g: Play, type: 'keyDown' | 'keyUp', k: string): Promise<any> => g.page.send('Input.dispatchKeyEvent', { type, key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k });
const mouse = (g: Play, type: string, x: number, y: number): Promise<any> => g.page.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
/** On to a tick, and set going again. */
const on = (g: Play, tick: number): Promise<any> => g.page.eval(`(() => { kiln.runTo(${tick}); document.getElementById('pause').click(); })()`);
/** Nothing more on its way: the tick goes up again and the number of reloads told stays as it is. */
async function settled(g: Play, reloads: number, limit = 60000): Promise<void> { const t = performance.now(); let last = -1; while (performance.now() - t < limit) { const [n, k] = await g.page.eval<[number, number]>('[kiln.reloads().length, kiln.world.tick]'); if (n >= reloads && k > last && last >= 0) return; last = k; await sleep(100); } }
/** Paused, the page's tick and state, and the same worked out without a page from the files as they are now. */
async function held(g: Play, scene: string): Promise<{ page: string; apart: string; tick: number; log: string }> {
  const s = await g.page.eval<{ tick: number; hash: string; log: string }>(`(() => { if (!window.__paused) { document.getElementById('pause').click(); window.__paused = 1; } return { tick: kiln.world.tick, hash: kiln.hash(), log: kiln.inputLog() }; })()`);
  writeFileSync(join(os.tmpdir(), `reload-${process.pid}.input`), s.log);
  const out = execFileSync(process.execPath, [join(engine, 'src/cli.ts'), 'run', join(g.dir, scene), '--input', join(os.tmpdir(), `reload-${process.pid}.input`), '--ticks', String(s.tick)], { encoding: 'utf8' });
  return { page: s.hash, apart: /hash=(\w+)/.exec(out)?.[1] ?? out.trim().slice(-200), tick: s.tick, log: s.log };
}
const LIFE = ['proof/spec-checks/S4', 'life.kiln'] as const, RUN = ['templates/runner', 'run.kiln'] as const, RACE = ['templates/race', 'race.kiln'] as const, EDIT = ['templates/editor', 'board.kiln'] as const;
let bad = 0; const say = (ok: boolean, what: string, more = ''): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };
const same = async (g: Play, scene: string, what: string): Promise<void> => { const h = await held(g, scene); say(h.page === h.apart, what, `tick ${h.tick}, page ${h.page}, apart ${h.apart}`); };

const TESTS: Record<string, () => Promise<void>> = {
  // The state is that of the new code from the start with the same keys.
  async state() {
    for (const [game, scene, tick, k, f, from, to] of [
      [...LIFE, 1200, ' ', 'life.ts', "DEAD = '#1b1f2a'", "DEAD = '#1b1f2b'"], [...LIFE, 3600, ' ', 'life.kiln', 'world hz=60', 'world hz=60 seed=9'], [...RACE, 1200, 'ArrowUp', 'race.kiln', 'gravity=0,30', 'gravity=0,29'], [...RUN, 60, 'ArrowUp', 'runner.ts', 'START = fx(6)', 'START = fx(7)'],
    ] as const) {
      const g = await play(game, scene); try { await key(g, 'keyDown', k); await sleep(120); if (k !== 'ArrowUp') await key(g, 'keyUp', k); await on(g, tick); if (!g.file(f).includes(from)) throw new Error(`${f} has no ${from}`); g.save(f, g.file(f).replace(from, to)); await settled(g, 1); await same(g, scene, `${scene} at ${tick}, ${f} changed: the state is the new code's from the start`); } finally { await g.end(); }
    }
  },
  // Saved again and again: the last one stands.
  async twice() {
    for (const gap of [3, 12, 25, 60, 150]) { const g = await play(...LIFE); try { await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, 1200); const t = g.file('life.kiln'), put = (n: number): void => g.save('life.kiln', t.replace('world hz=60', `world hz=60 seed=${n}`)); for (const n of [2, 3, 4]) { put(n); await sleep(gap); } await sleep(400); await settled(g, 1); await sleep(1500); await same(g, 'life.kiln', `three saves ${gap} ms apart: ends on the last`); } finally { await g.end(); } }
  },
  // A file half written, then whole.
  async half() {
    for (const [f, share, gap] of [['life.ts', 0.5, 25], ['life.ts', 0.97, 40], ['life.kiln', 0.5, 25], ['life.ts', 0, 30], ['life.kiln', 0, 120]] as const) { const g = await play(...LIFE); try { await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, 600); const t = g.file(f) + (f.endsWith('.ts') ? '\n// again\n' : '\n# again\n'); g.save(f, t.slice(0, Math.floor(t.length * share))); await sleep(gap); g.save(f, t); await sleep(1000); await settled(g, 1); await sleep(1000); await same(g, 'life.kiln', `${f} cut at ${share * 100}% and whole ${gap} ms later: ends on the whole one`); const e = await g.page.eval<string>("document.getElementById('error').textContent"); say(!e, '  and no error is left standing', e); } finally { await g.end(); } }
  },
  // Keys pressed and let go at every moment of a reload: each is in the log, and none stays down.
  async keys() {
    for (const [name, game, scene, tick, f] of [['S4 at 3600', ...LIFE, 3600, 'life.kiln'], ['race at 3600', ...RACE, 3600, 'race.kiln']] as const) {
      const g = await play(game, scene); try {
        await on(g, tick); await key(g, 'keyDown', 'ArrowRight'); await sleep(60); const before = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n').length;
        g.save(f, `${g.file(f)}\n# saved\n`); await sleep(15); await key(g, 'keyUp', 'ArrowRight'); // held into the save, let go in it
        let sent = 1; for (let i = 0; i < 12; i++) { await key(g, 'keyDown', 'ArrowLeft'); await sleep(12); await key(g, 'keyUp', 'ArrowLeft'); await sleep(12); sent += 2; }
        await sleep(400); await settled(g, 1); await sleep(300);
        const log = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n'), got = log.length - before; say(got === sent, `${name}: every key pressed or let go during a save is in the log`, `sent ${sent}, logged ${got}`);
        const down = new Set<string>(); for (const l of log) { const [, k, d] = l.split(' '); if (d === 'down') down.add(k); else down.delete(k); } say(!down.size, '  and none stays down', [...down].join(' '));
        await same(g, scene, '  and the state is that of the log');
      } finally { await g.end(); }
    }
  },
  // A click made while the new code runs on lands where the pointer is.
  async click() {
    const g = await play(...LIFE); try {
      // Long enough played that the new code is on its way for a while; whether it still was when the click was made is said.
      await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, Number(opt('clicktick', '20000'))); await mouse(g, 'mouseMoved', 300, 300); await sleep(100); const goal = await g.tick();
      g.save('life.kiln', `${g.file('life.kiln')}\n# saved\n`); let mid = goal; const t0 = performance.now();
      // An engine that stands still while it runs on answers nothing: then the click is sent into that (100 ms after the save).
      await Promise.race([sleep(100), (async () => { while ((mid = await g.tick()) >= goal && performance.now() - t0 < 100) await sleep(5); })()]);
      const seen = mid < goal; await Promise.all([mouse(g, 'mouseMoved', 420, 380), mouse(g, 'mousePressed', 420, 380), mouse(g, 'mouseReleased', 420, 380)]); if (seen) mid = await g.tick(); if (seen && mid >= goal) throw new Error(`the new code was already there (tick ${mid} of ${goal}): nothing was tested`);
      await sleep(400); await settled(g, 1); await sleep(300);
      const log = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n'), at = log.findIndex((l) => / mouse down/.test(l)), point = log.slice(0, at < 0 ? 0 : at + 1).reverse().find((l) => / pointer /.test(l)) ?? 'none';
      // Where (420, 380) is, asked of the page itself afterwards.
      await mouse(g, 'mouseMoved', 300, 300); await sleep(60); await mouse(g, 'mouseMoved', 420, 380); await sleep(60); const want = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n').filter((l) => / pointer /.test(l)).at(-1)!;
      const xy = (l: string): string => l.split(' ').slice(2).join(' '); say(at >= 0 && xy(point) === xy(want), 'a click made during a save lands where the pointer was', `${seen ? `the new code was at tick ${mid} of ${goal}` : 'the page stood still'}; clicked at ${at < 0 ? 'nothing' : xy(point)}, the pointer at ${xy(want)}`);
    } finally { await g.end(); }
  },
  // A key tapped while the new code runs on is a tap the game can see: down and up in the same tick are nothing to a script that asks `on`.
  async tap() {
    const g = await play(...LIFE); try {
      await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, Number(opt('clicktick', '20000'))); const goal = await g.tick(), before = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n').length;
      g.save('life.kiln', `${g.file('life.kiln')}\n# saved\n`); let mid = goal; const t0 = performance.now();
      await Promise.race([sleep(100), (async () => { while ((mid = await g.tick()) >= goal && performance.now() - t0 < 100) await sleep(5); })()]);
      await key(g, 'keyDown', 'ArrowRight'); await sleep(50); await key(g, 'keyUp', 'ArrowRight'); const seen = mid < goal && (await g.tick()) < goal;
      await sleep(400); await settled(g, 1); await sleep(300); const log = (await g.page.eval<string>('kiln.inputLog()')).trim().split('\n').slice(before), at = log.filter((l) => / right /.test(l)).map((l) => parseInt(l));
      say(at.length === 2 && at[1] > at[0], 'a key held for 50 ms during a save is down for a tick at least', `${seen ? 'on its way all the while' : mid < goal ? 'there before it was let go' : 'the page stood still'}; ${log.filter((l) => / right /.test(l)).join(', ') || 'not in the log'}`);
    } finally { await g.end(); }
  },
  // A script that does not load, or throws, or throws only later: the game before goes on, and the next good save is taken.
  async broken() {
    for (const [what, edit] of [['does not parse', (t: string) => t.replace('export default', 'export default (((')], ['throws when loaded', (t: string) => `throw new Error('no');\n${t}`], ['throws at tick 0', (t: string) => t.replace('k.system((w) => {', "k.system((w) => { if (w.tick === 0) throw new Error('no');")], ['throws at tick 500', (t: string) => t.replace('k.system((w) => {', "k.system((w) => { if (w.tick === 500) throw new Error('no');")]] as const) {
      const g = await play(...LIFE); try {
        await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, 1200); const good = g.file('life.ts'), bad = edit(good); if (bad === good) throw new Error(`cannot make it: ${what}`);
        g.save('life.ts', bad); await sleep(1500); await settled(g, 1); const e = await g.page.eval<string>("document.getElementById('error').textContent"), t = await g.tick();
        g.save('life.ts', good); // on disk again for the state apart; the page takes it as a save too
        await sleep(1500); await settled(g, 2); const e2 = await g.page.eval<string>("document.getElementById('error').textContent");
        say(t > 1200 && !!e, `a script that ${what}: the game before goes on and it is said`, `tick ${t}, ${JSON.stringify(e.slice(0, 80))}`); say(!e2, '  and a good save after it clears it', e2); await same(g, 'life.kiln', '  and the state is that of the good code');
      } finally { await g.end(); }
    }
    { // The state while the bad script stands.
      const g = await play(...LIFE); try { await key(g, 'keyDown', ' '); await sleep(60); await key(g, 'keyUp', ' '); await on(g, 1200); const good = g.file('life.ts'); g.save('life.ts', good.replace('k.system((w) => {', "k.system((w) => { if (w.tick === 700) throw new Error('no');")); await sleep(1500); await settled(g, 1); await g.page.eval("void (document.getElementById('pause').click(), window.__paused = 1)"); await sleep(100); const h = await g.page.eval<string>('kiln.hash()'), t = await g.tick(), log = await g.page.eval<string>('kiln.inputLog()'); g.save('life.ts', good); const f = join(os.tmpdir(), `reload-${process.pid}b.input`); writeFileSync(f, log); const out = execFileSync(process.execPath, [join(engine, 'src/cli.ts'), 'run', join(g.dir, 'life.kiln'), '--input', f, '--ticks', String(t)], { encoding: 'utf8' }); say(/hash=(\w+)/.exec(out)?.[1] === h, 'while a broken script stands, the state is that of the code before', `tick ${t}, page ${h}, ${/hash=\w+/.exec(out)?.[0]}`); } finally { await g.end(); }
    }
  },
};
for (const [n, t] of Object.entries(TESTS)) if (!only || only.includes(n)) try { await t(); } catch (e) { say(false, `${n}: ${(e as Error).message.split('\n')[0]}`); }
console.log(bad ? `${bad} FAIL` : 'all hold'); process.exit(bad ? 1 : 0);
