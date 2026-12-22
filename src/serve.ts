import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, watch, writeFileSync } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { basename, dirname, resolve, sep } from 'node:path';
import { ASSETS, SIDE, sidecars } from './build.ts';
import { attachRelay } from './relay.ts';
import { fileURLToPath } from 'node:url';

const TYPES: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2',
  gltf: 'model/gltf+json', glb: 'model/gltf-binary', bin: 'application/octet-stream',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', wasm: 'application/wasm',
};
/** One request to `serve`, as `onRequest` sees it: times are performance.now(); `status` -1 is a connection closed before the answer was sent. */
export interface Served { path: string; received: number; ended?: number; status?: number; /** The client's port: which connection it came on. */ port?: number }
/** One TCP connection to `serve`, as `onConnection` sees it: times are performance.now(); `bytes` is what the client sent on it so far. */
export interface Conn { port: number; accepted: number; requests: number; readonly bytes: number; closed?: number }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The game as it was: the folder of another scene file, or this game at a git revision. */
export function earlier(before: string, sceneFile: string): { scene: string; read: (rel: string) => Buffer | null } {
  if (/\.kiln$/.test(before) && existsSync(before)) {
    const dir = resolve(dirname(before));
    return { scene: basename(before), read: (rel) => { try { return readFileSync(resolve(dir, rel)); } catch { return null; } } };
  }
  const dir = resolve(dirname(sceneFile)), scene = basename(sceneFile);
  const read = (rel: string): Buffer | null => {
    try { return execFileSync('git', ['-C', dir, 'show', `${before}:./${rel}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 << 20 }); } catch { return null; }
  };
  // A revision is never an option of git.
  if (before.startsWith('-') || !read(scene)) throw new Error(`E K001 --before '${before}' is neither a scene file nor a git revision that has ${scene}`);
  return { scene, read };
}

/**
 * The engine as it was at the git revision `before`, when the game lives in the engine's own
 * repository: the files under src/ and web/ at that revision. Anything else (a scene file, a game
 * in a repository of its own, a file git does not hold such as a backend's package) is read
 * from the engine as it is.
 */
export function engineAt(before: string, sceneFile: string, root = ROOT): ((rel: string) => Buffer | null) | undefined {
  if (/\.kiln$/.test(before) && existsSync(before)) return undefined;
  const top = (dir: string): string | null => { try { return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  const repo = top(root);
  if (!repo || repo !== top(dirname(resolve(sceneFile)))) return undefined;
  const kept = new Map<string, Buffer | null>();
  return (rel) => {
    if (!/^(src|web)\//.test(rel) || rel.split(/[\\/]/).includes('..')) return null;
    if (!kept.has(rel)) {
      try { kept.set(rel, execFileSync('git', ['-C', root, 'show', `${before}:./${rel}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })); } catch { kept.set(rel, null); }
    }
    return kept.get(rel)!;
  };
}

/**
 * Serve the web player for one scene. There is no build step: engine and game
 * `.ts` files are type-stripped on request and loaded by the browser as modules.
 *   /            player page
 *   /engine/...  files under the kiln folder (src/, web/)
 *   /game/...    files next to the scene (the scene itself and its scripts)
 *   /input       the input script given with --input, if any
 *   POST /save   {scene, base, text}: the panel's changes written into a scene of the game
 *                (web/inspect.ts), if the file still holds `base`
 * With `watch` (`play`):
 *   /changes     an event stream: each event is the JSON list of game files changed since the
 *                last, and the page runs its recorded input again on them (web/player.ts)
 *   /v/N/game/.. the files of /game/, under a new path for each reload, so the browser imports
 *                a changed script and the scripts it imports afresh
 * With `before` (a scene file, or a git revision of this one):
 *   /compare     the two side by side (web/compare.html)
 *   /before/...  the same pages and files as above, for the game as it was; for a revision of a
 *                game inside the engine's repository, with the engine's src/ and web/ as they were
 *                (engineAt), so a change to the engine is compared as well as one to the game
 * `opts.engine` is the engine's folder (the one this file is in unless a test says otherwise).
 * `opts.onRequest` is handed each request as it comes, and the server fills in `ended` and
 * `status` when its answer is sent (or the connection closes first): a log of what was served
 * and when, for a page that is slow to start (openPlayer). `opts.onConnection` is handed each TCP
 * connection as it is accepted, and its requests and close are counted on it: whether a browser
 * that never asked for a file had a connection open. Unset, nothing is recorded.
 *
 * `files` in what it returns is for a page a program opens (src/chrome.ts `open`, `serve: files`):
 * the page's files then come over the DevTools connection, not over TCP (see `answer`).
 */
