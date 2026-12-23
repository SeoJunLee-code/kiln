// Games of one file (src/page) in browsers other than Chrome: after the same keys each has to hold what the game holds without a browser, to the
// last bit of every number. (Chrome is asked at every `kiln go`.)
//   node scripts/pagebrowsers.ts safari|firefox|chrome [DIR ..]      DIR: a folder with game.js; none: those of bench/page. Exit 1 if one is elsewhere.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backendOf, pageFiles } from '../src/page/build.ts';
import { Eyes } from '../src/page/go.ts';
import { stateAfter } from '../src/page/judge.ts';
import { listen } from '../tests/site.ts';
import { drive, DRIVERS } from './webdriver.ts';

const [name, ...dirs] = process.argv.slice(2), which = DRIVERS[name], root = join(import.meta.dirname, '../bench/page');
if (!which && name !== 'chrome') { console.error('node scripts/pagebrowsers.ts safari|firefox|chrome [DIR ..]'); process.exit(2); }
/** Every function whose last bits a browser may round in its own way, and the powers that are written with a sign. */
const SUMS = `let n = 0, l = Array(24).fill(1), a = [1.1, 2.2, 3.3]
function step() { n++; for (let i = 0; i < l.length; i++) { const x = l[i], y = i + n / 7
  l[i] = [x ** 1.7, y ** .5, y ** -1.3, y ** 3, 1.0001 ** (y * 9), Math.pow(y, .3), Math.sin(y * 9), Math.cos(y), Math.tan(y), Math.atan2(x, y), Math.exp(-y), Math.log(y), Math.hypot(x, y, 1), Math.cbrt(y), Math.sinh(y / 9), Math.tanh(y / 9), Math.asin(x % 1), Math.log2(y), random(5), a.reduce((s, v) => s + v ** y / 9 ** y, 0), Math.fround(y), Math.sqrt(y), Math.expm1(y / 99), (y % 3) ** 2.5 % 1][i] % 1e6 + x / 1e3 } }
function draw() { text(n, 480, 270) }`;
const KEYS: [string, number, number][] = [['enter', 1, 3], ['space', 10, 11], ['right', 20, 90], ['up', 60, 130], ['space', 140, 200], ['left', 210, 330], ['down', 340, 380], ['up', 400, 460], ['space', 470, 471], ['right', 480, 600]];
const games: [string, string][] = [...(dirs.length ? dirs : readdirSync(root).map((g) => join(root, g))).filter((d) => existsSync(join(d, 'game.js'))).map((d): [string, string] => [basename(d), readFileSync(join(d, 'game.js'), 'utf8')]), ['sums', SUMS]];

function raw(): Record<string, number[]> { const l = Array.from({ length: 2000 }, (_, i) => 0.013 * i + 0.37); return { 'x ** 1.7': l.map((x) => x ** 1.7), 'x ** 3': l.map((x) => x ** 3), 'x ** -1.3': l.map((x) => x ** -1.3), sin: l.map(Math.sin), exp: l.map((x) => Math.exp(-x)), atan: l.map(Math.atan) }; }
const eyes = new Eyes(); let state: (files: Map<string, string | Buffer>, seed: number, steps: number) => Promise<[string, string]>, end: () => Promise<unknown>, bad = 0;
if (which) {
  const { driver, ask } = await drive(which, 60_000), made = await ask('POST', '/session', { capabilities: { alwaysMatch: which.caps } }), session = `/session/${made.sessionId}`;
  console.log(`${made.capabilities.browserName} ${made.capabilities.browserVersion}`); await ask('POST', `${session}/timeouts`, { script: 60_000, pageLoad: 60_000 });
  state = async (files, seed, steps) => {
    const site = await listen((url) => { const path = url.split('?')[0].slice(1) || 'index.html', body = files.get(path); return body === undefined ? undefined : { path, body }; });
    try { await ask('POST', `${session}/url`, { url: `${site.url}?seed=${seed}&steps=${steps}&keys=${KEYS.map((k) => k.join(':')).join(',')}` }); return await ask('POST', `${session}/execute/async`, { script: "const done = arguments[0], t = Date.now(), f = () => { const d = document.body.dataset; d.state ? done([d.state, d.error || '']) : d.error ? done(['', d.error]) : Date.now() - t > 50000 ? done(['', 'it says nothing']) : setTimeout(f, 20); }; f();", args: [] }) as [string, string]; } finally { site.close(); }
  };
  // What the browser itself makes of the functions JavaScript leaves to it: the reason why a game has its own. Printed, not judged.
  const theirs = await ask('POST', `${session}/execute/sync`, { script: `return (${raw.toString()})()`, args: [] }) as Record<string, number[]>, mine = raw(); console.log(`by the browser itself, of 2000 numbers other in their last bits than here: ${Object.entries(mine).map(([k, l]) => `${k} ${l.filter((v, i) => v !== theirs[k][i]).length}`).join(', ')}`);
  end = async () => { await Promise.race([ask('DELETE', session).catch(() => null), new Promise((r) => setTimeout(r, 5000))]); driver.kill(); };
} else { eyes.start(); state = async (files, seed, steps) => { const s = await eyes.state(files, seed, steps, KEYS); return s.startsWith('error') ? ['', s] : [s, '']; }; end = () => eyes.end(); }
try {
  for (const [game, src] of games) {
    const n = backendOf(src), backend = n ? (await import(`../backends/${n}/index.ts`)).default : undefined;
    for (const [seed, steps] of [[7, 240], [8, 900]]) {
      const want = stateAfter(src, backend, seed, steps, KEYS), [got, wrong] = await state(pageFiles(src), seed, steps); let i = 0; while (i < want.length && want[i] === got[i]) i++;
      if (got === want) console.log(`ok  ${game} after ${steps} steps, ${want.length} letters of state alike${wrong ? `; not drawn: ${wrong}` : ''}`); else { bad++; console.log(`BAD ${game} after ${steps} steps: ${wrong} ${got.slice(Math.max(0, i - 40), i + 30)} | without a browser ${want.slice(Math.max(0, i - 40), i + 30)}`); }
    }
  }
} catch (e) { bad++; console.error(e); } finally { await end(); }
process.exit(bad ? 1 : 0);
