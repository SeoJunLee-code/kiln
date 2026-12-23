import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { sidecars } from './build.ts';
import { lastClose, launch } from './chrome.ts';
import type { CmdArgs } from './commands.ts';
import { sceneOf } from './gamemap.ts';
import type { Browser, Closed, OpenTimes, Page } from './chrome.ts';
import { changedBox, crop, decodePng, encodePng, shrink, summarize } from './png.ts';
import type { Picture } from './png.ts';
import { mount } from './serve.ts';
import type { Conn, Served } from './serve.ts';

// Switches that let a headless browser draw with a GPU or, without one, in software.
// Measured in spikes/RESULTS.md; the Vulkan switch breaks adapter lookup on Windows.
export const GPU_SWITCHES = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--enable-features=Vulkan'] : [])];

export interface LookOptions {
  /** Who runs the scene headless first. A server that stays up gives a run in a thread of its own: Node keeps a script once read, and would run the one before a change. */
  run?: (cmd: string, a: CmdArgs) => Promise<{ text: string; code: number }>;
  /** Tick to stop at before the picture is taken (default 0). */
  tick?: number;
  inputFile?: string;
  width?: number;
  height?: number;
  /** The game has the whole window, as in a build or a link: the picture is width x height. Without it the page's panel takes 340 pixels of the width. */
  whole?: boolean;
  /** Extra query parameters for the player page, e.g. 'pad'. */
  query?: string;
  /** Let WebGPU present to the canvas as it does for a player, instead of drawing only for the picture. */
  onscreen?: boolean;
  /** A browser to reuse; without one, look starts its own and closes it. */
  browser?: Browser;
  /**
   * With a borrowed browser, close the page when done, so a caller taking many pictures
   * (scripts/images.ts, scripts/autojudge.ts) does not leave a live player tab per picture.
   * Off by default: on the Windows CI runner (software WebGPU), closing a WebGPU page and
   * opening the next one at once left the next page's WebGPU start waiting past the 15 s
   * limit, in a different test each run (PR #9). With pages left open it passed.
   */
  closePage?: boolean;
  /** Watch the game folder as `play` does: a changed file runs the recorded input again on it. */
  watch?: boolean;
}

export interface Look {
  png: Buffer;
  picture: Picture;
  /** '2d', 'webgl2' or 'webgpu' */
  renderer: string;
  tick: number;
  hash: string;
  /** Console errors and exceptions from the page. */
  errors: string[];
  /** For a model looked at alone: what the reader left out of it. */
  notes?: string[];
  /** Set when the scene loads another before the tick asked for: what was drawn instead. */
  ended?: string;
}

const MODEL = /\.(gltf|glb)$/i;

/** The light all around a model looked at alone: a light room made by `node scripts/envmap.ts viewer` (examples/ASSETS.md). */
const ROOM = new URL('../examples/viewer.env.png', import.meta.url);

/**
 * A model alone, as a scene: in a folder of its own with the files the model names, fitted
 * to a box whose largest side is 2, seen from the front, above and to the right, playing its
 * first animation if it has one (the tick says when), lit by a light room all around (`sky env`,
 * WebGPU) so that a metal shows what it reflects and not only the sun.
 */
export async function modelScene(modelFile: string): Promise<{ scene: string; notes: string[]; drop: () => void }> {
  const { loadGltf } = await import('../web/gltf.ts');
  const name = basename(modelFile), from = dirname(modelFile), data = readFileSync(modelFile);
  const model = await loadGltf(new Uint8Array(data), async (uri) => new Uint8Array(readFileSync(join(from, uri))));
  const dir = mkdtempSync(join(tmpdir(), 'kiln-model-'));
  writeFileSync(join(dir, name), data);
  for (const f of sidecars(data).files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    copyFileSync(join(from, f), join(dir, f));
  }
  const room = existsSync(ROOM) && !existsSync(join(dir, 'viewer.env.png'));
  if (room) copyFileSync(ROOM, join(dir, 'viewer.env.png'));
  const k = 2 / Math.max(...model.size, 1e-9), side = model.size.map((x) => Math.max(0.05, +(x * k).toFixed(3)));
  // A clip name with a space cannot be written in a scene line: such a model is shown still.
  const first = model.clips[0]?.name, clip = first && !/\s/.test(first) ? `\n  clip ${first}` : '';
  writeFileSync(join(dir, 'model.kiln'), `world hz=60\nentity model\n  pos 0 0 0\n  box ${side.join(' ')}\n  eye 2.6 -2 5 fov=40\n  sprite mesh=${name}${clip}\n${room ? 'entity room\n  sky env=viewer.env.png backdrop=0\n' : ''}`);
  return { scene: join(dir, 'model.kiln'), notes: model.warnings, drop: () => rmSync(dir, { recursive: true, force: true }) };
}

export interface Player {
  page: Page;
  close(): Promise<void>;
}