export function serve(sceneFile: string, inputFile: string | undefined, port: number, before?: string, opts: { watch?: boolean; engine?: string; onRequest?: (r: Served) => void; onConnection?: (c: Conn) => void } = {}): Promise<{ port: number; close: () => void; files: PageFiles }> {
  let at = -1;
  const site = sceneSite(sceneFile, inputFile, before, opts, () => at);
  const conns = opts.onConnection ? counted(opts.onConnection) : undefined;
  const server = createServer((req, res) => { conns?.request(req); site.handle(req, res, req.url ?? '/'); });
  conns?.attach(server);
  // Two tabs of this server can play together: web/netplay.ts joins here.
  const drop = attachRelay(server);
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => {
      at = (server.address() as import('node:net').AddressInfo).port;
      const origin = `http://127.0.0.1:${at}`;
      const files: PageFiles = { prefix: `${origin}/`, answer: (url) => { const path = url.slice(origin.length); return path.startsWith('/relay') ? Promise.resolve(undefined) : answer(site, path); } };
      ok({ port: at, files, close: () => { site.close(); drop(); server.close(); server.closeAllConnections(); } });
    });
  });
}

/** Each TCP connection a server accepts, handed to `told` with its requests and close counted on it (serve's `onConnection`). */
function counted(told: (c: Conn) => void): { attach: (server: Server) => void; request: (req: IncomingMessage) => void } {
  const conns = new WeakMap<import('node:net').Socket, Conn>();
  return {
    attach: (server) => server.on('connection', (socket) => {
      const c: Conn = { port: socket.remotePort ?? -1, accepted: performance.now(), requests: 0, get bytes() { return socket.bytesRead; } };
      conns.set(socket, c);
      socket.once('close', () => { c.closed = performance.now(); });
      told(c);
    }),
    request: (req) => { const c = conns.get(req.socket); if (c) c.requests++; },
  };
}

/**
 * The pages and files of one scene, as `serve` answers them (see there), for a server that
 * hands it each request: `path` is the request's path and query as this scene sees them (the
 * server's own prefix, if it has one, taken off). `port` is the server's, once it listens: a
 * save is taken only from a page of that server. `close` ends its event streams and stops
 * watching the folder.
 */
