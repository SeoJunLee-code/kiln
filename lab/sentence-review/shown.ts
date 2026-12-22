// The 0.1 s clock: from the moment a changed file is saved to the moment the change is painted in a window that is up.
//   node lab/sentence-review/shown.ts [--open "node src/cli.ts play FILE --port PORT"] [--only a,b] [--runs 5] [--tick 0] [--out FILE.jsonl]
// FILE and PORT are put in; the command has to print the window's URL. Nothing is asked of the page: every change (CHANGES) puts a
// colour on the screen that was not there (#ff00ff), and the clock stops at the first frame that has it. Every run: a new copy of the
// game, a new server, a new browser, the game left to play for a second, one change. The slowest run is the one that counts.
// --tick N: the game is first run on to tick N (`kiln.runTo`) and set going again: a change late in a long game.
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { basename, dirname, join } from 'node:path';
import { launch } from '../../src/chrome.ts';

const ROOT = new URL('../..', import.meta.url).pathname, opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
/** What an agent changes: a value, a new entity, a script, a picture; in 2D and in 3D. `find` must be there once at least; its first place is changed. `press`: a key pressed first, where the game stands still without it. */
const CHANGES: { id: string; what: string; scene: string; file: string; find: string | null; put: string; press?: string }[] = [
  { id: 'value', what: '장면의 값 하나(2D)', scene: 'templates/runner/run.kiln', file: 'run.kiln', find: 'sprite = #3d405b', put: 'sprite = #ff00ff' },
  { id: 'entity', what: '새 엔티티(2D)', scene: 'templates/platformer/level.kiln', file: 'level.kiln', find: '\nprefab hero', put: '\nentity reviewmark\n  pin center\n  box 5 5\n  sprite color=#ff00ff\n\nprefab hero' },
  { id: 'script', what: '스크립트 한 줄', scene: 'templates/runner/run.kiln', file: 'runner.ts', find: 'hv.x = g.speed;', put: "hv.x = g.speed; w.get(w.ids.get('floor'), 'sprite').color = '#ff00ff';" },
  // The title screen: a level left alone ends, and the next scene would show the new picture by itself.
  { id: 'picture', what: '그림 파일', scene: 'templates/platformer/title.kiln', file: 'sky.svg', find: null, put: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="#ff00ff"/></svg>' },
  { id: 'value3d', what: '장면의 값 하나(3D)', scene: 'templates/race/race.kiln', file: 'race.kiln', find: 'sprite color=#4f8a3c', put: 'sprite color=#ff00ff' },
  { id: 'life', what: 'S4 생명 게임(960칸)의 값 하나', scene: 'proof/spec-checks/S4/life.kiln', file: 'life.kiln', find: 'sprite color=#555555', put: 'sprite color=#ff00ff', press: ' ' },
  { id: 'lifescript', what: 'S4 생명 게임의 스크립트 한 줄', scene: 'proof/spec-checks/S4/life.kiln', file: 'life.ts', find: "DEAD = '#1b1f2a'", put: "DEAD = '#ff00ff'", press: ' ' },
];
const PROBE = `(() => {
  const s = document.createElement('canvas'); s.width = 160; s.height = 90; const g = s.getContext('2d', { willReadFrequently: true });
  const p = window.__shown = { at: 0, goal: null, there: 0, before: 0, frames: 0, dots: 0 };
  const count = () => { let n = 0; for (const c of document.querySelectorAll('canvas')) { const r = c.getBoundingClientRect(); if (!r.width || !r.height || c.hidden || !c.width) continue; g.clearRect(0, 0, 160, 90); try { g.drawImage(c, 0, 0, 160, 90); } catch { continue; } const d = g.getImageData(0, 0, 160, 90).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i + 2] > 110 && d[i + 1] < 0.45 * Math.min(d[i], d[i + 2]) && Math.abs(d[i] - d[i + 2]) < 60) n++; } return n; };
  // Asked for again after every callback of the frame has run, so that it comes after the game's own drawing.
  const paint = (k) => { p[k] = -1; const c = new MessageChannel(); c.port1.onmessage = () => { p[k] = performance.timeOrigin + performance.now(); }; c.port2.postMessage(0); };
  // there: the change is seen and the game is again at the tick it had when the file was saved.
  const frame = () => { p.frames++; if (p.at && !p.there && p.goal !== null && (window.kiln?.world?.tick ?? -1) >= p.goal) paint('there'); if (!p.at) { p.dots = count(); if (p.dots > 40) { p.at = -1; const c = new MessageChannel(); c.port1.onmessage = () => { p.at = performance.timeOrigin + performance.now(); }; c.port2.postMessage(0); } } setTimeout(() => requestAnimationFrame(frame), 0); };
  requestAnimationFrame(frame);
})()`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)), now = (): number => performance.timeOrigin + performance.now();
const freePort = (): Promise<number> => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const p = (s.address() as any).port; s.close(() => ok(p)); }); });