/**
 * Run in each player page before its own scripts (openPlayer), to say afterwards where a slow
 * start spent its time: when the first animation frame came, how long each canvas context and
 * each WebGPU adapter and device took, and the long tasks. It records only: every call is passed
 * on as it was, with the same arguments and the same result, and requestAnimationFrame is put
 * back after its first use.
 */
export const START_PROBE = `(() => {
  if (window.__kilnDiag) return;
  const now = () => performance.now(), ms = (t) => Math.round(now() - t);
  const d = window.__kilnDiag = { init: Math.round(now()), canvas: [], gpu: [], longtasks: [], rafAsked: null, firstRaf: null };
  const context = (C) => {
    if (typeof C !== 'function' || typeof C.prototype.getContext !== 'function') return;
    const was = C.prototype.getContext;
    C.prototype.getContext = function () {
      const t = now();
      try { return was.apply(this, arguments); } finally { if (d.canvas.length < 40) d.canvas.push({ type: String(arguments[0]), at: Math.round(t), ms: ms(t) }); }
    };
  };
  context(window.HTMLCanvasElement);
  context(window.OffscreenCanvas);
  const gpu = (C, name) => {
    if (typeof C !== 'function' || typeof C.prototype[name] !== 'function') return;
    const was = C.prototype[name];
    C.prototype[name] = function () {
      const t = now(), e = { call: name, at: Math.round(t), ms: null, ok: null };
      if (d.gpu.length < 20) d.gpu.push(e);
      let p;
      try { p = was.apply(this, arguments); } catch (x) { e.ms = ms(t); e.ok = false; throw x; }
      Promise.resolve(p).then((v) => { e.ms = ms(t); e.ok = v != null; }, () => { e.ms = ms(t); e.ok = false; });
      return p;
    };
  };
  gpu(window.GPU, 'requestAdapter');
  gpu(window.GPUAdapter, 'requestDevice');
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (d.longtasks.length < 60) d.longtasks.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) });
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function (f) {
    window.requestAnimationFrame = raf;
    d.rafAsked = Math.round(now());
    return raf.call(window, typeof f === 'function' ? function () { d.firstRaf = Math.round(now()); return f.apply(this, arguments); } : f);
  };
})();`;

/**
 * Wait for `window.kiln` in the page, as long as before (15 s), and say what the page was doing:
 * how often the wait ran (a page whose main thread is held runs it seldom), the page's own times
 * and the files it loaded.
 */
const POLL = `new Promise((done) => {
  const started = Date.now(), t0 = performance.now();
  let ticks = 0, last = t0, maxGap = 0;
  const poll = () => {
    const t = performance.now();
    ticks++; maxGap = Math.max(maxGap, t - last); last = t;
    const error = document.getElementById('error')?.textContent ?? '';
    if (window.kiln || error || Date.now() - started > 15000) {
      const nav = performance.getEntriesByType('navigation')[0];
      done({
        error, ready: !!window.kiln, ticks, maxGap: Math.round(maxGap), t0: Math.round(t0), t1: Math.round(t),
        visibility: document.visibilityState, readyState: document.readyState,
        nav: nav ? { domInteractive: Math.round(nav.domInteractive), loadEventEnd: Math.round(nav.loadEventEnd) } : null,
        resources: performance.getEntriesByType('resource').map((r) => [r.name.split('?')[0].split('/').pop() || r.name, Math.round(r.startTime), Math.round(r.responseEnd)]),
        diag: window.__kilnDiag ?? null,
      });
    } else setTimeout(poll, 20);
  };
  poll();
})`;

interface Probe {
  init: number;
  canvas: { type: string; at: number; ms: number }[];
  gpu: { call: string; at: number; ms: number | null; ok: boolean | null }[];
  longtasks: { at: number; ms: number }[];
  rafAsked: number | null;
  firstRaf: number | null;
}

interface PollState {
  error: string; ready: boolean;
  ticks?: number; maxGap?: number; t0?: number; t1?: number; visibility?: string; readyState?: string;
  nav?: { domInteractive: number; loadEventEnd: number } | null;
  resources?: [string, number, number][];
  diag?: Probe | null;
}

/** What one openPlayer call measured: the harness's times are ms from its start, the page's ms from the page's own time origin. */
export interface StartDiag {
  ok: boolean;
  scene: string;
  query: string;
  /** Which openPlayer call of this process this was (1 = the first), and whether its browser was the caller's. */
  seq: number;
  borrowed: boolean;
  stages: { served?: number; launched?: number; opened?: number; polled?: number };
  total: number;
  page?: Readonly<OpenTimes>;
  poll?: PollState;
  loop?: { max: number; mean: number };
  requests?: Served[];
  /** The time openPlayer began, in performance.now() terms: request times are made relative to it. */
  began: number;
  /** How the browser closed before this call ended (in this process). */
  lastClose?: Closed;
  stderr?: string;
  /** A failure's message, first line. */
  error?: string;
  /** What the page's Network domain said (netTrace). */
  net?: NetTrace;
  /** The TCP connections the server accepted, in order (at most 100); on the shared server (`shared`), those it accepted during this start. */
  sockets?: Conn[];
  /** The server's port, and whether an earlier openPlayer server of this process had it; `shared`: the one server of mount, so the port is the same every time. */
  port?: number;
  portReused?: boolean;
  shared?: boolean;
}