export function sceneSite(sceneFile: string, inputFile: string | undefined, before: string | undefined, opts: { watch?: boolean; engine?: string; onRequest?: (r: Served) => void }, port: () => number): { handle: (req: IncomingMessage, res: ServerResponse, path: string) => void; close: () => void } {
  const root = opts.engine ?? ROOT;
  const gameDir = resolve(dirname(sceneFile));
  const scenes = readdirSync(gameDir).filter((f) => f.endsWith('.kiln')).sort();
  const config = JSON.stringify({ scene: basename(sceneFile), input: !!inputFile, scenes, ...opts.watch && { watch: true } });

  const old = before === undefined ? undefined : earlier(before, sceneFile);
  const oldEngine = before === undefined ? undefined : engineAt(before, sceneFile, root);
  // A game asset is a file beside the scene, or one a model there names (see sidecars).
  const asset = (rel: string, read: (name: string) => Buffer | null): boolean => ASSETS.test(rel)
    || readdirSync(gameDir).some((f) => /\.(gltf|glb)$/i.test(f) && ASSETS.test(f) && sidecars(read(f)).files.includes(rel));
  const here = (name: string): Buffer | null => { try { return readFileSync(resolve(gameDir, name)); } catch { return null; } };
  const made = new Map<string, Buffer>();
  const send = (res: import('node:http').ServerResponse, status: number, type: string, body: string | Buffer): void => {
    res.writeHead(status, { 'content-type': /^(image\/(png|jpeg|webp|gif)|audio\/\w+|model\/gltf-binary|application\/(octet-stream|wasm))$/.test(type) ? type : `${type}; charset=utf-8`, 'cache-control': 'no-store' });
    res.end(body);
  };
  const file = (res: import('node:http').ServerResponse, base: string, rel: string): void => {
    const path = resolve(base, rel);
    if (path !== base && !path.startsWith(base + sep)) return send(res, 403, 'text/plain', 'outside the served folder');
    let data: Buffer;
    try { data = readFileSync(path); } catch { return send(res, 404, 'text/plain', `not found: ${rel}`); }
    typed(res, path, data);
  };
  const typed = (res: import('node:http').ServerResponse, path: string, data: Buffer): void => {
    if (path.endsWith('.ts')) {
      // A script that does not parse is an error where it is imported, not the end of the server.
      let js: string;
      try { js = stripTypeScriptTypes(data.toString('utf8')); } catch (e) {
        js = `throw new SyntaxError(${JSON.stringify(`E K122 script '${basename(path)}' failed to load: ${(e as Error).message.split('\n')[0]}`)});\n`;
      }
      return send(res, 200, 'text/javascript', js);
    }
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    send(res, 200, TYPES[ext] ?? 'text/plain', data);
  };

  // The panel's changes, written into the scene. Only this server's own page may do it: a page
  // of any other site could post here too, and the browser says whose page it is (Origin).
  // The page sends the text it read beside the new one, so a file changed since is not overwritten.
  const save = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): void => {
    const ours = [`http://localhost:${port()}`, `http://127.0.0.1:${port()}`];
    if (!ours.includes(String(req.headers.origin)) || !ours.includes(`http://${req.headers.host}`) || !/^application\/json/.test(String(req.headers['content-type']))) {
      return send(res, 403, 'text/plain', 'E K006 save: only the page this server opened may write a scene');
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => { body += c; if (body.length > 4 << 20) req.destroy(); });
    req.on('end', () => {
      let m: { scene?: unknown; base?: unknown; text?: unknown };
      try { m = JSON.parse(body); } catch { return send(res, 400, 'text/plain', 'E K006 save: not JSON'); }
      if (typeof m.scene !== 'string' || !scenes.includes(m.scene) || typeof m.base !== 'string' || typeof m.text !== 'string') {
        return send(res, 400, 'text/plain', `E K006 save: '${String(m.scene)}' is not a scene of this game, or base or text is missing`);
      }
      const file = resolve(gameDir, m.scene);
      if (here(m.scene)?.toString('utf8') !== m.base) return send(res, 409, 'text/plain', `E K006 save: ${m.scene} has changed since this page read it (hint: reload the page and make the change again)`);
      writeFileSync(file, m.text);
      send(res, 200, 'text/plain', `saved ${m.scene}`);
    });
  };

  // Pages told of changed game files. The folder is watched while one of them is open; a burst
  // of writes (an editor saves in steps) goes out as one event once it has been quiet 8 ms, or 60 ms
  // while a file is empty (cut before it is written). A write that comes later is an event of its own, unless the file's
  // bytes are those last told of: a system may give notice of one save twice, and the page would hold the new code against
  // itself and say that nothing changed.
  const pages = new Set<import('node:http').ServerResponse>(), changed = new Set<string>(), told = new Map<string, string>();
  let watcher: FSWatcher | undefined, quiet: ReturnType<typeof setTimeout> | undefined;
  const tell = (): void => {
    const names = [...changed].sort().filter((f) => {
      const b = here(f), now = b ? createHash('sha256').update(b).digest('hex') : 'gone';
      return told.get(f) !== now && !!told.set(f, now);
    });
    changed.clear();
    if (names.length) for (const p of pages) p.write(`data: ${JSON.stringify(names)}\n\n`);
  };
  const changes = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): void => {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
    res.write(': watching\n\n');
    pages.add(res);
    watcher ??= watch(gameDir, { recursive: true }, (_, name) => {
      const rel = name?.toString().split(sep).join('/');
      if (!rel || !asset(rel, here)) return;
      changed.add(rel);
      clearTimeout(quiet);
      quiet = setTimeout(tell, [...changed].some((f) => here(f)?.length === 0) ? 60 : 8);
    }).on('error', () => unwatch());
    req.on('close', () => { pages.delete(res); if (!pages.size) unwatch(); });
  };
  const unwatch = (): void => { watcher?.close(); watcher = undefined; clearTimeout(quiet); told.clear(); };

  const handle = (req: IncomingMessage, res: ServerResponse, url: string): void => {
    if (opts.onRequest) {
      const r: Served = { path: url, received: performance.now(), port: req.socket.remotePort };
      opts.onRequest(r);
      res.once('close', () => { r.ended = performance.now(); r.status = res.writableFinished ? res.statusCode : -1; });
    }
    let path = decodeURIComponent(new URL(url, 'http://x').pathname);
    if (req.method === 'POST') return path === '/save' ? save(req, res) : send(res, 404, 'text/plain', 'not found');
    if (opts.watch && path === '/changes') return changes(req, res);
    if (opts.watch) path = path.replace(/^\/v\/\d+(?=\/game\/)/, '');
    if (old && path === '/compare') return file(res, root, 'web/compare.html');
    if (old && path.startsWith('/before/')) {
      path = path.slice(7);
      if (path === '/config.json') return send(res, 200, 'application/json', JSON.stringify({ scene: old.scene, input: !!inputFile, scenes: [old.scene] }));
      if (path.startsWith('/game/')) {
        const rel = path.slice(6);
        if (rel.split(/[\\/]/).includes('..') || !asset(rel, old.read)) return send(res, 403, 'text/plain', 'not a game asset');
        const data = old.read(rel);
        return data ? typed(res, rel, data) : send(res, 404, 'text/plain', `not found: ${rel}`);
      }
      const was = oldEngine?.(path === '/' ? 'web/index.html' : path.startsWith('/engine/') ? path.slice(8) : '');
      if (was) return typed(res, path === '/' ? 'index.html' : path, was);
    }
    if (path === '/') return file(res, root, 'web/index.html');
    if (path === '/config.json') return send(res, 200, 'application/json', config);
    if (path === '/input' && inputFile) return file(res, dirname(resolve(inputFile)), basename(inputFile));
    if (path.startsWith('/engine/')) return file(res, root, path.slice(8));
    if (path.startsWith('/game/')) {
      // A model's levels of detail (`sky lod`) and compressed images (`sky vram`) are made from it when asked for, as
      // `build` writes them, and kept while it stays the same.
      const model = /^(.+\.(gltf|glb))\.(lod|bc|etc2)$/i.exec(path.slice(6));
      if (model && asset(model[1], here) && !model[1].split(/[\\/]/).includes('..')) {
        const bytes = here(model[1]);
        if (!bytes) return send(res, 404, 'text/plain', `not found: ${model[1]}`);
        const key = `${model[3]} ${createHash('sha256').update(bytes).digest('hex')}`;
        if (!made.has(key)) try { made.set(key, Buffer.from(SIDE[model[3].toLowerCase()](resolve(gameDir, model[1])))); } catch (e) { return send(res, 500, 'text/plain', `${model[3]} of ${model[1]}: ${(e as Error).message}`); }
        return send(res, 200, 'application/octet-stream', made.get(key)!);
      }
      // Same rule as `build`: only game assets, never dotfiles or stray files next to the scene.
      if (!asset(path.slice(6), here)) return send(res, 403, 'text/plain', 'not a game asset');
      return file(res, gameDir, path.slice(6));
    }
    send(res, 404, 'text/plain', 'not found');
  };
  // A page still listening for changes is told no more: its stream ends with the site.
  return { handle, close: () => { unwatch(); for (const p of pages) p.end(); pages.clear(); } };
}

