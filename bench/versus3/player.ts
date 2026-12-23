// One way for all three to be played by a script: the game as its player gets it, real keys and mouse, a clock that moves only when
// told to (1/60 s a frame), and the screen's pixels. Nothing here or in checks.ts asks the game what it thinks: only what is on the screen.
//   web, kiln  a page served as a static host would (Kiln's is what `kiln build` makes), in headless Chrome. Before the page's own scripts
//              run, its timers, clocks and requestAnimationFrame are replaced by ones that go when a frame is asked for.
//   godot      `godot --path GAME --fixed-fps 60` under xvfb, with an autoload added to a copy, which waits at the start of a frame until
//              the next one is asked for.
// What a player's machine does by itself is done here for all three, or none would be held to it: a key that is held repeats, the clock says
// another time at each start, what is being loaded gets the real time it needs, and whatever a game reads the time from goes with the frames.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { createServer as tcp, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { type Browser, type Page, launch } from '../../src/chrome.ts';
import { startScene } from '../../src/gamemap.ts';
import { decodePng, type Picture } from '../../src/png.ts';

export const WAYS = ['web', 'godot', 'kiln'] as const;
export type Way = typeof WAYS[number];
export const WIDTH = 960, HEIGHT = 540;

/** Name: DOM key, DOM code, virtual key code, Godot's name when it is another. */
const KEYS: Record<string, [string, string, number, string?]> = {
  Space: [' ', 'Space', 32], Enter: ['Enter', 'Enter', 13], Escape: ['Escape', 'Escape', 27], P: ['p', 'KeyP', 80],
  Left: ['ArrowLeft', 'ArrowLeft', 37], Up: ['ArrowUp', 'ArrowUp', 38], Right: ['ArrowRight', 'ArrowRight', 39], Down: ['ArrowDown', 'ArrowDown', 40],
};

export interface Play {
  /** Let `n` frames of 1/60 s pass. */
  step(n: number): Promise<void>;
  shot(): Promise<Picture>;
  /** `again`: the repeat of a key that is held down. */
  key(name: string, down: boolean, again?: boolean): Promise<void>;
  /** The pointer goes there; `down` presses or lets go of the left button. */
  mouse(x: number, y: number, down?: boolean): Promise<void>;
  /** What went wrong while it ran, in the platform's words. */
  errors(): string[];
  close(): Promise<void>;
}
/** A game made ready. Opened with the same `home`, it finds what it kept there the last time. Several can be open at once. */
export interface Installed { open(home: string): Promise<Play>; close(): Promise<void> }
export interface Tools { godot?: string; /** The Kiln that builds the page: a command and its first arguments. */ kiln?: string[] }

/** WebGL in software. No WebGPU: without a GPU its canvas stays empty on a screenshot (2026-12-22, headless and under xvfb), so a Kiln game in 3D is seen as on a browser that has none. */
const GL = ['--enable-unsafe-swiftshader', /* Grey edges on letters, as in Godot: coloured ones would be read as colours. */ '--disable-lcd-text'];