/**
 * One request as the page's Network domain saw it, times in ms from the page's first Network
 * event: url (path only), when it was sent, its initiator (type:file), whether its extra info
 * came, its response (status, connection id, reused, remote port, `at`, and response.timing:
 * `req` the request time, the rest Chrome's offsets from it), data chunks, when it finished or
 * how it failed, served from cache, priority changes.
 */
export interface NetReq {
  url: string; sent: number; init: string; extra?: boolean;
  resp?: { status: number; conn: number; reused: boolean; port: number; at: number; timing?: Record<string, number> };
  data: number; done?: number; failed?: string; cache?: boolean; prio?: string;
}
/** `first`: ms after openPlayer began that the first Network event came (harness time); `dropped`: requests past the cap of 200. */
export interface NetTrace { first?: number; reqs: NetReq[]; dropped: number }

const round = (x: number): number => Math.round(x);
const tenth = (x: number): number => Math.round(x * 10) / 10;
// A page of the shared server (mount) is under /p/N/: the path is the one its scene serves.
const pathOf = (url: string): string => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.pathname.replace(/^\/p\/\d+(?=\/)/, '') : url.slice(0, 40); } catch { return url.slice(0, 40); } };

/** A recorder of a page's Network events (chrome.ts open `network`), bounded to 200 requests; `stop` ends the recording. */
export function netTrace(began: number): { trace: NetTrace; on: (method: string, params: any) => void; stop: () => void } {
  const trace: NetTrace = { reqs: [], dropped: 0 }, by = new Map<string, NetReq>();
  let t0: number | undefined, live = true;
  const ms = (ts: unknown): number => typeof ts === 'number' ? tenth(((ts - (t0 ??= ts)) * 1000)) : -1;
  const on = (method: string, p: any): void => {
    if (!live || !p) return;
    if (method === 'Network.requestWillBeSent') {
      if (t0 === undefined) trace.first = round(performance.now() - began);
      if (by.has(p.requestId)) return; // a redirect: the first request is kept
      if (trace.reqs.length >= 200) { trace.dropped++; return; }
      const i = p.initiator ?? {}, from = i.url ?? i.stack?.callFrames?.[0]?.url;
      const r: NetReq = { url: pathOf(String(p.request?.url ?? '')), sent: ms(p.timestamp), init: `${i.type ?? '?'}${from ? `:${pathOf(from).split('/').pop()}` : ''}`, data: 0 };
      by.set(p.requestId, r);
      trace.reqs.push(r);
      return;
    }
    const r = by.get(p.requestId);
    if (!r) return;
    if (method === 'Network.requestWillBeSentExtraInfo') r.extra = true;
    else if (method === 'Network.responseReceived') {
      const s = p.response ?? {}, t = s.timing;
      let timing: Record<string, number> | undefined;
      if (t) {
        timing = { req: ms(t.requestTime) };
        for (const k of ['proxyStart', 'proxyEnd', 'dnsStart', 'dnsEnd', 'connectStart', 'connectEnd', 'sslStart', 'sslEnd', 'sendStart', 'sendEnd', 'receiveHeadersEnd']) if (typeof t[k] === 'number' && t[k] >= 0) timing[k] = tenth(t[k]);
      }
      r.resp = { status: s.status, conn: s.connectionId, reused: !!s.connectionReused, port: s.remotePort, at: ms(p.timestamp), timing };
    } else if (method === 'Network.dataReceived') r.data++;
    else if (method === 'Network.loadingFinished') r.done = ms(p.timestamp);
    else if (method === 'Network.loadingFailed') { r.done = ms(p.timestamp); r.failed = `${p.errorText ?? 'failed'}${p.canceled ? ' canceled' : ''}${p.blockedReason ? ` blocked:${p.blockedReason}` : ''}`; }
    else if (method === 'Network.requestServedFromCache') r.cache = true;
    else if (method === 'Network.resourceChangedPriority') r.prio = `${p.newPriority}@${ms(p.timestamp)}`;
  };
  return { trace, on, stop: () => { live = false; } };
}

const ROOT = fileURLToPath(new URL('../', import.meta.url));
let graph: string[] | undefined;
/**
 * The modules the player page loads before its own code runs: web/player.ts and what it imports
 * statically, and so on (not `import type`, not import()), as paths under the engine folder.
 * Read from the files once per process.
 */
export function staticGraph(entry = 'web/player.ts', root = ROOT): string[] {
  if (graph && entry === 'web/player.ts' && root === ROOT) return graph;
  const seen = new Set<string>(), todo = [entry];
  while (todo.length) {
    const rel = todo.pop()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    let text: string;
    try { text = readFileSync(join(root, rel), 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/gm)) todo.push(posix.normalize(posix.join(posix.dirname(rel), m[1])));
  }
  const all = [...seen];
  if (entry === 'web/player.ts' && root === ROOT) graph = all;
  return all;
}

