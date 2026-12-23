// Scratch: where the slowest ticks in a browser come from. node lab/safari/run.ts safari|chrome --arms plain:1,plain:0,diag:0 --rounds 5
// An arm is BUILD:CORES (0: what the browser says); builds are folders next to this file, plain the committed one.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { scene } from '../../bench/bodies.ts';
import { build } from '../../src/build.ts';
import { loadBackend } from '../../src/physics.ts';
import { run } from '../../src/run.ts';
import { host } from '../../tests/site.ts';
const args = process.argv.slice(2), opt = (k: string, or: string): string => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : or; };
const which = args[0], ARMS = opt('--arms', 'plain:1,plain:0').split(','), ROUNDS = Number(opt('--rounds', '3')), N = Number(opt('--bodies', '10000')), TICKS = Number(opt('--ticks', '300'));
const ask = (method: string, path: string, body?: unknown): Promise<any> => new Promise((ok, no) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  const q = request({ port: 4460, host: '127.0.0.1', path, method, agent: false, timeout: 330_000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, (r) => {
    let got = ''; r.setEncoding('utf8').on('data', (d: string) => { got += d; }).on('end', () => { try { const { value } = JSON.parse(got); if (r.statusCode === 200) ok(value); else no(new Error(`${path}: ${value?.message}`)); } catch (e) { no(e); } });
  });
  q.on('error', no).on('timeout', () => q.destroy(new Error('no answer'))); q.end(text);
});
async function measure(ticks: number, file: string, cores: number, fix: number): Promise<object> {
  (globalThis as any).k3fix = fix;
  if (cores) Object.defineProperty(navigator, 'hardwareConcurrency', { value: cores });
  const from = (f: string): Promise<any> => import(new URL(`./engine/${f}`, location.href).href);
  const [{ parseScene }, { hash, step }, { loadBackend }] = await Promise.all([from('src/scene.js'), from('src/sim.js'), from('src/physics.js')]);
  const text = await (await fetch(`./game/${file}`)).text();
  await loadBackend('box3d', file, text);
  const b = await from('backends/box3d/index.js'), w = parseScene(text).world, ms: number[] = [], at: number[] = [], n: number[] = [], lab = (globalThis as any).k3lab;
  const tick = (): void => { const t = performance.now(); n.push(lab.n); step(w); ms.push(+(performance.now() - t).toFixed(1)); at.push(performance.timeOrigin + t); };
  tick();
  const asked = performance.now();
  while (b.READY < (fix ? fix - 1 : Math.min(1, b.THREADS - 1)) && performance.now() - asked < 5000) await new Promise((r) => setTimeout(r, 10));
  for (let i = 2; i <= ticks; i++) { tick(); await new Promise((r) => setTimeout(r)); }
  const gaps: number[][] = [];
  if (lab.M._k3_gaps) { const p = lab.M._k3_gaps() >> 3, f = new Float64Array(lab.M.HEAPU8.buffer), c = f[lab.M._k3_scratch() >> 3]; for (let i = 0; i < c; i++) gaps.push([...f.slice(p + 5 * i, p + 5 * i + 5)]); }
  return { hash: hash(w), threads: b.THREADS, ready: b.READY, napped: lab.M._k3_napped?.() ?? -1, ms, at, n, gaps };
}
const src = mkdtempSync(join(tmpdir(), 'lab-')), text = scene(N, 'box3d'), here = import.meta.dirname;
writeFileSync(join(src, 'pile3d.kiln'), text);
await loadBackend('box3d', 'x', text);
const want = run(text, { ticks: TICKS }).hash, sites: Record<string, { url: string; close(): void }> = {};
const first = join(src, 'site'); build(join(src, 'pile3d.kiln'), first); writeFileSync(join(first, 'blank.html'), '<!doctype html><title>lab</title>');
for (const a of new Set(ARMS.map((x) => x.split(':')[0]))) {
  const out = join(src, `site-${a}`); cpSync(first, out, { recursive: true });
  if (a !== 'plain') for (const f of ['kbox3d.mjs', 'kbox3d.wasm']) copyFileSync(join(here, a, f), join(out, 'engine/backends/box3d', f));
  sites[a] = await host(out, true);
}
let inPage: (url: string, code: string) => Promise<string>, end: () => Promise<void>;
if (which === 'chrome') {
  const { createRequire } = await import('node:module');
  const b = await createRequire(import.meta.url)('playwright').chromium.launch();
  inPage = async (url, code) => { const p = await b.newPage(); p.on('console', (m: any) => console.log('page:', m.text())); await p.goto(url); const got = await p.evaluate(code); await p.close(); return got; };
  end = () => b.close();
} else {
  const driver = spawn('safaridriver', ['-p', '4460'], { stdio: 'inherit' });
  for (let i = 0; i < 100 && !await ask('GET', '/status').then((v) => v.ready !== false, () => false); i++) await new Promise((r) => setTimeout(r, 200));
  const s = `/session/${(await ask('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId}`;
  await ask('POST', `${s}/timeouts`, { script: 300_000, pageLoad: 60_000 });
  inPage = async (url, code) => { await ask('POST', `${s}/url`, { url }); return ask('POST', `${s}/execute/async`, { script: 'const done = arguments[1]; (0, eval)(arguments[0]).then(done);', args: [code] }); };
  end = async () => { await Promise.race([ask('DELETE', s).catch(() => 0), new Promise((r) => setTimeout(r, 5000))]); driver.kill(); };
}
/** Seconds of CPU every process has used. */
const cpu = (): Map<string, number> => new Map(execFileSync('ps', ['-Ao', 'pid=,time=,comm='], { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => {
  const [, pid, t, c] = l.match(/^\s*(\d+)\s+(\S+)\s+(.*)$/)!; return [`${pid} ${c.split('/').pop()}`, t.split(/[-:]/).reduce((a, x) => a * 60 + Number(x), 0)] as const;
}));
const TAG = ['', 'block', 'blockEnd', 'waitStage', 'waitDone', 'range', 'rangeEnd', 'task', 'taskEnd', 'idle', 'waitTask', 'step', 'stepEnd'];
console.log(`${which}, ${availableParallelism()} cores, ${N} bodies, ${TICKS} ticks, want ${want}`);
const all: Record<string, number[][]> = {};
let bad = 0;
try {
  for (let r = 0; r < ROUNDS; r++) for (const arm of r % 2 ? [...ARMS].reverse() : ARMS) {
    const [b, c, f] = arm.split(':'), before = cpu(), t0 = Date.now();
    const got = JSON.parse(await inPage(`${sites[b].url}blank.html`, `(${measure})(...${JSON.stringify([TICKS, 'pile3d.kiln', Number(c), Number(f ?? 0)])}).then(JSON.stringify, (e) => JSON.stringify({ error: String(e && e.stack || e) }))`));
    if (got.error) { bad++; console.log(`BAD ${arm} ${got.error}`); continue; }
    const wall = (Date.now() - t0) / 1000, others = [...cpu()].map(([k, v]) => [k, v - (before.get(k) ?? 0)] as const).filter(([, v]) => v > 0.15).sort((x, y) => y[1] - x[1]).slice(0, 8);
    const ms = got.ms as number[], s = ms.slice(1).sort((x, y) => x - y), at = (q: number): number => s[Math.min(s.length - 1, Math.floor(q * s.length))];
    if (got.hash !== want) bad++;
    (all[arm] ??= []).push([at(0.5), at(0.95), at(0.99), at(1)]);
    console.log(`${got.hash === want ? 'ok ' : 'BAD'} ${r} ${arm} threads ${got.threads} ready ${got.ready} p50 ${at(0.5)} p95 ${at(0.95)} p99 ${at(0.99)} max ${at(1)} napped ${got.napped} | ${wall.toFixed(1)} s, cpu s: ${others.map(([k, v]) => `${k.split(' ').slice(1).join(' ')} ${v.toFixed(1)}`).join(', ')}`);
    console.log(`    raw ${arm} ${r} ${JSON.stringify(ms)}`);
    if (got.gaps.length) for (const th of [0, 1, 2]) { const g = (got.gaps as number[][]).filter((x) => x[0] === th && x[1] !== 9 && x[1] !== 3 && x[1] !== 4 && x[1] !== 10 && x[1] !== 7 && x[1] !== 5).map((x) => x[4] - x[3]).filter((x) => x > 4); console.log(`    T${th} stopped in a piece, over 4 ms: ${g.map((x) => x.toFixed(0)).join(' ')}`); }
    if (got.gaps.length) console.log(`    over 20 ms: ${(got.gaps as number[][]).filter((x) => x[4] - x[3] > 20).map((x) => `T${x[0]} ${TAG[x[1]]}>${TAG[x[2]]} ${(x[4] - x[3]).toFixed(0)} at tick ${got.at.findIndex((a: number) => a > x[3])}`).join('; ')}`);
    // Ticks far over the ones around them, and what was not running then.
    for (let i = 1; i < ms.length; i++) {
      const near = ms.slice(Math.max(1, i - 8), i + 9).sort((x, y) => x - y), mid = near[near.length >> 1];
      if (ms[i] < mid * 1.5 || ms[i] < mid + 5) continue;
      const t = got.at[i], g = (got.gaps as number[][]).filter((x) => x[4] > t && x[3] < t + ms[i]).sort((x, y) => (y[4] - y[3]) - (x[4] - x[3])).slice(0, 6);
      console.log(`    ${Math.round(got.at[i])} tick ${i + 1}: ${ms[i]} (near ${mid}) on ${got.n[i]}: ${g.map((x) => `T${x[0]} ${TAG[x[1]]}>${TAG[x[2]]} +${(x[3] - t).toFixed(1)}..${(x[4] - t).toFixed(1)}`).join('; ')}`);
    }
  }
} finally { await end(); for (const s of Object.values(sites)) s.close(); }
const mid = (x: number[]): number => x.slice().sort((a, b) => a - b)[x.length >> 1];
for (const [arm, rows] of Object.entries(all)) console.log(`${arm.padEnd(12)} median of p50 ${mid(rows.map((r) => r[0]))} p95 ${mid(rows.map((r) => r[1]))} p99 ${mid(rows.map((r) => r[2]))} max ${mid(rows.map((r) => r[3]))} worst ${Math.max(...rows.map((r) => r[3]))}  maxes ${rows.map((r) => r[3]).join(' ')}`);
process.exit(bad ? 1 : 0);
