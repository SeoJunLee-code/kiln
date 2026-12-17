import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { sidecars } from './build.ts';
import { lastClose, launch } from './chrome.ts';
import type { Browser, Closed, OpenTimes, Page } from './chrome.ts';
import { changedBox, crop, decodePng, encodePng, shrink, summarize } from './png.ts';
import type { Picture } from './png.ts';
import { serve } from './serve.ts';
import type { Served } from './serve.ts';

// Switches that let a headless browser draw with a GPU or, without one, in software.
// Measured in spikes/RESULTS.md; the Vulkan switch breaks adapter lookup on Windows.
export const GPU_SWITCHES = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--enable-features=Vulkan'] : [])];

export interface LookOptions {
  /** Tick to stop at before the picture is taken (default 0). */
  tick?: number;
  inputFile?: string;
  width?: number;
  height?: number;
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
}

const round = (x: number): number => Math.round(x);

/**
 * The lines added under a failed start's message, each `player-start:` first, at most about
 * 3 KB: which stage took the time, what the page did meanwhile, and what the server sent.
 */
export function startReport(d: StartDiag): string {
  const s = d.stages, p = d.poll, g = p?.diag, lines: string[] = [];
  const at = (x?: number): string => x === undefined ? '-' : String(round(x));
  lines.push(`stages ms: served=${at(s.served)} launched=${at(s.launched)} opened=${at(s.opened)} polled=${at(s.polled)} total=${round(d.total)} seq=${d.seq}${d.borrowed ? ' borrowed' : ' own'} scene=${d.scene}${d.query ? ` query=${d.query}` : ''}`);
  if (d.page) lines.push(`open ms: ${Object.entries(d.page).map(([k, v]) => `${k}=${v}`).join(' ')}`);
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
  lines.push(`previous browser close: ${d.lastClose ? `${d.lastClose.how} ${d.lastClose.ms}ms (Browser.close ${d.lastClose.answered ? 'answered' : 'failed'} at ${d.lastClose.asked}ms)` : 'none'}`);
  if (d.stderr) lines.push(`chrome stderr: ${d.stderr.slice(-600).replace(/\s*\n\s*/g, ' | ')}`);
  let text = lines.map((l) => `player-start: ${l}`).join('\n');
  if (text.length > 3000) text = `${text.slice(0, 2990)}…`;
  return text;
}