/** What the net trace says, in short, for the times line: requests sent, finished, failed, pending; distinct connections; responses on a reused one. */
function netSummary(n: NetTrace): { first?: number; sent: number; done: number; failed: number; pending: number; conns: number; reused: number; dropped: number } {
  const r = n.reqs;
  return {
    first: n.first, sent: r.length, done: r.filter((q) => q.done !== undefined && !q.failed).length, failed: r.filter((q) => q.failed).length,
    pending: r.filter((q) => q.done === undefined).length, conns: new Set(r.flatMap((q) => q.resp ? [q.resp.conn] : [])).size,
    reused: r.filter((q) => q.resp?.reused).length, dropped: n.dropped,
  };
}

const STEPS = ['created', 'attached', 'enabled', 'navigated', 'loaded'] as const;
/** The last step of `open` that was passed, or 'none'. */
const reached = (o: Readonly<OpenTimes>): string => [...STEPS].reverse().find((k) => o[k] >= 0) ?? 'none';

/**
 * The lines added under a failed start's message, each `player-start:` first, at most about
 * 3 KB: which stage took the time, what the page did meanwhile, and what the server sent.
 */
export function startReport(d: StartDiag): string {
  const s = d.stages, p = d.poll, g = p?.diag, lines: string[] = [];
  const at = (x?: number): string => x === undefined ? '-' : String(round(x));
  lines.push(`stages ms: served=${at(s.served)} launched=${at(s.launched)} opened=${at(s.opened)} polled=${at(s.polled)} total=${round(d.total)} seq=${d.seq}${d.borrowed ? ' borrowed' : ' own'} scene=${d.scene}${d.query ? ` query=${d.query}` : ''}`);
  if (d.page) lines.push(`open ms: ${Object.entries(d.page).map(([k, v]) => `${k}=${v}`).join(' ')} reached=${reached(d.page)}`);
  if (p?.ticks !== undefined) {
    lines.push(`poll: ticks=${p.ticks} maxGap=${p.maxGap} page t0=${p.t0} t1=${p.t1} visibility=${p.visibility} readyState=${p.readyState} kiln=${p.ready} domInteractive=${p.nav?.domInteractive ?? '-'} loadEventEnd=${p.nav?.loadEventEnd ?? '-'}`);
    const res = [...(p.resources ?? [])].sort((a, b) => a[2] - b[2]);
    lines.push(`resources (${res.length}, last 8 by end): ${res.slice(-8).map(([n, a, b]) => `${n.slice(0, 32)} ${a}-${b}`).join(', ') || 'none'}`);
  }
  if (g) {
    lines.push(`page: init=${g.init} rafAsked=${g.rafAsked ?? '-'} firstRaf=${g.firstRaf ?? '-'}`);
    lines.push(`canvas: ${g.canvas.slice(0, 8).map((c) => `${c.type}@${c.at}+${c.ms}`).join(' ') || 'none'}${g.canvas.length > 8 ? ` +${g.canvas.length - 8}` : ''}`);
    lines.push(`gpu: ${g.gpu.slice(0, 6).map((c) => `${c.call}@${c.at}+${c.ms ?? 'pending'} ${c.ok === null ? '' : c.ok ? 'ok' : 'fail'}`.trim()).join(', ') || 'none'}`);
    const long = g.longtasks.filter((t) => t.ms > 200);
    lines.push(`longtasks>200ms: ${long.slice(0, 8).map((t) => `${t.at}+${t.ms}`).join(' ') || 'none'} (all ${g.longtasks.length}, max ${Math.max(0, ...g.longtasks.map((t) => t.ms))})`);
  } else if (p) lines.push('page: no probe data (the init script did not run)');
  if (d.loop) lines.push(`node event loop delay ms: max=${d.loop.max} mean=${d.loop.mean}`);
  if (d.requests) {
    const r = d.requests, rel = (x: number): number => round(x - d.began);
    const slow = r.filter((q) => q.ended !== undefined).sort((a, b) => (b.ended! - b.received) - (a.ended! - a.received)).slice(0, 5);
    const open = r.filter((q) => q.ended === undefined);
    lines.push(`server: ${r.length} requests; slowest ${slow.map((q) => `${q.path.slice(0, 40)} ${rel(q.received)}+${round(q.ended! - q.received)} ${q.status}`).join(', ') || 'none'}`);
    if (open.length) lines.push(`server not ended: ${open.slice(0, 5).map((q) => `${q.path.slice(0, 40)} @${rel(q.received)}`).join(', ')}${open.length > 5 ? ` +${open.length - 5}` : ''}`);
  }
  if (d.net) lines.push(...netLines(d));
  if (d.sockets) {
    const rel = (x: number): number => round(x - d.began);
    lines.push(`sockets: ${d.sockets.length}${d.shared ? ' new' : ''}; ${d.sockets.slice(0, 10).map((c) => `:${c.port} @${rel(c.accepted)} req=${c.requests} bytes=${c.bytes} ${c.closed === undefined ? 'open' : `closed@${rel(c.closed)}`}`).join(', ') || 'none'}${d.sockets.length > 10 ? ` +${d.sockets.length - 10}` : ''}`);
  }
  if (d.port !== undefined) lines.push(`port: ${d.port} ${d.shared ? 'shared' : `reused=${d.portReused ? 'yes' : 'no'}`}`);
  lines.push(`previous browser close: ${d.lastClose ? `${d.lastClose.how} ${d.lastClose.ms}ms (Browser.close ${d.lastClose.answered ? 'answered' : 'failed'} at ${d.lastClose.asked}ms)` : 'none'}`);
  if (d.stderr) lines.push(`chrome stderr: ${d.stderr.slice(-500).replace(/\s*\n\s*/g, ' | ')}`);
  let text = lines.map((l) => `player-start: ${l}`).join('\n');
  if (text.length > 4000) text = `${text.slice(0, 3990)}…`;
  return text;
}

