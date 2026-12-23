import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundled } from './bundled.ts';

/**
 * A headless Chrome (or Edge) driven over the DevTools protocol, with no
 * dependency: the browser is one already installed on the machine, and the
 * protocol runs over Node's own WebSocket. In a bundle's engine edition (src/bundle.ts) the
 * browser can be Kiln's own Electron instead (src/engine.cjs makes its pages, asked over HTTP on 127.0.0.1).
 *
 * It exists so that what the player draws can be checked without a person
 * looking at it: load a page, run an expression in it, take a screenshot.
 */

const CANDIDATES: Record<string, string[]> = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  linux: [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge',
  ],
};

/** The browser to drive: `KILN_CHROME` if set, else a bundle's own engine, else the first well-known install found. */
export function findChrome(): string | undefined {
  const named = process.env.KILN_CHROME;
  if (named) return existsSync(named) ? named : undefined;
  const own = bundled()?.engine;
  if (own && existsSync(own)) return own;
  return (CANDIDATES[process.platform] ?? []).find((p) => existsSync(p));
}

export interface Page {
  /** Run an expression in the page. A promise is awaited; the value must be JSON-serializable. */
  eval<T = unknown>(expression: string): Promise<T>;
  /** The page as PNG bytes. */
  screenshot(): Promise<Buffer>;
  /** Console errors and uncaught exceptions seen so far. */
  errors(): string[];
  /** A DevTools protocol call on this page, for what the calls above do not cover. */
  send(method: string, params?: object): Promise<any>;
  /** Close this page (tab). The browser stays open. */
  close(): Promise<void>;
  /** Milliseconds from the start of `open` to each of its steps: for a page that is slow to start, which step was. */
  readonly opened: Readonly<OpenTimes>;
}

export interface OpenTimes { created: number; attached: number; enabled: number; navigated: number; loaded: number }

export interface OpenOptions {
  /** Given the browser's trace of this page as it comes (`Tracing.dataCollected`, `Tracing.tracingComplete`), once `send('Tracing.start')` has asked for one. */
  trace?: (method: string, params: any) => void;
  /** Script source run in each new document of the page before its own scripts (Page.addScriptToEvaluateOnNewDocument). */
  init?: string;
  /**
   * Handed every Network event of the page (Network.enable is sent before Page.navigate, so the
   * page's own document and scripts are seen): for a page that is slow to start, what was asked
   * for and what came back. Unset, the Network domain is not enabled.
   */
  network?: (method: string, params: any) => void;
  /** Filled in as `open` passes its steps (the page's `opened` once it returns), so a caller sees how far an open that failed got. */
  opened?: OpenTimes;
  /**
   * The page's GETs of URLs that start with `prefix` are answered by `answer` through the
   * DevTools connection (Fetch domain), not over TCP. Undefined from `answer`, a failed answer
   * or any other method goes to the network as usual. A fresh browser opened about six new
   * loopback connections for the player's modules, and on Windows about one start in 5,000 had
   * one of them fail (ERR_NO_BUFFER_SPACE; PR #236, #259).
   */
  serve?: { prefix: string; answer: (url: string) => Promise<{ status: number; headers: Record<string, string>; body: Buffer } | undefined> };
}

/**
 * How a browser's `close` ended: it exited by itself, or was killed after 3 s; `ms` in all, of
 * which `asked` waiting on Browser.close (`answered` false: it failed or timed out instead).
 */
export interface Closed { how: 'exit' | 'kill'; ms: number; asked: number; answered: boolean }
let lastClosed: Closed | undefined;
/** How the last browser this process closed ended, if one was. */
export const lastClose = (): Closed | undefined => lastClosed;

export interface Browser {
  /** `size: null` leaves the page at the size of its window (a browser with a window only). */
  open(url: string, size?: { width: number; height: number } | null, options?: OpenOptions): Promise<Page>;
  close(): Promise<void>;
  /** The end of what the browser printed to stderr (about the last 1500 characters). */
  stderr(): string;
  /** Set once `close` is done: how it ended. */
  readonly closed?: Closed;
  /** How long this browser took to start. */
  readonly started: Started;
}