const wait = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/** `rate`: pictures a second of the screen the page thinks it is on. */
const clock = (rate: number): string => `(() => {
  let now = 0, id = 1, frames = new Map(), timers = new Map();
  // A frame is a hair longer than it should be: a game that counts time up to its next step would, at 1/60 s sharp, take one or two or none by rounding alone.
  const FRAME = 1000 / ${rate} + 1e-6, Real = Date, base = Real.now(), later0 = setTimeout.bind(window), real = performance.now.bind(performance), channel = new MessageChannel(), waiting = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  const breath = () => new Promise((ok) => { waiting.push(ok); channel.port2.postMessage(0); });
  // Loading goes by real time, however fast the frames go: while something is on its way the next frame waits for it, two seconds at most.
  let busy = 0;
  const way = (o, ...names) => { for (const n of names) { const f = o?.[n]; if (typeof f !== 'function') continue; o[n] = function (...a) { const r = f.apply(this, a); if (r && typeof r.then === 'function') { let on = true; busy++; const off = () => { if (on) { on = false; busy--; } }; r.then(off, off); later0(off, 5000); } return r; }; } };
  way(window, 'fetch', 'createImageBitmap'); way(Response.prototype, 'arrayBuffer', 'json', 'text', 'blob'); way(WebAssembly, 'compile', 'instantiate', 'compileStreaming', 'instantiateStreaming');
  way(HTMLImageElement.prototype, 'decode'); way(window.BaseAudioContext?.prototype, 'decodeAudioData'); way(window.FontFace?.prototype, 'load');
  const settle = async () => { await breath(); for (const until = real() + 2000; busy && real() < until;) { await new Promise((ok) => later0(ok, 1)); await breath(); } };
  // What style sheets and element.animate() move goes by the browser's clock: it is stopped and set to the frames' time.
  const moved = new Map();
  const animate = () => { for (const a of document.getAnimations()) { if (!moved.has(a)) { if (a.playState === 'paused') continue; a.pause(); moved.set(a, 0); } const t = moved.get(a) + FRAME * (a.playbackRate || 1), end = a.effect?.getComputedTiming().endTime ?? 0; if (t < end) { moved.set(a, t); a.currentTime = t; } else { moved.delete(a); a.finish(); } } };
  // On the way to another page: the frames stop here, and go on there.
  addEventListener('beforeunload', () => { busy++; });
  Performance.prototype.now = () => now; Object.defineProperty(Event.prototype, 'timeStamp', { get: () => now });
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(base + now); } static now() { return base + now; } };
  window.requestAnimationFrame = (f) => { frames.set(++id, f); return id; };
  window.cancelAnimationFrame = (n) => { frames.delete(n); };
  const later = (every) => (f, ms = 0, ...a) => { ms = Math.max(every ? 4 : 0, Number(ms) || 0); timers.set(++id, { f: typeof f === 'function' ? f : new Function(f), at: now + ms, every: every ? ms : 0, a }); return id; };
  window.setTimeout = later(false); window.setInterval = later(true);
  window.clearTimeout = window.clearInterval = (n) => { timers.delete(n); };
  const safe = (f, ...a) => { try { f(...a); } catch (e) { reportError(e); } };
  window.__frames = async (n) => {
    for (let i = 0; i < n; i++) {
      const end = now + FRAME;
      for (let guard = 0; guard < 1000; guard++) {
        let next, at = end;
        for (const [k, t] of timers) if (t.at <= at && (next === undefined || t.at < at)) { next = k; at = t.at; }
        if (next === undefined) break;
        const t = timers.get(next);
        now = Math.max(now, t.at);
        if (t.every) t.at += t.every; else timers.delete(next);
        safe(t.f, ...t.a);
        await null;
      }
      now = end;
      const due = frames; frames = new Map();
      for (const f of due.values()) safe(f, now);
      animate();
      await settle();
    }
  };
})()`;

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.css': 'text/css', '.woff2': 'font/woff2' };

