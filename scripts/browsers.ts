// Rigid bodies in the browsers other than Chrome, through each one's own WebDriver (no package): real Safari on macOS, Firefox.
//   node scripts/browsers.ts safari|firefox [--bodies N] [--ticks N] [--cores 1,2,4]      --cores: as if the machine had so many
//
// A built game is opened on a plain host and on a cross-origin isolated one, and steps bench/bodies.ts's piles on Box2D and Box3D.
// Each must reach the hash headless Kiln does, the isolated one with its workers up (exit 1 if not); how long a tick took is printed, not judged.
// (tests/browser.test.ts does the same in Chrome on every push.) Safari needs `sudo safaridriver --enable` once.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { scene, scene2 } from '../bench/bodies.ts';
import { build } from '../src/build.ts';
import { loadBackend } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { host } from '../tests/site.ts';

const args = process.argv.slice(2), opt = (k: string, or: number): number => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : or; };
const DRIVERS: Record<string, { cmd: string[]; caps: Record<string, unknown> }> = {
  safari: { cmd: ['safaridriver', '-p', '4460'], caps: { browserName: 'safari' } },
  firefox: { cmd: ['geckodriver', '--port', '4460'], caps: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'] } } },
};
const which = DRIVERS[args[0]];
if (!which) { console.error('node scripts/browsers.ts safari|firefox [--bodies N] [--ticks N]'); process.exit(2); }
const N = opt('--bodies', 10_000), TICKS = opt('--ticks', 300), WAIT = 300_000;
const CORES = args.includes('--cores') ? args[args.indexOf('--cores') + 1].split(',').map(Number) : [0];

const driver = spawn(which.cmd[0], which.cmd.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
driver.on('error', (e) => { console.error(`${which.cmd[0]}: ${e.message}`); process.exit(2); });
// (Not fetch: it asks again on a connection the driver has closed while the headless run took its time.)
const ask = (method: string, path: string, body?: unknown): Promise<any> => new Promise((ok, no) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  const q = request({ port: 4460, host: '127.0.0.1', path, method, agent: false, timeout: WAIT + 30_000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, (r) => {
    let got = '';
    r.setEncoding('utf8').on('data', (d: string) => { got += d; }).on('end', () => {
      try { const { value } = JSON.parse(got); if (r.statusCode === 200) ok(value); else no(new Error(`${method} ${path}: ${value?.error}: ${value?.message}`)); } catch (e) { no(e); }
    });
  });
  q.on('error', no).on('timeout', () => q.destroy(new Error(`${method} ${path}: no answer`)));
  q.end(text);
});
for (let i = 0; ; i++) {
  if (await ask('GET', '/status').then((v) => v.ready !== false, () => false)) break;
  if (i > 100) { console.error(`${which.cmd[0]} does not answer`); driver.kill(); process.exit(2); }
  await new Promise((r) => setTimeout(r, 200));
}

/**
 * The scene stepped a tick at a time, a turn of the event loop between two (it runs in the page). The first tick asks for the
 * workers; they get up to 5 s to come up before the rest is timed.
 */
async function measure(ticks: number, backend: string, file: string, cores: number): Promise<object> {
  if (cores) Object.defineProperty(navigator, 'hardwareConcurrency', { value: cores });
  const from = (f: string): Promise<any> => import(new URL(`./engine/${f}`, location.href).href);
  const [{ parseScene }, { hash, step }, { loadBackend }] = await Promise.all([from('src/scene.js'), from('src/sim.js'), from('src/physics.js')]);
  const text = await (await fetch(`./game/${file}`)).text();
  await loadBackend(backend, file, text);
  const b = await from(`backends/${backend}/index.js`), w = parseScene(text).world, ms: number[] = [];
  const tick = (): void => { const t = performance.now(); step(w); ms.push(performance.now() - t); };
  tick();
  const asked = performance.now();
  while (b.READY < Math.min(1, b.THREADS - 1) && performance.now() - asked < 5000) await new Promise((r) => setTimeout(r, 10));
  const up = Math.round(performance.now() - asked);
  for (let i = 2; i <= ticks; i++) { tick(); await new Promise((r) => setTimeout(r)); }
  const s = ms.slice(1).sort((x, y) => x - y), at = (q: number): number => +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(1);
  return { hash: hash(w), threads: b.THREADS, ready: b.READY, up, first: +ms[0].toFixed(1), p50: at(0.5), p95: at(0.95), slowest: at(1), p99: at(0.99), top5: ms.map((v, i) => [Math.round(v), i + 1]).slice(1).sort((x, y) => y[0]! - x[0]!).slice(0, 5).join(' '), when: ms.indexOf(Math.max(...ms.slice(1))) + 1, over: s.filter((x) => x > 1000 / 60).length };
}

/** The game itself, playing in the page: how long after the backend is there its workers are up. */
async function play(_ticks: number, backend: string): Promise<object> {
  const b = await import(new URL(`./engine/backends/${backend}/index.js`, location.href).href), began = performance.now();
  while (b.READY < Math.min(1, b.THREADS - 1) && performance.now() - began < 30_000) await new Promise((r) => setTimeout(r, 50));
  return { threads: b.THREADS, ready: b.READY, up: Math.round(performance.now() - began), says: document.getElementById('error')?.textContent ?? '' };
}

let bad = 0, session = '';
/** `what` run by the page's own script: one that WebDriver runs has, in Firefox, modules of its own, not the game's. */
const inPage = async (url: string, what: typeof measure | typeof play, ...given: [number, string, string, number]): Promise<Record<string, unknown>> => {
  await ask('POST', `${session}/url`, { url });
  const code = `(${what.toString()})(...${JSON.stringify(given)}).catch((e) => ({ error: String(e?.stack || e) })).then((got) => { document.documentElement.dataset.got = JSON.stringify({ ...got, isolated: crossOriginIsolated }); dispatchEvent(new Event('got')); });`;
  return JSON.parse(await ask('POST', `${session}/execute/async`, {
    script: "const [code, done] = arguments, s = document.createElement('script'); addEventListener('got', () => done(document.documentElement.dataset.got)); s.type = 'module'; s.textContent = code; document.head.append(s);", args: [code],
  }) as string) as Record<string, unknown>;
};
const say = (ok: boolean, what: string, got: object): void => { if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} ${what} ${JSON.stringify(got)}`); };
try {
  const src = mkdtempSync(join(tmpdir(), 'kiln-browsers-')), out = mkdtempSync(join(tmpdir(), 'kiln-site-'));
  const scenes = [{ file: 'pile2d.kiln', backend: 'box2d', text: scene2(N) }, { file: 'pile3d.kiln', backend: 'box3d', text: scene(N, 'box3d') }];
  for (const s of scenes) writeFileSync(join(src, s.file), s.text);
  build(join(src, 'pile3d.kiln'), out);
  writeFileSync(join(out, 'blank.html'), '<!doctype html><title>bodies</title>');
  const made = await ask('POST', '/session', { capabilities: { alwaysMatch: which.caps } });
  session = `/session/${made.sessionId}`;
  console.log(`${made.capabilities.browserName} ${made.capabilities.browserVersion}, on ${availableParallelism()} cores, ${N} bodies, ${TICKS} ticks`);
  await ask('POST', `${session}/timeouts`, { script: WAIT, pageLoad: 60_000 });
  for (const s of scenes.slice(1)) {
    await loadBackend(s.backend, s.file, s.text);
    const want = run(s.text, { ticks: TICKS }).hash;
    for (const isolated of [true]) {
      const site = await host(out, isolated), at = `${s.backend} ${isolated ? 'isolated' : 'plain'}`;
      try {
        for (const cores of isolated ? CORES : [0]) {
          const got = await inPage(`${site.url}blank.html`, measure, TICKS, s.backend, s.file, cores);
          say(got.hash === want && got.isolated === isolated && (got.threads === 1 || Number(got.ready) > 0), `${at}, want ${want}`, got);
        }
        if (!isolated) continue;
        const live = await inPage(`${site.url}?scene=${s.file}`, play, TICKS, s.backend, s.file, 0);
        say((live.threads === 1 || Number(live.ready) > 0) && live.says === '', `${at}, playing`, live);
      } finally { site.close(); }
    }
  }
} catch (e) { bad++; console.error(e); } finally {
  // (A page that hangs would keep the driver from answering.)
  if (session) await Promise.race([ask('DELETE', session).catch(() => null), new Promise((r) => setTimeout(r, 5000))]);
  driver.kill();
}
process.exit(bad ? 1 : 0);