export interface LaunchOptions {
  /** Extra command-line switches, e.g. the ones that pick a GPU backend. */
  args?: string[];
  /** Show a real window instead of running headless: frames then go to the display, as they do for a player. */
  window?: { width: number; height: number };
  /** Milliseconds to wait for the browser to start and for each protocol call. */
  timeout?: number;
  /**
   * Milliseconds to wait for the browser to start and take the connection: by default `timeout`,
   * but not under COLD_START.
   */
  start?: number;
}

/** Is this program Electron (a bundle's engine), which is driven through src/engine.cjs? */
export const isElectron = (exe: string): boolean => exe === bundled()?.engine || /(^|[\\/])electron(\.exe)?$/i.test(exe);

const ENGINE_MAIN = fileURLToPath(new URL('engine.cjs', import.meta.url));

/**
 * A page keeps running when another is opened after it, or its window is covered. Without these a browser holds
 * the page behind back, and on macOS with every core busy its process then got no time at all: a page that had just
 * drawn did not answer for 10 s, in 8 rounds of 8, and in none of 8 with these (macos-latest, 2026-12-22).
 */
export const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];

/**
 * The switches Electron is started with. Its pages draw offscreen, and on Linux with no window
 * asked for it needs no display at all (Ozone's headless platform). A zip cannot keep Linux's
 * chrome-sandbox setuid root, and without it Chromium stops before any page (src/package.ts
 * linuxStart): the pages here are the engine's own. engine.cjs takes its page requests over HTTP on
 * 127.0.0.1:`port` (stdin was closed at once in a Windows Electron, which then quit).
 */
export function electronArgs(exe: string, options: LaunchOptions, profile: string, port = 0): string[] {
  const linux = process.platform === 'linux';
  let setuid = false;
  try { const s = statSync(join(dirname(exe), 'chrome-sandbox')); setuid = (s.mode & 0o4000) !== 0 && s.uid === 0; } catch { /* none */ }
  return [
    ENGINE_MAIN, '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--kiln-port=${port}`, `--kiln-parent=${process.pid}`,
    '--force-device-scale-factor=1', '--force-color-profile=srgb', ...AWAKE, '--hide-scrollbars',
    ...(options.window ? ['--kiln-window'] : linux ? ['--ozone-platform=headless'] : []),
    ...(linux && !setuid ? ['--no-sandbox'] : []),
    ...(options.args ?? []),
  ];
}

/** The switches `launch` starts the browser with (exported for bench/chromestart.ts). */
export function launchArgs(options: LaunchOptions, profile: string): string[] {
  return [
    ...(options.window ? [`--window-size=${options.window.width},${options.window.height}`, '--window-position=0,0'] : ['--headless=new']),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--force-color-profile=srgb', ...AWAKE,
    // A page answered over DevTools (OpenOptions `serve`) has no address of its own, and Chrome kept it from
    // opening a socket to 127.0.0.1 (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS): the relay of a network game.
    // On macOS Chrome makes a copy of itself as it starts and removes it as it ends, and the copy's program is a second name
    // (hard link) of the one in /Applications. macOS checks a program's signature by a name it has, and when that was the copy's
    // and just gone it ended the browser that was starting: SIGKILL in 7 starts of 60 with a second name that came and went, in
    // none of 60 without (macos-latest, 2026-12-23). The copy is for a Chrome that is updated while it runs; these run briefly.
    '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,MacAppCodeSignClone',
    // A CI container has no user namespace for the sandbox; the pages opened here are the engine's own.
    ...(process.env.CI ? ['--no-sandbox'] : []),
    ...(options.args ?? []),
    'about:blank',
  ];
}

/**
 * The least time a start is given. The first start of a browser on a machine reads it from a
 * cold disk: on fresh GitHub runners (bench/chromestart.ts, PR #259) that took 4.0 to 20.6 s
 * with nothing else running, against 0.1 to 0.6 s for every start after it, and with the test
 * files starting side by side it went past the 30 s this used to be (CI, 2026-12-17). A start
 * is not a protocol call: the calls keep `timeout`.
 */
export const COLD_START = 120000;

