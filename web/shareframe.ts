// The frame a shared game runs in (web/share.ts makes it). It starts the ordinary player (web/player.ts) before there
// is a game: the engine is fetched and read while the person reads the page. The player's first question, config.json,
// is answered when the page hands over the game, which it does on Play and not before. From then on the player finds
// the game's files as it would in a built folder, and hears of a changed one as it does under `kiln play`.
// `kiln share --player` puts this file into frame.html as one classic script.
/** What a part of the engine is fetched as, before the player asks (src/share.ts makes the table). */
interface Need { modules: string[]; start?: string }

const here = document.currentScript as HTMLScriptElement;
/** To the page around this frame, which takes it as a stranger's word: the game could say it too. */
const tell = (kiln: string, more: object = {}): void => parent.postMessage({ kiln, ...more }, '*');

const run = (): void => {
  const dir = new URL('./', location.href);
  // The scripts in a link are a stranger's. They may run only where the page has no origin of its own (the sandbox
  // of web/share.ts): opened by itself this address would give them the site's storage, so it goes to that page.
  if (self.origin !== 'null') return location.replace(new URL(`./${location.search}${location.hash}`, dir).href);
  // And there they reach this folder and what came in the link, nothing else. Named by address, not 'self': a page
  // without an origin is not everywhere taken to be its own 'self'.
  const at = `${dir.origin}${dir.pathname}`, csp = document.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = [`default-src 'none'`, `script-src ${at} blob: 'unsafe-inline' 'wasm-unsafe-eval'`, `connect-src ${at} blob: data:`, `img-src ${at} blob: data:`,
    `font-src blob: data:`, `media-src blob: data:`, `style-src 'unsafe-inline'`, `form-action 'none'`, `base-uri 'none'`].join('; ');
  document.head.append(csp);

  // What this game will ask for beyond what every game does (the page names it after the #, web/share.ts `needs`), all
  // at once: asked for one after another, as the player comes to them, each costs a trip to the server.
  const needs: Record<string, Need> = JSON.parse(here.dataset.needs!);
  for (const name of location.hash.slice(1).split('.')) {
    if (!Object.hasOwn(needs, name)) continue;
    const { modules } = needs[name];
    for (const href of modules) {
      const l = document.createElement('link');
      l.rel = 'modulepreload';
      l.href = href;
      document.head.append(l);
    }
  }
  // A physics backend is readied before there is a game. One that fails says so when the game asks for it.
  const warm = (): void => {
    for (const name of location.hash.slice(1).split('.')) {
      if (name === 'rapier') void rapier();
      if (Object.hasOwn(needs, name) && needs[name].start) import(new URL(needs[name].start!, dir).href).catch(() => {});
    }
  };
  // A browser compiles a function of WebAssembly when it is first called, on the thread that calls it, and Rapier's step
  // is one function that takes it 65 ms on a desktop: on a phone the first tick stood still for a third of a second.
  // What one thread compiled the others that hold the same module have too, so a worker takes a few steps of a small
  // world of its own first, while this thread readies the picture. src/share.ts has Rapier's index ask for `kilnRapier`
  // and its package for `kilnWasm`. Without the worker everything is the same, only later.
  let glue: Promise<string> | undefined, wasm: Promise<WebAssembly.Module> | undefined;
  const RAPIER = 'engine/backends/rapier/rapier';
  (window as any).kilnRapier = (): Promise<string> => (glue ??= window.fetch(`${RAPIER}.mjs`).then((r) => r.text()).then((t) => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }))));
  (window as any).kilnWasm = (): Promise<WebAssembly.Module> => (wasm ??= WebAssembly.compileStreaming(window.fetch(`${RAPIER}.wasm`)));
  const rapier = async (): Promise<void> => {
    const module = (window as any).kilnWasm() as Promise<WebAssembly.Module>, code = `onmessage = async (e) => {
        globalThis.kilnWasm = () => e.data;
        const R = (await import('${await (window as any).kilnRapier()}')).default;
        await R.init();
        const w = new R.World({ x: 0, y: 30, z: 0 }), put = (d, c) => w.createCollider(c, w.createRigidBody(d));
        put(R.RigidBodyDesc.fixed().setTranslation(0, 2, 0), R.ColliderDesc.cuboid(9, 0.5, 9));
        for (let i = 0; i < 3; i++) put(R.RigidBodyDesc.dynamic().setTranslation(i * 0.4, 1 - i, 0), i ? R.ColliderDesc.cuboid(0.5, 0.5, 0.5) : R.ColliderDesc.ball(0.5));
        put(R.RigidBodyDesc.kinematicPositionBased().setTranslation(1, 1, 0), R.ColliderDesc.cuboid(0.5, 0.5, 0.5));
        for (let i = 0; i < 30; i++) w.step();
        close();
      };`;
    // Not a module worker: a page without an origin is refused one (Chrome 159).
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.postMessage(await module);
  };

  const files = new Map<string, Uint8Array>(), urls = new Map<string, string>();
  const TYPES: Record<string, string> = { js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', json: 'application/json', kiln: 'text/plain', txt: 'text/plain' };
  const typeOf = (name: string): string => TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
  const blob = (name: string, data: BlobPart): string => URL.createObjectURL(new Blob([data], { type: typeOf(name) }));
  /** The game file an address means, or null for any other address: `game/NAME`, or `v/N/game/NAME` as the player asks after a change. */
  const fileAt = (url: string): { name: string; turn: string } | null => {
    const full = new URL(url, location.href).href, m = full.startsWith(dir.href) ? /^(?:v\/(\d+)\/)?game\/([^?#]*)/.exec(full.slice(dir.href.length)) : null;
    return m && { name: decodeURIComponent(m[2]), turn: m[1] ?? '0' };
  };
  /** Where a game file really is; any other address as it was. A game file the link does not hold is an address nothing answers. */
  const real = (url: string): string => {
    const f = fileAt(url);
    if (!f) return url;
    if (!urls.has(f.name) && files.has(f.name)) urls.set(f.name, blob(f.name, files.get(f.name) as BlobPart));
    return urls.get(f.name) ?? 'data:,';
  };

  let start!: (cfg: object) => void;
  const config = new Promise<object>((ok) => { start = ok; });
  // What the page began to fetch before this frame was there (the WebAssembly of a backend), by its address, each taken once.
  const handed = new Map<string, Response>();
  // The three ways the player reads a game file by address, besides import().
  const ask = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url, location.href).href === new URL('config.json', dir).href) return Response.json(await config);
    const f = fileAt(url);
    if (!f) {
      const full = new URL(url, location.href).href, came = handed.get(full);
      handed.delete(full);
      return came ?? ask(input, init);
    }
    const data = files.get(f.name);
    return data ? new Response(data as BodyInit, { headers: { 'content-type': typeOf(f.name) } }) : new Response('', { status: 404 });
  };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v: string) { src.set!.call(this, real(String(v))); } });
  const Face = window.FontFace;
  window.FontFace = class extends Face {
    constructor(family: string, source: string | BufferSource, more?: FontFaceDescriptors) {
      super(family, typeof source === 'string' ? source.replace(/^url\((.*)\)$/, (_, u) => `url(${real(u)})`) : source, more);
    }
  };

  // import() of a game script: the player asks `kilnAt` for its address (src/share.ts writes that in). Every turn (the
  // start, then each change) has scripts of its own, so that what one keeps in a variable starts anew, as under `play`.
  // A script names another by the address that one has this turn. Of two that import each other one cannot be named so:
  // it is found through an import map, which a browser takes this late only since 2025 (Chrome 133, Safari 18.4).
  const turns = new Map<string, Map<string, string>>();
  const FROM = /((?:from|import)\s*\(?\s*)(['"])(?:\.\/|game\/)([^'"]+\.js)\2/g;
  const scripts = (turn: string): Map<string, string> => {
    const made = new Map<string, string>(), open = new Set<string>(), round: Record<string, string> = {};
    const make = (name: string): string => {
      if (made.has(name)) return made.get(name)!;
      if (open.has(name)) return (round[name] = `game/${turn}/${name}`);
      open.add(name);
      const text = new TextDecoder().decode(files.get(name)).replace(FROM, (all, before, q, n) => (files.has(n) ? `${before}${q}${make(n)}${q}` : all));
      made.set(name, blob(name, text));
      return made.get(name)!;
    };
    for (const name of files.keys()) if (name.endsWith('.js')) make(name);
    if (Object.keys(round).length) {
      const map = document.createElement('script');
      map.type = 'importmap';
      map.textContent = JSON.stringify({ imports: Object.fromEntries(Object.entries(round).map(([name, as]) => [as, made.get(name)])) });
      document.head.append(map);
    }
    return made;
  };
  (window as any).kilnAt = (url: string): string => {
    const f = fileAt(url);
    if (!f) return url;
    if (!turns.has(f.turn)) turns.set(f.turn, scripts(f.turn));
    return turns.get(f.turn)!.get(f.name) ?? url;
  };

  // The player listens for changed files as it does under `kiln play`; here they come from the page around the frame.
  let changes: { onmessage?: (e: { data: string }) => void } | undefined;
  window.EventSource = class { constructor() { changes = this as typeof changes; } } as unknown as typeof EventSource;
  // web/player.ts calls it with nothing once the game has started, with an error when it could not (web/index.html).
  const lost = (window as any).kilnLost;
  // A file of the player that did not arrive (web/index.html tells it from an error of the game by the same words): the
  // page makes this frame anew, once, where a page of its own would load again.
  (window as any).kilnLost = (e?: Error): void => {
    lost?.(e);
    if (!e) tell('running');
    else if (e instanceof TypeError && /fetch|dynamically imported|Load failed|Importing a module/.test(e.message)) tell('lost');
  };
  addEventListener('kiln reload', (e) => { const { error } = (e as CustomEvent).detail; tell('changed', { error }); });
  addEventListener('error', (e) => { if (e instanceof ErrorEvent) tell('stopped', { error: String(e.error?.message ?? e.message).split('\n')[0] }); });
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const m = e.data;
    if (m?.kiln === 'engine') {
      for (const [name, body] of m.files as [string, ReadableStream | ArrayBuffer][]) handed.set(new URL(name, dir).href, new Response(body, { headers: { 'content-type': 'application/wasm' } }));
      warm();
    }
    if (m?.kiln === 'game' || m?.kiln === 'change') for (const [name, data] of m.files as [string, Uint8Array][]) { files.set(name, data); urls.delete(name); }
    // The parts a link says its game does without (`on`) are not asked about: like a headless run, a shared game has
    // every part, so its states are the headless ones by the same road, also when a change makes it need another.
    if (m?.kiln === 'game') start({ scene: m.scene, input: false, built: true, watch: true, scenes: [...files.keys()].filter((f) => f.endsWith('.kiln')), panel: false });
    if (m?.kiln === 'change') changes?.onmessage?.({ data: JSON.stringify(m.files.map(([name]: [string]) => name)) });
    if (m?.kiln === 'restart') document.getElementById('restart')!.click();
  });

  const player = document.createElement('script');
  player.type = 'module';
  player.src = 'engine/web/player.js';
  document.body.append(player);
  tell('ready');
};
run();