/** The KILN_PLAYER_TIMES line of one openPlayer call. */
export function startLine(d: StartDiag): string {
  const g = d.poll?.diag;
  return JSON.stringify({
    ok: d.ok, scene: d.scene, query: d.query, seq: d.seq, borrowed: d.borrowed, total: round(d.total), stages: d.stages, page: d.page,
    ticks: d.poll?.ticks, maxGap: d.poll?.maxGap, kilnReadyAt: d.ok ? d.stages.polled : undefined, pageReady: d.ok ? d.poll?.t1 : undefined,
    firstRaf: g?.firstRaf, canvas: g?.canvas.map((c) => [c.type, c.at, c.ms]), gpu: g?.gpu.map((c) => [c.call, c.at, c.ms, c.ok]),
    longtaskMax: g ? Math.max(0, ...g.longtasks.map((t) => t.ms)) : undefined, loopMax: d.loop?.max, lastClose: d.lastClose,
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
  const requests: Served[] = [];
  const diag: StartDiag = { ok: false, scene: basename(sceneFile), query: options.query ?? '', seq: ++starts, borrowed: !!options.browser, stages: {}, total: 0, began };
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const measured = (): StartDiag => {
    loop.disable();
    diag.total = since();
    diag.loop = { max: round(loop.max / 1e6), mean: round(loop.mean / 1e6) };
    return diag;
  };
  const record = (): void => {
    const to = process.env.KILN_PLAYER_TIMES;
    if (to) try { appendFileSync(to, `${startLine(diag)}\n`); } catch { /* a line not written loses only a measurement */ }
  };
  let server: { port: number; close: () => void };
  try {
    server = await serve(sceneFile, options.inputFile, 0, undefined, { watch: options.watch, onRequest: (r) => { if (requests.length < 500) requests.push(r); } });
  } catch (e) {
    measured(); record();
    throw e;
  }
  diag.stages.served = since();
  diag.requests = requests;
  diag.lastClose = lastClose();
  let browser: Browser;
  try {
    browser = options.browser ?? await launch({ args: GPU_SWITCHES });
  } catch (e) {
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
    const url = `http://127.0.0.1:${server.port}/?paused${options.onscreen ? '' : '&offscreen'}${options.query ? `&${options.query}` : ''}`;
    const page = await browser.open(url, { width: options.width ?? 960, height: options.height ?? 600 }, { init: START_PROBE });
    opened = page;
    diag.stages.opened = since();
    diag.page = page.opened;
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
    const { command } = await import('./commands.ts');
    const r = await command('run', { file: sceneFile, inputFile: options.inputFile, ticks: tick });
    if (r.code === 2) throw new Error(r.text.split('\n')[0]);
    const m = / tick=(\d+) .*load=(\S+)/.exec(r.text.trimEnd().split('\n').at(-1) ?? '');
    if (m && +m[1] < tick) { ended = `the scene ends at tick ${m[1]} (load ${m[2]}): drawn there, not at tick ${tick}`; tick = +m[1]; }
  }
  const player = await openPlayer(sceneFile, options);
  try {
    const shot = await player.page.eval<{ renderer: string; png: string; tick: number; hash: string }>(
      `(async () => { const hash = kiln.runTo(${tick}); const s = await kiln.shot(); return { ...s, tick: kiln.world.tick, hash }; })()`);
    const png = Buffer.from(shot.png.slice(shot.png.indexOf(',') + 1), 'base64');
    return { png, picture: decodePng(png), renderer: shot.renderer, tick: shot.tick, hash: shot.hash, errors: player.page.errors(), ...(ended ? { ended } : {}) };
  } finally {
    await player.close();
  }
}

/** A few lines saying what a picture shows, for a reader who has not opened it. */
export function describe(sceneFile: string, seen: Look): string {
  const s = summarize(seen.picture);
  const lines = [`ok look ${basename(sceneFile)} tick=${seen.tick} hash=${seen.hash} renderer=${seen.renderer} size=${seen.picture.width}x${seen.picture.height}`];
  lines.push(s.box
    ? `drawn ${(s.drawn * 100).toFixed(1)}% of the frame, ${s.colors} colors, inside x=${s.box.x0}..${s.box.x1} y=${s.box.y0}..${s.box.y1}`
    : 'W K401 the frame is one flat color: nothing was drawn (hint: check the camera or eye, and that entities have pos and box)');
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
export async function lookAnswer(a: Record<string, unknown>, call: number, seen: Map<string, Seen>): Promise<{ text: string; code: number; image?: string }> {
  if (typeof a.file !== 'string' && typeof a.scene !== 'string') return { text: 'E K002 look needs file or scene\n', code: 2 };
  const detail = typeof a.detail === 'string' ? a.detail.trim() : undefined;
  const region = detail && /^\d+,\d+,\d+,\d+$/.test(detail) ? detail.split(',').map(Number) : undefined;
  if (detail !== undefined && !region && detail !== 'low' && detail !== 'full') return { text: `E K002 look detail must be text, low, full or x,y,w,h, not '${detail}'\n`, code: 2 };
  // Scene text is drawn from a file of its own, outside the game: a use or an image path in it finds nothing.
  const dir = typeof a.file === 'string' ? undefined : mkdtempSync(join(tmpdir(), 'kiln-look-'));
  const file = dir ? join(dir, 'scene.kiln') : a.file as string;
  // An input given as text is played the same way: from a file of its own.
  const inputDir = typeof a.input === 'string' && a.input_file === undefined ? mkdtempSync(join(tmpdir(), 'kiln-look-input-')) : undefined;
  try {
    if (dir) writeFileSync(file, a.scene as string);
    if (inputDir) writeFileSync(join(inputDir, 'input'), a.input as string);
    const shot = await look(file, { tick: a.ticks as number | undefined, inputFile: inputDir ? join(inputDir, 'input') : a.input_file as string | undefined });
    const frame = shot.picture, size = `${frame.width}x${frame.height}`;
    const at = dir ? undefined : `${resolve(file)}\0${String(a.input_file ?? '')}\0${inputDir ? String(a.input) : ''}`;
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