const command = opt('open', 'node src/cli.ts play FILE --port PORT')!, runs = Number(opt('runs', '5')), tick = Number(opt('tick', '0')), only = opt('only')?.split(','), rows: any[] = [];
if (opt('out')) writeFileSync(opt('out')!, '');
for (let run = 0; run < runs; run++) for (const c of CHANGES.filter((x) => !only || only.includes(x.id))) {
  const dir = mkdtempSync(join(os.tmpdir(), 'kiln-shown-')); cpSync(join(ROOT, dirname(c.scene)), dir, { recursive: true });
  const file = join(dir, c.file), text = readFileSync(file, 'utf8');
  if (c.find !== null && !text.includes(c.find)) throw new Error(`${c.id}: ${c.file} has no '${c.find}'`);
  const put = c.find === null ? c.put : text.replace(c.find, () => c.put), port = await freePort();
  const p = spawn(command.replaceAll('FILE', join(dir, basename(c.scene))).replaceAll('PORT', String(port)), { shell: true, detached: true, cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise<string>((ok, no) => { let out = ''; p.stdout!.on('data', (d) => { out += d; const m = /https?:\/\/\S+/.exec(out); if (m) ok(m[0]); }); p.on('exit', () => no(new Error(`no URL: ${out}`))); setTimeout(() => no(new Error('no URL in 60 s')), 60000).unref(); });
  const browser = await launch({ timeout: 120000, args: ['--no-sandbox', '--disable-component-update', '--disable-background-networking'] });
  const row: any = { change: c.id, tick, run, load: os.loadavg()[0] };
  try {
    const page = await browser.open(url, { width: 1280, height: 720 }, { init: PROBE }); // in a page loaded again too
    await sleep(500);
    if (c.press) { for (const type of ['keyDown', 'keyUp']) { await page.send('Input.dispatchKeyEvent', { type, key: c.press, code: c.press === ' ' ? 'Space' : '' }); await sleep(100); } }
    await sleep(500);
    if (tick) { await page.eval(`(() => { kiln.runTo(${tick}); document.getElementById('pause').click(); })()`); await sleep(500); }
    const look = (): Promise<any> => page.eval<any>('({ ...__shown, tick: window.kiln?.world?.tick ?? null })'), was = await look();
    if (was.at) throw new Error('the colour was there before the change');
    if (was.tick !== null) await page.eval('void (__shown.goal = kiln.world.tick)');
    writeFileSync(file, put);
    const saved = now(); let s = was;
    while (!(s.at > 0 && (s.there > 0 || was.tick === null)) && now() - saved < 60000 && !(c.id === 'picture' && now() - saved > 10000)) { await sleep(20); try { s = await look(); } catch { /* the page is being loaded again */ } }
    Object.assign(row, { ms: s.at > 0 ? s.at - saved : 0, thereMs: s.there > 0 ? s.there - saved : 0, frames: was.frames, tickBefore: was.tick, tickAfter: s.tick, errors: page.errors() });
  } catch (e) { row.error = (e as Error).message; } finally { await browser.close(); try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* gone */ } }
  rows.push(row); if (opt('out')) appendFileSync(opt('out')!, JSON.stringify(row) + '\n');
  console.error(`${run} ${c.id}: ${row.error ?? `${row.ms.toFixed(0)} ms, at its tick ${row.thereMs.toFixed(0)} ms, tick ${row.tickBefore} -> ${row.tickAfter}`}`);
}
const mid = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length / 2) - 1];
console.log(`창: \`${command}\`, ${os.cpus()[0].model}, ${os.cpus().length}코어, GPU 없음(헤드리스), Node ${process.version}, 새 창 ${runs}번${tick ? `, ${tick}틱까지 돌린 뒤` : ''}\n\n| 고친 것 | 새 코드의 첫 그림: 가장 느린 ms | 중앙값 ms | 하던 틱까지: 가장 느린 ms | 중앙값 ms |\n|---|---:|---:|---:|---:|`);
let slow = 0, lost = 0;
for (const c of CHANGES) {
  const rs = rows.filter((r) => r.change === c.id); if (!rs.length) continue;
  const never = rs.filter((r) => !r.ms).length, xs = rs.map((r) => r.ms ?? 0); if (never) lost++; slow = Math.max(slow, ...xs);
  console.log(`| ${c.what} | ${never ? `${never}번 안 뜸${rs[0].error ? ` (${rs[0].error})` : ''}` : Math.max(...xs).toFixed(0)} | ${mid(xs).toFixed(0)} | ${rs.some((r) => !r.thereMs) ? '안 옴' : Math.max(...rs.map((r) => r.thereMs)).toFixed(0)} | ${mid(rs.map((r) => r.thereMs ?? 0)).toFixed(0)} |`);
}
console.log(`\n**가장 느린 것 ${lost ? '없음(안 뜬 것이 있음)' : `${slow.toFixed(0)} ms`}** (목표 100 ms).`);
process.exit(0);