/** The net: lines of a failed start's report: what Chrome asked for and did not finish, the page's static modules it never asked for, and the connections. */
function netLines(d: StartDiag): string[] {
  const n = d.net!, s = netSummary(n), lines: string[] = [];
  const name = (u: string): string => u.replace(/^\/engine\//, '').slice(-36);
  const got = (q: NetReq): string => [q.extra && 'extra', q.cache && 'cache', q.resp && `resp ${q.resp.status} c${q.resp.conn}${q.resp.reused ? ' reused' : ''} @${q.resp.at}`, q.data && `data ${q.data}`, q.prio && `prio ${q.prio}`].filter(Boolean).join(' ') || 'nothing';
  lines.push(`net: first event @${s.first ?? '-'}ms; ${s.sent} requests, ${s.done} finished, ${s.failed} failed, ${s.pending} pending${s.dropped ? `, ${s.dropped} not kept` : ''}`);
  const pending = n.reqs.filter((q) => q.done === undefined || q.failed);
  if (pending.length) lines.push(`net not finished: ${pending.slice(0, 6).map((q) => `${name(q.url)} sent@${q.sent} by ${q.init} got ${got(q)}${q.failed ? ` FAILED ${q.failed}` : ''}`).join('; ')}${pending.length > 6 ? ` +${pending.length - 6}` : ''}`);
  const asked = new Set(n.reqs.map((q) => q.url)), served = new Set((d.requests ?? []).map((q) => q.path.split('?')[0]));
  const mods = staticGraph(), missing = mods.filter((m) => !asked.has(`/engine/${m}`));
  lines.push(`net graph: ${mods.length} static modules of web/player.ts; ${missing.length ? `never sent: ${missing.slice(0, 8).map((m) => `${m}${served.has(`/engine/${m}`) ? ' (server got it)' : ''}`).join(', ')}` : 'all sent'}`);
  const conns = new Map<number, { n: number; reused: number; port: number }>();
  for (const q of n.reqs) if (q.resp) { const c = conns.get(q.resp.conn) ?? { n: 0, reused: 0, port: q.resp.port }; c.n++; if (q.resp.reused) c.reused++; conns.set(q.resp.conn, c); }
  lines.push(`net conns: ${[...conns].slice(0, 10).map(([id, c]) => `c${id} x${c.n} (reused ${c.reused})`).join(', ') || 'none'}${conns.size > 10 ? ` +${conns.size - 10}` : ''}`);
  // Response timings of the last few answered requests: where Chrome's time went on each.
  const timed = n.reqs.filter((q) => q.resp?.timing).slice(-4);
  if (timed.length) lines.push(`net timing: ${timed.map((q) => `${name(q.url)} ${Object.entries(q.resp!.timing!).map(([k, v]) => `${k}=${v}`).join(' ')}`).join('; ')}`);
  return lines;
}

/** The KILN_PLAYER_TIMES line of one openPlayer call. */
export function startLine(d: StartDiag): string {
  const g = d.poll?.diag;
  return JSON.stringify({
    ok: d.ok, scene: d.scene, query: d.query, seq: d.seq, borrowed: d.borrowed, total: round(d.total), stages: d.stages, page: d.page,
    ticks: d.poll?.ticks, maxGap: d.poll?.maxGap, kilnReadyAt: d.ok ? d.stages.polled : undefined, pageReady: d.ok ? d.poll?.t1 : undefined,
    firstRaf: g?.firstRaf, canvas: g?.canvas.map((c) => [c.type, c.at, c.ms]), gpu: g?.gpu.map((c) => [c.call, c.at, c.ms, c.ok]),
    longtaskMax: g ? Math.max(0, ...g.longtasks.map((t) => t.ms)) : undefined, loopMax: d.loop?.max, lastClose: d.lastClose,
    reached: d.page ? reached(d.page) : undefined, error: d.error,
    net: d.net ? netSummary(d.net) : undefined, sockets: d.sockets?.length, port: d.port, portReused: d.portReused, shared: d.shared,
    neverSent: !d.ok && d.net ? staticGraph().filter((m) => !d.net!.reqs.some((q) => q.url === `/engine/${m}`)) : undefined,
  });
}

let starts = 0;

/**
 * Open the scene in the real player, in a headless browser, stopped at tick 0.
 * `window.kiln` is ready when this returns.
 *
 * Each call also measures its own start (it changes nothing the page does): a failure says
 * under its first line which stage was slow (startReport), and with `KILN_PLAYER_TIMES` set to
 * a file every call adds a line of its times to it (startLine), so that slow starts can be
 * seen beside the usual ones.
 */
export async function openPlayer(sceneFile: string, options: LookOptions = {}): Promise<Player> {
  const began = performance.now(), since = (): number => round(performance.now() - began);
  const requests: Served[] = [], sockets: Conn[] = [], net = netTrace(began);
  let starting = true;
  const diag: StartDiag = { ok: false, scene: basename(sceneFile), query: options.query ?? '', seq: ++starts, borrowed: !!options.browser, stages: {}, total: 0, began };
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const measured = (): StartDiag => {
    starting = false;
    loop.disable();
    net.stop();
    diag.total = since();
    diag.loop = { max: round(loop.max / 1e6), mean: round(loop.mean / 1e6) };
    return diag;
  };
  const record = (): void => {
    const to = process.env.KILN_PLAYER_TIMES;
    if (to) try { appendFileSync(to, `${startLine(diag)}\n`); } catch { /* a line not written loses only a measurement */ }
  };
  // Every page of this process is served by one server (mount), so a browser keeps its connections from one page to the next.
  let server: Awaited<ReturnType<typeof mount>>;
  try {
    server = await mount(sceneFile, options.inputFile, {
      watch: options.watch,
      onRequest: (r) => { if (requests.length < 500) requests.push(r); },
      onConnection: (c) => { if (starting && sockets.length < 100) sockets.push(c); },
    });
  } catch (e) {
    measured(); record();
    throw e;
  }
  diag.stages.served = since();
  diag.requests = requests;
  diag.sockets = sockets;
  diag.port = server.port;
  diag.shared = true;
  diag.lastClose = lastClose();
  let browser: Browser;
  try {
    browser = options.browser ?? await launch({ args: GPU_SWITCHES });
  } catch (e) {
    diag.error = (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);
    server.close(); measured(); record();
    throw e;
  }
  diag.stages.launched = since();
  let opened: { close(): Promise<void> } | undefined;
  // A borrowed browser stays open; its page goes only when the caller asks (closePage).
  const close = async (): Promise<void> => {
    if (!options.browser) await browser.close();
    else if (options.closePage) await opened?.close();
    server.close();
  };
  try {
    // Pictures come from a texture, so WebGPU is not asked to show anything unless the caller wants that.
    const url = `http://127.0.0.1:${server.port}${server.base}?paused${options.onscreen ? '' : '&offscreen'}${options.query ? `&${options.query}` : ''}`;
    // The open steps and the Network events are kept as they come, so an open that fails says how far it got.
    diag.page = { created: -1, attached: -1, enabled: -1, navigated: -1, loaded: -1 };
    diag.net = net.trace;
    // The page's own files come over the DevTools connection, so its start opens no TCP connection
    // (serve.ts answer). The browser asks the origin for /favicon.ico too: not found, here as there.
    const origin = `http://127.0.0.1:${server.port}`, base = `${origin}${server.base}`;
    const serve = { prefix: `${origin}/`, answer: async (u: string) => u.startsWith(base) ? server.answer(u.slice(base.length - 1))
      : u === `${origin}/favicon.ico` ? { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, body: Buffer.from('not found') } : undefined };
    const page = await browser.open(url, { width: options.width ?? 960, height: options.height ?? 600 }, { init: START_PROBE, network: net.on, opened: diag.page as OpenTimes, serve });
    opened = page;
    diag.stages.opened = since();
    const state = await page.eval<PollState>(POLL);
    diag.stages.polled = since();
    diag.poll = state;
    if (!state.ready) throw new Error(state.error || page.errors()[0] || 'the player did not start');
    diag.ok = true;
    measured();
    return { page, close };
  } catch (e) {
    // The message's first line is what it was; what was measured goes under it.
    measured();
    diag.stderr = browser.stderr?.();
    diag.error = (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300);
    if (e instanceof Error) e.message += `\n${startReport(diag)}`;
    await close();
    throw e;
  } finally {
    record();
  }
}

/**
 * Step the scene to a tick in the real player and take a picture of the game view.
 * This is how an agent sees what a person would see.
 */
export async function look(sceneFile: string, options: LookOptions = {}): Promise<Look> {
  if (MODEL.test(sceneFile)) {
    const m = await modelScene(sceneFile);
    try { return { ...await look(m.scene, options), notes: m.notes }; } finally { m.drop(); }
  }
  // The player page steps on past a load: (it is the page that opens the next scene), so the
  // tick is first run headless: a scene that ends sooner is drawn where it ends, and said so.
  let tick = options.tick ?? 0, ended: string | undefined;
  if (tick > 0 || options.inputFile) {
    const r = await (options.run ?? (await import('./commands.ts')).command)('run', { file: sceneFile, inputFile: options.inputFile, ticks: tick });
    if (r.code === 2) throw new Error(r.text.split('\n')[0]);
    const m = / tick=(\d+) .*load=(\S+)/.exec(r.text.trimEnd().split('\n').at(-1) ?? '');
    if (m && +m[1] < tick) { ended = `the scene ends at tick ${m[1]} (load ${m[2]}): drawn there, not at tick ${tick}`; tick = +m[1]; }
  }
  const player = await openPlayer(sceneFile, options);
  try {
    if (options.whole) await player.page.eval("document.body.classList.add('bare')");
    const shot = await player.page.eval<{ renderer: string; png: string; tick: number; hash: string }>(
      `(async () => { const hash = kiln.runTo(${tick}); const s = await kiln.shot(); return { ...s, tick: kiln.world.tick, hash }; })()`);
    const png = Buffer.from(shot.png.slice(shot.png.indexOf(',') + 1), 'base64');
    return { png, picture: decodePng(png), renderer: shot.renderer, tick: shot.tick, hash: shot.hash, errors: player.page.errors(), ...(ended ? { ended } : {}) };
  } finally {
    await player.close();
  }
}

/** A 3D scene that is lit by lamps more than by its day: the WebGL2 view, which a browser without WebGPU gets, draws no `light`
 * at all, so what a picture drawn with WebGPU shows is near black there. A figure is told apart at 0.8 (a #FFE020 face is 91 of 255). */
export function lampLit(scene: string): string | undefined {
  if (!/^ {2}eye\s/m.test(scene) || !/^ {2}light(\s|$)/m.test(scene)) return undefined;
  const day = +(/^ {2}sky\b.*\slight=([\d.]+)/m.exec(scene)?.[1] ?? 1);
  return day < 0.8 ? `a browser without WebGPU draws no 'light', so its player sees this by sky light=${day} alone, near black: sky light=0.8 or more is safe, with lamps on top` : undefined;
}

/** A few lines saying what a picture shows, for a reader who has not opened it. */
export function describe(sceneFile: string, seen: Look): string {
  const s = summarize(seen.picture);
  const lines = [`ok look ${basename(sceneFile)} tick=${seen.tick} hash=${seen.hash} renderer=${seen.renderer} size=${seen.picture.width}x${seen.picture.height}`];
  lines.push(s.box
    ? `drawn ${(s.drawn * 100).toFixed(1)}% of the frame, ${s.colors} colors, inside x=${s.box.x0}..${s.box.x1} y=${s.box.y0}..${s.box.y1}`
    : 'W K401 the frame is one flat color: nothing was drawn (hint: check the camera or eye, and that entities have pos and box)');
  const lit = seen.renderer === 'webgpu' && sceneFile.endsWith('.kiln') && existsSync(sceneFile) ? lampLit(readFileSync(sceneFile, 'utf8')) : undefined;
  if (lit) lines.push(`note: ${lit}`);
  for (const note of seen.notes ?? []) lines.push(`W K315 ${basename(sceneFile)}: ${note}`);
  if (seen.ended) lines.push(`W K403 ${seen.ended}`);
  for (const error of seen.errors.slice(0, 5)) lines.push(`W K402 page error: ${error.split('\n')[0]}`);
  return lines.join('\n') + '\n';
}

/** The `look` command: save the picture and say in a few lines what is in it. */
export async function lookCommand(sceneFile: string, out: string | undefined, options: LookOptions): Promise<{ text: string; code: number }> {
  let seen: Look;
  try {
    seen = await look(sceneFile, options);
  } catch (e) {
    return { text: `E K400 look failed: ${(e as Error).message.split('\n')[0]}\n`, code: 2 };
  }
  const file = resolve(out ?? `${basename(sceneFile).replace(/\.(kiln|gltf|glb)$/i, '')}.png`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, seen.png);
  return { text: `${describe(sceneFile, seen)}image ${out ?? basename(file)} bytes=${seen.png.length}\n`, code: 0 };
}

/** The window `look` shows a game in when no size is asked for: as wide as most are, and as `playtest` has it. */
export const VIEW = '960x540';

/** A picture the MCP server has sent before, kept to send only what changed the next time. */
export interface Seen { picture: Picture; call: number; tick: number }

/** Image tokens of a picture as the model is billed for it, roughly: width x height / 750. */
export const imageTokens = (p: { width: number; height: number }): number => Math.round((p.width * p.height) / 750);

/**
 * The `look` of the MCP server, in steps of detail, so a picture costs what the question needs:
 *   detail=low (the default)   the frame at half size
 *   detail=full                the whole frame
 *   detail=x,y,w,h             that part of the full frame, at full size
 * With no detail given, a scene looked at before in this session sends only the part of the
 * frame that changed since, or no picture when nothing did. (detail=text, a picture in
 * characters, never opens a browser; the server answers it with run.)
 */
export async function lookAnswer(a: Record<string, unknown>, call: number, seen: Map<string, Seen>, run?: LookOptions['run']): Promise<{ text: string; code: number; image?: string }> {
  if (typeof a.file !== 'string' && typeof a.scene !== 'string') return { text: 'E K002 look needs file or scene\n', code: 2 };
  const detail = typeof a.detail === 'string' ? a.detail.trim() : undefined;
  const region = detail && /^\d+,\d+,\d+,\d+$/.test(detail) ? detail.split(',').map(Number) : undefined;
  if (detail !== undefined && !region && detail !== 'low' && detail !== 'full') return { text: `E K002 look detail must be text, low, full or x,y,w,h, not '${detail}'\n`, code: 2 };
  const wide = /^(\d+)x(\d+)$/.exec(String(a.size ?? VIEW))?.slice(1).map(Number);
  if (!wide || wide.some((n) => n < 16 || n > 4096)) return { text: `E K002 look size must be WxH, like ${VIEW}, not '${String(a.size)}'\n`, code: 2 };
  // Scene text is drawn from a file of its own, outside the game: a use or an image path in it finds nothing.
  const dir = typeof a.file === 'string' ? undefined : mkdtempSync(join(tmpdir(), 'kiln-look-'));
  // (A folder is the scene its game starts in, as for run.)
  let file = dir ? join(dir, 'scene.kiln') : a.file as string;
  if (!dir) try { file = sceneOf(file); } catch (e) { return { text: `E K001 ${(e as Error).message}\n`, code: 2 }; }
  // An input given as text is played the same way: from a file of its own.
  const inputDir = typeof a.input === 'string' && a.input_file === undefined ? mkdtempSync(join(tmpdir(), 'kiln-look-input-')) : undefined;
  try {
    if (dir) writeFileSync(file, a.scene as string);
    if (inputDir) writeFileSync(join(inputDir, 'input'), a.input as string);
    const shot = await look(file, { tick: a.ticks as number | undefined, inputFile: inputDir ? join(inputDir, 'input') : a.input_file as string | undefined, whole: true, run, width: wide[0], height: wide[1] });
    const frame = shot.picture, size = `${frame.width}x${frame.height}`;
    const at = dir ? undefined : `${resolve(file)}\0${String(a.input_file ?? '')}\0${inputDir ? String(a.input) : ''}\0${wide.join('x')}`;
    const before = at ? seen.get(at) : undefined;
    if (at) seen.set(at, { picture: frame, call, tick: shot.tick });
    let sent = frame, said: string;
    if (region) {
      const part = crop(frame, region[0], region[1], region[2], region[3]);
      if (!part) return { text: `${describe(file, shot)}E K002 look region ${detail} is outside the ${size} frame\n`, code: 2 };
      sent = part;
      said = `image: x=${region[0]} y=${region[1]} ${part.width}x${part.height} of the ${size} frame, full size`;
    } else if (detail === 'full') {
      said = `image: the whole ${size} frame`;
    } else if (detail === undefined && before) {
      const d = changedBox(before.picture, frame);
      const box = d?.box;
      if (d && !box) return { text: `${describe(file, shot)}image: none, the same picture as call #${before.call} (tick ${before.tick}); detail=low to have it\n`, code: 0 };
      if (d && box && box.w * box.h <= (frame.width * frame.height) / 2) {
        // At the scale of the frame sent before (half), unless it is too small to read at that size.
        const pad = 8, part = crop(frame, box.x - pad, box.y - pad, box.w + 2 * pad, box.h + 2 * pad)!;
        const tiny = part.width < 128 || part.height < 128;
        sent = tiny ? part : shrink(part, 2);
        said = `image: what changed since call #${before.call} (tick ${before.tick}) only: x=${Math.max(0, box.x - pad)} y=${Math.max(0, box.y - pad)} ${part.width}x${part.height}, ${tiny ? 'full' : 'half'} size (detail=low: whole frame)`;
      } else {
        sent = shrink(frame, 2);
        said = `image: half size ${sent.width}x${sent.height} (detail=full|x,y,w,h|text)`;
      }
    } else {
      sent = shrink(frame, 2);
      said = `image: half size ${sent.width}x${sent.height} (detail=full|x,y,w,h|text)`;
    }
    const png = sent === frame ? shot.png : encodePng(sent);
    return { text: `${describe(file, shot)}${said}, ~${imageTokens(sent)} tokens\n`, code: 0, image: png.toString('base64') };
  } catch (e) {
    return { text: `E K400 look failed: ${(e as Error).message.split('\n')[0]}\n`, code: 2 };
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
    if (inputDir) rmSync(inputDir, { recursive: true, force: true });
  }
}
