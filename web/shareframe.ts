// The frame a shared game runs in (web/share.ts makes it): takes the game out of the link and gives it to the
// ordinary player (web/player.ts), which finds its files as it would in a built folder. `kiln share --player`
// puts web/link.ts before this file and both into one classic script: a browser may refuse an import map once any
// module has loaded, and the game's scripts need one.
import type { Packed } from './link.ts';
declare const unpack: (hash: string) => Promise<Packed>;

const here = document.currentScript as HTMLScriptElement;
const say = (text: string): void => { document.body.classList.remove('bare'); document.getElementById('error')!.textContent = text; };

const run = async (): Promise<void> => {
  const dir = new URL('./', location.href), game = new URL('game/', dir).href;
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

  const g = await unpack(location.hash);
  const TYPES: Record<string, string> = { js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', json: 'application/json', kiln: 'text/plain', txt: 'text/plain' };
  const urls = new Map<string, string>();
  for (const [name, bytes] of g.files) urls.set(name, URL.createObjectURL(new Blob([bytes as BlobPart], { type: TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream' })));
  /** Where a game file really is; any other address as it was. A game file the link does not hold is an address nothing answers. */
  const real = (url: string): string => {
    const full = new URL(url, location.href).href;
    if (!full.startsWith(game)) return url;
    return urls.get(decodeURIComponent(full.slice(game.length).replace(/[?#].*$/, ''))) ?? 'data:,';
  };

  // The three ways the player reads a game file by address, besides import().
  const ask = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url, location.href).href === new URL('config.json', dir).href) {
      return Response.json({ scene: g.scene, input: false, built: true, scenes: [...g.files.keys()].filter((f) => f.endsWith('.kiln')), ...g.flags, panel: false });
    }
    const to = real(url);
    return to === 'data:,' ? new Response('', { status: 404 }) : ask(to === url ? input : to, init);
  };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v: string) { src.set!.call(this, real(String(v))); } });
  const Face = window.FontFace;
  window.FontFace = class extends Face {
    constructor(family: string, source: string | BufferSource, more?: FontFaceDescriptors) {
      super(family, typeof source === 'string' ? source.replace(/^url\((.*)\)$/, (_, u) => `url(${real(u)})`) : source, more);
    }
  };
  // import() of a game script by its address, and a script's own import of another, which `kiln share` wrote as game/NAME.
  const imports: Record<string, string> = JSON.parse(here.dataset.imports!);
  for (const [name, url] of urls) if (name.endsWith('.js')) imports[game + name] = imports[`game/${name}`] = url;
  const map = document.createElement('script'), player = document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({ imports });
  player.type = 'module';
  player.src = 'engine/web/player.js';
  document.body.append(map, player);
};
run().catch((e) => say((e as Error).message));