/** What Chrome says when a page went away under a question. */
const GONE = /navigated or closed|Not attached to an active page|context (was destroyed|with specified id)|__frames is not defined/;
interface Home { url: string; server: ReturnType<typeof http>; browser: Browser; /** When the page last asked for a file. */ asked: number }
async function pageInstalled(dir: string, rate: number, drop: () => void): Promise<Installed> {
  // A home is a browser and an origin of its own: what a page keeps (localStorage and the rest) is kept there, and no page waits behind another to be painted.
  const root = resolve(dir), homes = new Map<string, Home>(), serve = (home: { asked: number }): ReturnType<typeof http> => http((req, res) => {
    home.asked = performance.now();
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]), file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  const homeOf = async (home: string): Promise<Home> => {
    if (!homes.has(home)) {
      const browser = await launch({ timeout: 60000, args: [...GL, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])] }), at = { asked: 0 }, server = serve(at);
      await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
      homes.set(home, Object.assign(at, { server, browser, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/` }));
    }
    return homes.get(home)!;
  };
  return {
    async open(home) {
      const at = await homeOf(home), { url, browser } = at, page: Page = await browser.open(url, { width: WIDTH, height: HEIGHT }, { init: clock(rate) });
      let held = false;
      const shot = async (): Promise<Picture> => decodePng(await page.screenshot());
      // It loads in real time: files, WebAssembly. A frame now and then lets it go on; it is there once the screen shows more than one colour.
      const loaded = async (): Promise<void> => {
        for (const until = Date.now() + 30000; Date.now() < until;) {
          try { await page.eval('window.__here = 1, __frames(1).then(() => 0)'); await wait(25); if (Date.now() > until - 29500 && !plain(await shot())) return; } catch (e) { if (!GONE.test((e as Error).message)) throw e; await wait(25); }
        }
      };
      // A game may go from its title to another page: what was asked of the old one is asked of the new one, once that is there.
      const steady = async <T>(ask: () => Promise<T>): Promise<T> => {
        for (let n = 0; ; n++) try { if (!await page.eval('window.__here')) await loaded(); return await ask(); } catch (e) { if (n > 4 || !GONE.test((e as Error).message)) throw e; await wait(50); }
      };
      const send = (method: string, params: object): Promise<void> => steady(async () => { await page.send(method, params); });
      const play: Play = {
        step: (n) => steady(async () => {
          const from = performance.now(); await page.eval(`__frames(${n}).then(() => 0)`);
          // A module or a picture it asked for meanwhile is waited for too: until nothing more is asked for 60 ms.
          for (const until = performance.now() + 3000; at.asked > from && performance.now() - at.asked < 60 && performance.now() < until;) await wait(10);
        }),
        shot: () => steady(shot),
        key: async (name, down, again) => { const [key, code, vk] = KEYS[name], text = down && key.length === 1 ? key : down && name === 'Enter' ? '\r' : undefined; await send('Input.dispatchKeyEvent', { type: !down ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}), ...(again ? { autoRepeat: true } : {}) }); },
        mouse: async (x, y, down) => {
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, ...(held ? { button: 'left', buttons: 1 } : {}) });
          if (down !== undefined) { await send('Input.dispatchMouseEvent', { type: down ? 'mousePressed' : 'mouseReleased', x, y, button: 'left', buttons: down ? 1 : 0, clickCount: 1 }); held = down; }
        },
        errors: () => page.errors(),
        close: () => page.close(),
      };
      await loaded();
      await play.step(10);
      return play;
    },
    async close() { for (const h of homes.values()) { await h.browser.close(); h.server.close(); } drop(); },
  };
}

/** One colour from edge to edge: nothing is drawn yet. */
export function plain(p: Picture): boolean {
  for (let i = 4; i < p.rgba.length; i += 4) if (Math.abs(p.rgba[i] - p.rgba[0]) + Math.abs(p.rgba[i + 1] - p.rgba[1]) + Math.abs(p.rgba[i + 2] - p.rgba[2]) > 24) return false;
  return true;
}

const AUTOLOAD = `# Added by bench/versus3/player.ts to a copy of the project; not part of the game.
extends Node
var peer := StreamPeerTCP.new()
var left := 0
var held := false
var last := Vector2.ZERO
var rate := int(OS.get_environment("VERSUS3_RATE"))
var began := Time.get_ticks_usec()
var frames := 0
# The game's Time.get_ticks_msec() and _usec() are written over with these: the engine's own go by the real clock, whatever --fixed-fps says.
func msec() -> int:
	return usec() / 1000
func usec() -> int:
	return began + frames * 1000000 / rate
func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -1000000
	peer.connect_to_host("127.0.0.1", int(OS.get_environment("VERSUS3_PORT")))
	while peer.get_status() == StreamPeerTCP.STATUS_CONNECTING:
		peer.poll()
		OS.delay_msec(1)
	peer.set_no_delay(true)
func _process(_delta: float) -> void:
	frames += 1
	if left > 0:
		left -= 1
	while left == 0:
		var line := ""
		while true:
			var r := peer.get_data(1)
			if r[0] != OK:
				get_tree().quit()
				return
			if r[1][0] == 10:
				break
			line += char(r[1][0])
		var c: Array = JSON.parse_string(line)
		match c[0]:
			"step":
				left = int(c[1])
				peer.put_data(PackedByteArray([1]))
			"shot":
				var i := get_viewport().get_texture().get_image()
				i.convert(Image.FORMAT_RGBA8)
				peer.put_32(i.get_width())
				peer.put_32(i.get_height())
				peer.put_data(i.get_data())
			"key":
				var e := InputEventKey.new()
				e.keycode = OS.find_keycode_from_string(c[1])
				e.physical_keycode = e.keycode
				e.pressed = c[2]
				e.echo = c[3]
				Input.parse_input_event(e)
				Input.flush_buffered_events()
			"mouse":
				# In pixels of the window, whatever size the game gave it.
				var p := Vector2(c[1], c[2]) * Vector2(get_window().size) / Vector2(960, 540)
				var m := InputEventMouseMotion.new()
				m.position = p
				m.global_position = p
				m.relative = p - last
				if held:
					m.button_mask = MOUSE_BUTTON_MASK_LEFT
				last = p
				Input.parse_input_event(m)
				if c[3] != null:
					var b := InputEventMouseButton.new()
					b.button_index = MOUSE_BUTTON_LEFT
					b.position = p
					b.global_position = p
					b.pressed = c[3]
					held = c[3]
					if held:
						b.button_mask = MOUSE_BUTTON_MASK_LEFT
					Input.parse_input_event(b)
				Input.flush_buffered_events()
`;

function godotInstalled(game: string, godot: string, rate: number): Installed {
  const dir = mkdtempSync(join(tmpdir(), 'versus3-godot-')), copy = join(dir, 'game'), project = join(copy, 'project.godot');
  const drop = (): void => rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  try {
    cpSync(game, copy, { recursive: true });
    if (!existsSync(project)) throw new Error('no project.godot in the game folder');
    for (const f of readdirSync(copy, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.gd')) { const at = join(copy, f), was = readFileSync(at, 'utf8'), now = was.replace(/\bTime\.get_ticks_([mu]sec)\(\)/g, 'Versus3Player.$1()'); if (now !== was) writeFileSync(at, now); }
    writeFileSync(join(copy, 'versus3_player.gd'), AUTOLOAD);
    const text = readFileSync(project, 'utf8'), line = 'Versus3Player="*res://versus3_player.gd"';
    writeFileSync(project, /^\[autoload\]/m.test(text) ? text.replace(/^\[autoload\]\s*$/m, `[autoload]\n\n${line}`) : `${text}\n[autoload]\n\n${line}\n`);
    spawnSync(godot, ['--headless', '--path', copy, '--import'], { stdio: 'ignore', timeout: 180000 });
  } catch (e) { drop(); throw e; }
  return {
    async open(home) {
      let socket: Socket | undefined, child: ChildProcess | undefined, server: Server | undefined, said = '', have = Buffer.alloc(0), want: { n: number; ok: (b: Buffer) => void; fail: (e: Error) => void } | undefined, dead: Error | undefined;
      const feed = (): void => { if (want && have.length >= want.n) { const w = want; want = undefined; const b = have.subarray(0, w.n); have = have.subarray(w.n); w.ok(b); } };
      const die = (why: string): void => { dead ??= new Error(why); if (want) { want.fail(dead); want = undefined; } };
      const read = (n: number): Promise<Buffer> => new Promise((ok, fail) => { if (dead) { fail(dead); return; } const t = setTimeout(() => fail(new Error('the game stopped answering')), 60000); want = { n, ok: (b) => { clearTimeout(t); ok(b); }, fail: (e) => { clearTimeout(t); fail(e); } }; feed(); });
      const say = (c: unknown[]): void => { socket!.write(`${JSON.stringify(c)}\n`); };
      const connected = new Promise<void>((ok, fail) => {
        const t = setTimeout(() => fail(new Error(`Godot did not start the game: ${said.slice(-400)}`)), 60000);
        server = tcp((s) => { clearTimeout(t); socket = s; s.setNoDelay(true); s.on('data', (d: Buffer) => { have = have.length ? Buffer.concat([have, d]) : d; feed(); }); s.on('close', () => die('the game ended')); s.on('error', () => die('the game ended')); ok(); });
        server.listen(0, '127.0.0.1', () => {
          const args = ['--path', copy, '--fixed-fps', String(rate), '--disable-vsync', '--audio-driver', 'Dummy', '--resolution', `${WIDTH}x${HEIGHT}`], linux = process.platform === 'linux';
          child = spawn(linux ? 'xvfb-run' : godot, linux ? ['-a', '-s', `-screen 0 ${WIDTH}x${HEIGHT}x24`, godot, ...args] : args, { stdio: ['ignore', 'pipe', 'pipe'], detached: linux, env: { ...process.env, VERSUS3_RATE: String(rate), VERSUS3_PORT: String((server!.address() as { port: number }).port), XDG_DATA_HOME: join(dir, 'homes', home, 'data'), XDG_CONFIG_HOME: join(dir, 'homes', home, 'config') } });
          for (const s of [child.stdout!, child.stderr!]) s.on('data', (d: Buffer) => { said += d; });
          child.on('close', () => { die('the game ended'); clearTimeout(t); fail(new Error(`Godot ended before the game was there: ${said.slice(-400)}`)); });
        });
      });
      const close = async (): Promise<void> => {
        const gone = child && child.exitCode === null && child.signalCode === null ? new Promise<void>((ok) => child!.once('close', () => ok())) : undefined;
        socket?.end(); server?.close();
        // The group, not only xvfb-run: a game that never ends its frame would stay.
        if (gone) { const kill = setTimeout(() => { try { process.kill(process.platform === 'linux' ? -child!.pid! : child!.pid!, 'SIGKILL'); } catch { /* gone */ } }, 3000); await gone; clearTimeout(kill); }
      };
      try { await connected; } catch (e) { await close(); throw e; }
      const play: Play = {
        step: async (n) => { if (n > 0) { say(['step', n]); await read(1); } },
        shot: async () => { say(['shot']); const head = await read(8), width = head.readInt32LE(0), height = head.readInt32LE(4); return { width, height, rgba: new Uint8Array(await read(width * height * 4)) }; },
        key: async (name, down, again) => say(['key', KEYS[name][3] ?? name, down, !!again]),
        mouse: async (x, y, down) => say(['mouse', x, y, down ?? null]),
        errors: () => said.split('\n').filter((l) => /SCRIPT ERROR|^\s*ERROR/.test(l) && !/vulkan|display server|VK_|audio|RID.*leaked|resources still in use/i.test(l)).map((l) => l.trim()),
        close,
      };
      await play.step(20);
      return play;
    },
    async close() { drop(); },
  };
}

/** A held key says so again after half a second and then thirty times a second, as every desktop does; the last one pressed does. In steps of ten frames at most, so that a slow picture is no lost connection. */
function likeAPlayer(it: Installed, rate: number): Installed {
  return {
    close: () => it.close(),
    async open(home) {
      const play = await it.open(home), k = rate / 60;
      let key: string | undefined, next = 0;
      return {
        ...play,
        key: async (name, down) => { await play.key(name, down); if (down) { key = name; next = 30; } else if (key === name) key = undefined; },
        step: async (n) => {
          while (n > 0) {
            if (key && !next) { await play.key(key, true, true); next = 2; }
            const go = Math.min(n, 10, key ? next : 10);
            await play.step(go * k); n -= go; if (key) next -= go;
          }
        },
      };
    },
  };
}

/** What is wrong with this machine, not with a game: never counted against one. */
export class NoTool extends Error {}
/** Make a game ready to be played as its player would get it. Throws, in words, when it cannot be. `rate`: pictures a second of the player's screen; a `step` is 1/60 s all the same. */
export async function install(way: Way, game: string, tools: Tools = {}, rate = 60): Promise<Installed> { return likeAPlayer(await ready(way, game, tools, rate), rate); }
async function ready(way: Way, game: string, tools: Tools, rate: number): Promise<Installed> {
  if (way === 'godot') {
    const godot = tools.godot ?? process.env.GODOT ?? 'godot';
    if (spawnSync(godot, ['--version'], { timeout: 60000 }).status !== 0) throw new NoTool(`${godot} does not start: node bench/versus3/run.ts setup`);
    return godotInstalled(game, godot, rate);
  }
  if (way === 'web') { if (!existsSync(join(game, 'index.html'))) throw new Error('no index.html in the game folder'); return pageInstalled(game, rate, () => {}); }
  // A game of one file (src/page) is built from its folder.
  const scene = existsSync(join(game, 'game.js')) ? '.' : startScene(game).scene;
  if (!scene) throw new Error(startScene(game).error ?? 'no scene to start with');
  const out = mkdtempSync(join(tmpdir(), 'versus3-kiln-')), kiln = tools.kiln ?? [process.execPath, resolve(import.meta.dirname, '../../src/cli.ts')];
  mkdirSync(out, { recursive: true });
  const b = spawnSync(kiln[0], [...kiln.slice(1), 'build', join(game, scene), '--out', out], { encoding: 'utf8', timeout: 180000 });
  if (b.status !== 0) { rmSync(out, { recursive: true, force: true }); throw new Error(`kiln build: ${(b.stdout + b.stderr).trim().slice(-400)}`); }
  return pageInstalled(out, rate, () => rmSync(out, { recursive: true, force: true }));
}
