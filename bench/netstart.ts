// Throwaway measurement: the start of "two pages play one game through the relay of play"
// (tests/browser.test.ts), many times, to catch the page that never says "player 1 of 2".
//   node bench/netstart.ts --mode test|shared --minutes M --out FILE.jsonl
// test: as the test (browser one keeps its tabs, 60 at most; a new second browser each time).
// shared: both browsers stay, pages closed after each time (more starts a minute).
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launch } from '../src/chrome.ts';
import type { Browser, Page } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { serve } from '../src/serve.ts';
import type { Conn, Served } from '../src/serve.ts';

const { values: a } = parseArgs({ options: { mode: { type: 'string', default: 'shared' }, minutes: { type: 'string', default: '1' }, out: { type: 'string', default: 'netstart.jsonl' } } });
const asTest = a.mode === 'test', until = Date.now() + +a.minutes! * 60000;
writeFileSync(a.out!, '');
const note = (o: object): void => appendFileSync(a.out!, `${JSON.stringify(o)}\n`);
const dir = mkdtempSync(join(tmpdir(), 'kiln-net-'));
writeFileSync(join(dir, 'duel.kiln'), 'world players=2\nentity a\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 3\nentity b\n  pos 5 0\n  box 1 1\n  vel\n  ctrl 3 player=2\n');

// Counts frames, and keeps what a page that does not start leaves nowhere else.
const INIT = `(() => { const d = window.__d = { frames: 0, vis: [document.visibilityState], errs: [] };
  const f = () => { d.frames++; requestAnimationFrame(f); }; requestAnimationFrame(f);
  document.addEventListener('visibilitychange', () => d.vis.push(document.visibilityState + '@' + Math.round(performance.now())));
  addEventListener('error', (e) => d.errs.push('error ' + (e.message || (e.target && (e.target.src || e.target.href)))), true);
})()`;
const STATE = `(() => ({ kiln: !!window.kiln, net: !!window.kiln?.net?.(), tick: window.kiln?.world?.tick, state: document.getElementById('state')?.textContent.slice(0, 300), error: document.getElementById('error')?.textContent, vis: document.visibilityState, d: window.__d, at: Math.round(performance.now()), resources: performance.getEntriesByType('resource').length }))()`;

interface Rec { failed: object[]; ws: object[]; asked: number; done: number }
const recorder = (): { rec: Rec; on: (m: string, p: any) => void } => {
  const rec: Rec = { failed: [], ws: [], asked: 0, done: 0 }, urls = new Map<string, string>();
  return { rec, on: (m, p) => {
    if (m === 'Network.requestWillBeSent') { rec.asked++; urls.set(p.requestId, p.request.url); }
    else if (m === 'Network.loadingFinished') rec.done++;
    else if (m === 'Network.loadingFailed') rec.failed.push({ url: urls.get(p.requestId), error: p.errorText, canceled: p.canceled });
    else if (m === 'Network.webSocketFrameReceived') rec.ws.push({ got: String(p.response?.payloadData).slice(0, 60) });
    else if (m === 'Network.webSocketFrameSent') { /* inputs */ }
    else if (m.startsWith('Network.webSocket')) rec.ws.push({ m: m.slice(8), error: p.errorMessage, status: p.response?.status });
    if (rec.ws.length > 12) rec.ws.length = 12;
  } };
};

let one: Browser | undefined, two: Browser | undefined, ofOne = 0, n = 0, failures = 0, recovered = 0;
const until20 = (ok: string, ms: number): string => `(async () => { const t = performance.now(); while (performance.now() - t < ${ms}) { if (${ok}) return true; await new Promise((r) => setTimeout(r, 20)); } return false; })()`;
const began = Date.now(), spent: number[] = [];
while (Date.now() < until) {
  n++;
  const t0 = performance.now(), conns: Conn[] = [], reqs: Served[] = [];
  const site = await serve(join(dir, 'duel.kiln'), undefined, 0, undefined, { onConnection: (c) => conns.push(c), onRequest: (r) => reqs.push(r) });
  const r1 = recorder(), r2 = recorder();
  let p1: Page | undefined, p2: Page | undefined, stage = 'launch';
  try {
    if (!one || ofOne >= 60) { await one?.close(); one = await launch({ args: GPU_SWITCHES }); ofOne = 0; }
    ofOne++;
    if (!two) two = await launch({ args: GPU_SWITCHES });
    const url = `http://127.0.0.1:${site.port}/?net&offscreen`;
    stage = 'open one';
    p1 = await one.open(url, { width: 640, height: 400 }, { init: INIT, network: r1.on, serve: site.files });
    stage = 'one is player 1';
    if (!await p1.eval<boolean>(until20(`document.body.textContent.includes('player 1 of 2')`, 8000))) throw new Error('one never said player 1 of 2');
    stage = 'open two';
    p2 = await two.open(url, { width: 640, height: 400 }, { init: INIT, network: r2.on, serve: site.files });
    stage = 'both play';
    const [x, y] = await Promise.all([p1, p2].map((p) => p.eval<boolean>(until20('window.kiln?.net() && kiln.world.tick > 5', 8000))));
    if (!x || !y) throw new Error(`not playing: one ${x} two ${y}`);
    const again = [r1, r2].flatMap((r) => r.rec.ws.filter((w: any) => w.error));
    if (again.length) { recovered++; const l = { recovered: n, again, ms: Math.round(performance.now() - t0) }; note(l); console.log(JSON.stringify(l)); }
  } catch (e) {
    failures++;
    const s1 = await p1?.eval(STATE).catch((x) => String(x)), s2 = await p2?.eval(STATE).catch((x) => String(x));
    const f = { fail: n, stage, error: String((e as Error).message).slice(0, 300), one: s1, oneErrors: p1?.errors(), net1: r1.rec, two: s2, twoErrors: p2?.errors(), net2: r2.rec, tabs: ofOne, conns: conns.map((c) => ({ req: c.requests, bytes: c.bytes, closed: c.closed !== undefined })), served: reqs.length, last: reqs.slice(-3).map((r) => r.path) };
    note(f);
    console.log(JSON.stringify(f));
    if (/did not|launch|connect/.test(f.error)) { await one?.close().catch(() => {}); one = undefined; }
  }
  if (!asTest) { await p1?.close(); await p2?.close(); } else { await two?.close().catch(() => {}); two = undefined; }
  site.close();
  spent.push(performance.now() - t0);
}
await one?.close(); await two?.close();
spent.sort((x, y) => x - y);
const sum = { summary: true, mode: a.mode, runs: n, pages: 2 * n, failures, joinedAgain: recovered, p50: Math.round(spent[spent.length >> 1]), max: Math.round(spent.at(-1)!), minutes: +((Date.now() - began) / 60000).toFixed(1) };
note(sum);
console.log(JSON.stringify(sum));