/** How long the starts of this process took (ms from spawn): the first stderr byte, the DevTools line, the connection. */
export interface Started { firstByte: number; listening: number; connected: number }
const starts: Started[] = [];
/** The starts of this process so far, oldest first. */
export const launches = (): readonly Started[] => starts;

/** A browser that a signal ended before it was up. */
class Died extends Error {}

/**
 * Starts a browser. One that a signal ends before it is up is started once more, and that is said on stderr: macOS does it to a
 * Chrome that starts while another's copy of itself goes (`launchArgs`); ours make none, but a person's own Chrome does.
 * Nothing else is tried again: not a browser that exits with a code, is too slow, or is asked to stop (Ctrl-C reaches it too).
 */
export async function launch(options: LaunchOptions = {}): Promise<Browser> {
  try { return await startOne(options); } catch (e) {
    if (!(e instanceof Died)) throw e;
    process.stderr.write(`kiln: ${e.message}; started once more\n`);
    return startOne(options);
  }
}

/** On macOS, whether the browser's program has a second name now, that of a running Chrome's copy of itself (`launchArgs`): for a start that a signal ended. */
const copied = (exe: string): string => {
  if (process.platform !== 'darwin') return '';
  try { const n = statSync(exe).nlink; return ` (its program has ${n} name${n === 1 ? '' : 's: a copy that a running Chrome made of itself shares it'})`; } catch { return ' (its program is gone)'; }
};