/** A scene's pages on the server openPlayer's pages share (mount). */
type Site = ReturnType<typeof sceneSite>;
/** That server, started when first asked for; one per process. */
let shared: Promise<{ server: Server; port: number; sites: Map<number, Site>; told: Set<(c: Conn) => void>; drop: () => void }> | undefined;
let mounts = 0;

/**
 * The pages of one scene on a server shared by every caller in this process, under `base`
 * (/p/N/: the routes of `serve` below it; the relay at /relay). A browser that opens one page
 * after another keeps its connections to the one server, where a server of its own for each
 * page (serve) made it open new ones every time: thousands in a test run, which a Windows
 * machine can run out of. The server keeps idle connections a minute and never keeps the
 * process alive. `close` takes the scene off (its paths are then not found); the connections
 * stay, for the next. Each mount has a number of its own, never used again: the player keys
 * what it keeps in the origin's storage by its game's address (web/player.ts `kiln ${GAME}`,
 * GAME = /p/N/game/), so a page never finds what an earlier one kept. The relay is shared too.
 * `opts.onConnection` is handed every connection the server accepts while the mount is there,
 * whichever page it is for.
 */
export async function mount(sceneFile: string, inputFile: string | undefined, opts: { watch?: boolean; engine?: string; onRequest?: (r: Served) => void; onConnection?: (c: Conn) => void } = {}): Promise<{ port: number; base: string; close: () => void; answer: (path: string) => Promise<Answer | undefined> }> {
  const s = await (shared ??= startShared().catch((e) => { shared = undefined; throw e; }));
  const site = sceneSite(sceneFile, inputFile, undefined, opts, () => s.port), n = ++mounts, told = opts.onConnection;
  s.sites.set(n, site);
  if (told) s.told.add(told);
  let gone = false;
  return { port: s.port, base: `/p/${n}/`, answer: (path) => gone ? Promise.resolve(undefined) : answer(site, path), close: () => {
    if (gone) return;
    gone = true;
    s.sites.delete(n);
    if (told) s.told.delete(told);
    site.close();
  } };
}