async function startOne(options: LaunchOptions): Promise<Browser> {
  const exe = findChrome();
  if (!exe) throw new Error('no Chrome or Edge found; set KILN_CHROME to the browser executable');
  const timeout = options.timeout ?? 30000, start = options.start ?? Math.max(timeout, COLD_START);
  const profile = mkdtempSync(join(tmpdir(), 'kiln-chrome-'));
  const electron = isElectron(exe);
  // The port engine.cjs takes page requests on: a free one, found by taking it and letting it go.
  const enginePort = electron ? await new Promise<number>((ok, fail) => {
    const probe = createServer().once('error', fail).listen(0, '127.0.0.1', () => { const { port } = probe.address() as { port: number }; probe.close(() => ok(port)); });
  }) : 0;
  const child = spawn(exe, electron ? electronArgs(exe, options, profile, enginePort) : launchArgs(options, profile), { stdio: ['ignore', 'ignore', 'pipe'] });
  // What engine.cjs is asked (src/engine.cjs), retried while it is still starting.
  const ask = async (path: string): Promise<void> => {
    const until = performance.now() + timeout;
    for (;;) {
      try { const r = await fetch(`http://127.0.0.1:${enginePort}${path}`); if (r.ok) return; } catch { /* not listening yet */ }
      if (performance.now() > until || child.exitCode !== null) throw new Error(`the engine did not take ${path} (exit ${child.exitCode})`);
      await new Promise((ok) => setTimeout(ok, 20));
    }
  };

  // A browser that does not come up in time, or that cannot be reached, is stopped here. Left
  // running it kept this process alive for ever: its pipe and its handle hold the event loop,
  // and node --test waits for the file to exit (a CI job once sat six hours on it).
  const abandon = (e: unknown): never => {
    child.stderr.destroy();
    const clear = (): void => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder left behind is harmless */ } };
    if (child.exitCode === null && child.signalCode === null) child.once('exit', clear); else clear();
    child.kill();
    setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }, 3000).unref();
    child.unref();
    throw e;
  };

  // What the browser prints is kept only at its end: it is read on in the browser's lifetime (the
  // pipe must not fill), and before it was all kept, for as long as the browser ran.
  // For a start that fails: when the first byte came, and the start of what was printed with the
  // time each piece came (the end alone said only what Chrome was doing when the limit ran out).
  let seen = '', listening = false, head = '', firstByte = -1, listenedAt = -1;
  const spawned = performance.now();
  const started = (): string => `first stderr byte ${firstByte < 0 ? 'never' : `at ${firstByte}ms`}; start: ${head.slice(0, 1200)}${seen.length > 1000 ? ` … end: ${seen.slice(-300)}` : ''}`;
  const endpoint = await new Promise<string>((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(`browser did not start in ${start}ms (${started()})`)), start);
    child.stderr.on('data', (chunk: Buffer) => {
      const at = Math.round(performance.now() - spawned);
      if (firstByte < 0) firstByte = at;
      if (head.length < 1200) head += `[+${at}ms] ${chunk.toString('utf8')}`;
      seen += chunk.toString('utf8');
      if (seen.length > 8000) seen = seen.slice(-4000);
      if (listening) return;
      const found = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
      if (found) { listening = true; listenedAt = at; clearTimeout(timer); ok(found[1]); }
    });
    // Which signal: SIGTRAP, SIGABRT and SIGSEGV are the browser's own, SIGKILL is another's or the system's.
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      const said = `browser ${signal ? `ended by ${signal}` : `exited with ${code}`} ${Math.round(performance.now() - spawned)} ms after it was started${signal ? copied(exe) : ''}: ${seen.slice(-300) || 'it printed nothing'}`;
      fail(signal && !['SIGINT', 'SIGTERM', 'SIGHUP'].includes(signal) ? new Died(said) : new Error(said));
    });
  }).catch(abandon);

  // The handshake gets the same limit: a browser that printed its address and then stalls answered nothing before.
  // Electron can print its address a moment before it takes the connection (refused on a Windows
  // runner): for it the connection is tried again until the start limit, and a failure says what it printed.
  const deadline = performance.now() + start;
  let socket!: WebSocket;
  for (let tries = 1; ; tries++) {
    const s = new WebSocket(endpoint);
    const opened = await new Promise<boolean | 'late'>((ok) => {
      const timer = setTimeout(() => ok('late'), Math.max(0, deadline - performance.now()));
      s.addEventListener('open', () => { clearTimeout(timer); ok(true); }, { once: true });
      s.addEventListener('error', () => { clearTimeout(timer); ok(false); }, { once: true });
    });
    if (opened === true) { socket = s; break; }
    s.close();
    if (opened === 'late') abandon(new Error(`could not connect to the browser in ${start}ms`));
    if (!electron || performance.now() > deadline || child.exitCode !== null) abandon(new Error(`could not connect to the browser (${endpoint}, ${tries} tries, exit ${child.exitCode}; ${started()})`));
    await new Promise((ok) => setTimeout(ok, 100));
  }
  const startedAt: Started = { firstByte, listening: listenedAt, connected: Math.round(performance.now() - spawned) };
  starts.push(startedAt);
  // KILN_LAUNCH_TIMES=<file>: one JSON line per start, to see across a whole test run how long starts take.
  if (process.env.KILN_LAUNCH_TIMES) {
    try { appendFileSync(process.env.KILN_LAUNCH_TIMES, JSON.stringify({ ...startedAt, n: starts.length, pid: process.pid, file: process.argv[1] ?? '' }) + '\n'); } catch { /* a record that cannot be written is not a failed start */ }
  }

  let nextId = 1;
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void; session?: string; method: string; at: number }>();
  // When each page's `open` began, by its session: a call that does not answer says how old its page was.
  const born = new Map<string, number>();
  const listeners = new Set<(method: string, params: any, session: string | undefined) => void>();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id !== undefined) {
      const entry = waiting.get(message.id);
      if (!entry) return;
      waiting.delete(message.id);
      if (message.error) entry.fail(new Error(message.error.message));
      else entry.ok(message.result);
    } else {
      // Target.closeTarget answers before the page's session is gone, and a call that reaches the
      // session in between gets no reply at all: it used to wait out the whole limit (chromeload's
      // first test, 10 s more about one run in eight, most runs on a loaded machine). Calls still
      // waiting on a session that detaches fail now.
      if (message.method === 'Target.detachedFromTarget') {
        for (const [id, entry] of waiting) if (entry.session === message.params.sessionId) { waiting.delete(id); entry.fail(new Error('the page was closed')); }
      }
      for (const listener of listeners) listener(message.method, message.params, message.sessionId);
    }
  });

  // A browser that is gone answers nothing: what waits on it fails now, and so does what is asked after. Each call used to
  // wait out its whole limit, `Browser.close` too when the browser left before its answer (5 of 96 closes on a busy
  // machine, 30 s each, 2026-12-22).
  let gone = false;
  const left = (method: string): Error => new Error(`${method}: the browser is gone`);
  socket.addEventListener('close', () => {
    gone = true;
    for (const entry of waiting.values()) entry.fail(left(entry.method));
    waiting.clear();
  });

  const send = (method: string, params: object = {}, sessionId?: string): Promise<any> =>
    new Promise((ok, fail) => {
      if (gone) { fail(left(method)); return; }
      const id = nextId++;
      const timer = setTimeout(() => { waiting.delete(id); fail(new Error(`${method} did not answer in ${timeout}ms${unanswered(method, params, sessionId)}`)); }, timeout);
      waiting.set(id, {
        ok: (v) => { clearTimeout(timer); ok(v); },
        fail: (e) => { clearTimeout(timer); fail(e); },
        session: sessionId,
        method,
        at: performance.now(),
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  // What a call that did not answer was doing: the expression it ran, how old its page was, and
  // what else was waiting on the browser then (the timed-out call is already out of `waiting`).
  const unanswered = (method: string, params: any, sessionId?: string): string => {
    const now = performance.now(), said: string[] = [];
    if (method === 'Runtime.evaluate' && typeof params?.expression === 'string') said.push(`expression ${JSON.stringify(params.expression.replace(/\s+/g, ' ').trim().slice(0, 100))}`);
    const from = sessionId === undefined ? undefined : born.get(sessionId);
    if (from !== undefined) said.push(`page age ${Math.round(now - from)}ms`);
    const others = [...waiting.values()];
    said.push(`in flight: ${others.slice(0, 6).map((w) => `${w.method} ${Math.round(now - w.at)}ms`).join(', ') || 'nothing else'}${others.length > 6 ? ` +${others.length - 6}` : ''}`);
    return ` (${said.join('; ')})`;
  };

  // A paused request is answered from `serve`, or let go to the network. Either way it is let go:
  // a request left paused would hold its page for ever.
  const answerPaused = async (serve: NonNullable<OpenOptions['serve']>, params: any, sessionId: string): Promise<void> => {
    const { requestId, request } = params;
    let got: Awaited<ReturnType<typeof serve.answer>>;
    try { got = request.method === 'GET' && request.url.startsWith(serve.prefix) ? await serve.answer(request.url) : undefined; } catch { got = undefined; }
    try {
      if (got) {
        await send('Fetch.fulfillRequest', {
          requestId, responseCode: got.status, body: got.body.toString('base64'),
          responseHeaders: Object.entries(got.headers).map(([name, value]) => ({ name, value: String(value) })),
        }, sessionId);
      } else await send('Fetch.continueRequest', { requestId }, sessionId);
    } catch { /* the page or the browser went first */ }
  };

  // A page: Chrome makes one when asked; Electron is asked through engine.cjs, and the page found among the targets.
  let pages = 0;
  const createTarget = async (size: { width: number; height: number } | null): Promise<string> => {
    if (!electron) return (await send('Target.createTarget', { url: 'about:blank' })).targetId;
    const id = ++pages, at = size ?? options.window ?? { width: 800, height: 600 };
    await ask(`/open?id=${id}&w=${at.width}&h=${at.height}&show=${options.window ? 1 : 0}`);
    const until = performance.now() + timeout;
    for (;;) {
      const { targetInfos } = await send('Target.getTargets');
      const found = targetInfos.find((t: any) => t.type === 'page' && t.url.endsWith(`#kiln-${id}`));
      if (found) return found.targetId;
      if (performance.now() > until) throw new Error(`the engine made no page in ${timeout}ms`);
      await new Promise((ok) => setTimeout(ok, 10));
    }
  };

  let ended: Closed | undefined;
  return {
    get closed() { return ended; },
    started: startedAt,
    stderr: () => seen.slice(-1500),
    async open(url, size = { width: 800, height: 600 }, options = {}) {
      const began = performance.now(), opened: OpenTimes = Object.assign(options.opened ?? {} as OpenTimes, { created: -1, attached: -1, enabled: -1, navigated: -1, loaded: -1 });
      const at = (): number => Math.round(performance.now() - began);
      const targetId = await createTarget(size);
      opened.created = at();
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      opened.attached = at();
      born.set(sessionId, began);
      const errors: string[] = [];
      let loaded: () => void = () => {};
      const load = new Promise<void>((ok) => { loaded = ok; });
      const listener = (method: string, params: any, session: string | undefined): void => {
        if (session !== sessionId) return;
        if (method === 'Fetch.requestPaused' && options.serve) { void answerPaused(options.serve, params, sessionId); return; }
        if (method === 'Page.loadEventFired') loaded();
        if (options.network && method.startsWith('Network.')) options.network(method, params);
        if (options.trace && method.startsWith('Tracing.')) options.trace(method, params);
        if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text ?? 'exception');
        if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a: any) => a.value ?? a.description ?? '').join(' '));
      };
      listeners.add(listener);
      let closed = false;
      const closePage = async (): Promise<void> => {
        if (closed) return;
        closed = true;
        listeners.delete(listener);
        born.delete(sessionId);
        try { await send('Target.closeTarget', { targetId }); } catch { /* the browser is gone */ }
      };
      try {
        await send('Page.enable', {}, sessionId);
        await send('Runtime.enable', {}, sessionId);
        if (size) await send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false }, sessionId);
        if (options.init) await send('Page.addScriptToEvaluateOnNewDocument', { source: options.init }, sessionId);
        // Response bodies are not wanted: the buffers Chrome keeps for them are kept small.
        if (options.network) await send('Network.enable', { maxTotalBufferSize: 1 << 20, maxResourceBufferSize: 1 << 18 }, sessionId);
        if (options.serve) await send('Fetch.enable', { patterns: [{ urlPattern: `${options.serve.prefix}*`, requestStage: 'Request' }] }, sessionId);
        opened.enabled = at();
        await send('Page.navigate', { url }, sessionId);
        opened.navigated = at();
        // The load event is the one wait no protocol call bounds: on a busy machine it once
        // never came and a test sat for over ten minutes. It gets the same limit as a call.
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([load, new Promise<never>((_, fail) => {
          timer = setTimeout(() => fail(new Error(`${url} did not load in ${timeout}ms`)), timeout);
        })]).finally(() => clearTimeout(timer));
        opened.loaded = at();
      } catch (e) {
        await closePage();
        throw e;
      }
      // A closed page sends nothing: until its session detaches, Chrome would not answer.
      const call = (method: string, params: object = {}): Promise<any> =>
        closed ? Promise.reject(new Error(`${method}: the page was closed`)) : send(method, params, sessionId);
      return {
        close: closePage,
        async eval(expression) {
          const reply = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
          if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
          return reply.result.value;
        },
        async screenshot() {
          const { data } = await call('Page.captureScreenshot', { format: 'png' });
          return Buffer.from(data, 'base64');
        },
        errors: () => errors.slice(),
        send: call,
        opened,
      };
    },
    async close() {
      const began = performance.now();
      let how: Closed['how'] | undefined;
      let answered = true;
      // Electron does not answer Browser.close (it waited out the whole limit): engine.cjs is asked to quit.
      if (electron) await ask('/quit').catch(() => { answered = false; });
      else try { await send('Browser.close'); } catch { answered = false; /* already gone */ }
      const asked = Math.round(performance.now() - began);
      // The kill timer is cleared once the browser exits: left running it kept every command
      // that drew a picture alive about 3 s after its work (docs/EXP-JUDGESTAGES-2026-12-19.ko.md).
      await new Promise<void>((ok) => {
        if (child.exitCode !== null || child.signalCode !== null) { how = 'exit'; ok(); return; }
        // SIGKILL: a browser that is stopped takes no other signal, and its DevTools connection then kept this process alive.
        const kill = setTimeout(() => { how ??= 'kill'; child.kill('SIGKILL'); ok(); }, 3000);
        child.once('exit', () => { clearTimeout(kill); how ??= 'exit'; ok(); });
      });
      // Let go of it, as `abandon` does: one of its own processes can outlive it with the pipe it was given in hand, and
      // this process then stayed alive for as long as that one, with all its work done.
      child.stderr.destroy();
      child.unref();
      ended = lastClosed = { how: how ?? 'exit', ms: Math.round(performance.now() - began), asked, answered };
      // The browser can hold the profile open for a moment after it exits.
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder left behind is harmless */ }
    },
  };
}