/** What a site answered a GET with, in this process (mount's `answer`). */
export interface Answer { status: number; headers: Record<string, string>; body: Buffer }
/** A server's answers to a page's GETs of URLs under `prefix`, as src/chrome.ts `open` takes them (`serve`). */
export interface PageFiles { prefix: string; answer: (url: string) => Promise<Answer | undefined> }

/**
 * A GET of one of a mount's paths (below its base), answered by the site without a connection:
 * what the server would have sent for it. The browser driver hands the player's requests here
 * (src/chrome.ts `open` serve), so a page's start opens no TCP connection: on Windows a fresh
 * browser's six loopback connects failed, about one start in 5,000, with ERR_NO_BUFFER_SPACE
 * (PR #236, #259). The change stream is left to the server (undefined): it never ends.
 */
function answer(site: Site, path: string): Promise<Answer | undefined> {
  if (/^\/changes(\?|$)/.test(path)) return Promise.resolve(undefined);
  return new Promise((ok) => {
    let status = 200, headers: Record<string, string> = {}, closed: (() => void) | undefined;
    const res = {
      statusCode: 200, writableFinished: false,
      writeHead(code: number, h: Record<string, string>) { status = res.statusCode = code; headers = h; return res; },
      end(body?: string | Buffer) {
        res.writableFinished = true;
        ok({ status, headers, body: typeof body === 'string' ? Buffer.from(body, 'utf8') : body ?? Buffer.alloc(0) });
        closed?.();
      },
      // Only the change stream writes before its end, and it is not asked for here.
      write() { ok(undefined); return true; },
      once(event: string, f: () => void) { if (event === 'close') closed = f; return res; },
    };
    const req = { method: 'GET', headers: {}, socket: { remotePort: undefined } };
    try { site.handle(req as unknown as IncomingMessage, res as unknown as ServerResponse, path); } catch { ok(undefined); }
  });
}

/** Close the shared server of mount and every connection to it (a test's end); the next mount starts another. */
export async function closeShared(): Promise<void> {
  const was = shared;
  shared = undefined;
  const s = await was?.catch(() => undefined);
  if (!s) return;
  for (const site of s.sites.values()) site.close();
  s.sites.clear();
  s.drop();
  s.server.close();
  s.server.closeAllConnections();
}

function startShared(): Promise<{ server: Server; port: number; sites: Map<number, Site>; told: Set<(c: Conn) => void>; drop: () => void }> {
  const sites = new Map<number, Site>(), told = new Set<(c: Conn) => void>();
  const conns = counted((c) => { for (const f of told) f(c); });
  const server = createServer((req, res) => {
    conns.request(req);
    const m = /^\/p\/(\d+)(\/.*)$/s.exec(req.url ?? '/'), site = m && sites.get(Number(m[1]));
    if (!site) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      return void res.end('not found');
    }
    site.handle(req, res, m![2]);
  });
  // A browser's idle connections are kept for its next page, which may come a while later.
  server.keepAliveTimeout = 60_000;
  conns.attach(server);
  server.on('connection', (socket) => socket.unref());
  const drop = attachRelay(server);
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      server.unref();
      ok({ server, port: (server.address() as import('node:net').AddressInfo).port, sites, told, drop });
    });
  });
}
