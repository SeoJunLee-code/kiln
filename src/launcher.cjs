// The program inside a desktop executable (`kiln desktop`). It holds a built game, serves
// it to this machine only, and opens it in a window of the installed Chrome or Edge, which
// draws it; closing the window ends the program. Without a Chromium browser it opens the
// default browser and serves until it is stopped.
// Run outside an executable as `node launcher.cjs DIR`, DIR holding the same files.
'use strict';
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, readFileSync } = require('node:fs');
const { createServer, get } = require('node:http');
const { homedir } = require('node:os');
const { join } = require('node:path');
const sea = require('node:sea');

// Inside Electron (`kiln desktop --engine electron`) the game is the folder beside this file,
// and the window is Electron's own (window.cjs).
const electron = !!process.versions.electron;
// A packaged Electron has no app path on its command line (process.defaultApp is unset); app.isPackaged
// goes by the program's name, which in a macOS package is still Electron.
const args = process.argv.slice(electron && !process.defaultApp ? 1 : 2);
const dir = electron ? join(__dirname, 'game') : sea.isSea() ? undefined : args.shift();
const asset = (name) => (dir === undefined ? Buffer.from(sea.getRawAsset(name)) : readFileSync(join(dir, name)));
const info = JSON.parse(asset('kiln-desktop.json').toString('utf8'));
const files = new Set([...info.files, 'kiln-desktop.json']);

const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', wav: 'audio/wav', mp3: 'audio/mpeg',
  ogg: 'audio/ogg', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
};

const server = createServer((req, res) => {
  // Only this machine, asking for this server by its own address: a web page elsewhere
  // that points a name of its own at 127.0.0.1 gets nothing.
  const port = server.address().port;
  const host = req.headers.host;
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html'; } catch { name = ''; }
  if ((host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) || req.method !== 'GET' || !files.has(name)) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }
  // Cross-origin isolated, so that the Box2D backend runs on its threads. credentialless rather than require-corp: a
  // picture a scene names on another site (W K312 at build), loaded as an image, still loads, sent without cookies,
  // where require-corp blocked every one whose site sends no Cross-Origin-Resource-Policy. (Sounds and models are
  // fetched with CORS, which either header lets through when that site allows it.) Chrome and Edge, the window here,
  // isolate with either; a browser that does not know credentialless is not isolated and runs Box2D's compat build.
  res.writeHead(200, { 'content-type': TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' });
  res.end(name === 'index.html' && moved && files.has('engine/src/stay.js') ? asset(name).toString('utf8').replace('</body>', () => `${notice()}</body>`) : asset(name));
});

// Another program holds this game's port, so it runs at an address where the browser has none of its saves.
let moved = false;
const MOVED = `Another program is using port ${info.port}, so your saved progress is not here and what you save now will not be found next time. Close that program and start the game again.`;
/** The same said in the window (a game has no console), on every page until it is clicked away; only in a game that saves
 * (its build then has src/stay.ts). */
const notice = () => `<div id="kiln-moved" style="position:fixed;left:0;right:0;top:0;z-index:99999;padding:8px 12px;background:#7a1f1f;color:#fff;font:14px/1.4 system-ui,sans-serif;cursor:pointer" onclick="try{sessionStorage.setItem('kiln-moved','seen')}catch{}this.remove()">${MOVED} (click to hide)</div><script>try{if(sessionStorage.getItem('kiln-moved'))document.getElementById('kiln-moved').remove()}catch{}</script>`;

const listen = (port) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(server.address().port); });
});

const fetchBytes = (url) => new Promise((resolve, reject) => {
  get(url, (res) => {
    const parts = [];
    res.on('data', (d) => parts.push(d));
    res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(parts)) : reject(new Error(`${res.statusCode} ${url}`))));
  }).on('error', reject).setTimeout(2000, function () { this.destroy(new Error(`no answer from ${url} in 2 s`)); });
});

/** Is the program on this port this same game, already running? */
const same = async (port) => {
  try { return JSON.parse((await fetchBytes(`http://127.0.0.1:${port}/kiln-desktop.json`)).toString('utf8')).title === info.title; } catch { return false; }
};

function browser() {
  const named = process.env.KILN_BROWSER;
  if (named !== undefined) return existsSync(named) ? named : undefined;
  const env = process.env;
  const known = {
    win32: [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
      .flatMap((root) => [join(root, 'Google/Chrome/Application/chrome.exe'), join(root, 'Microsoft/Edge/Application/msedge.exe')]),
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'],
  };
  return (known[process.platform] ?? []).find((p) => existsSync(p));
}

/** Where this game's window keeps what the game saves in the browser. */
function profile() {
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA ?? homedir()
    : process.platform === 'darwin' ? join(homedir(), 'Library/Application Support')
      : process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share');
  const at = join(base, 'kiln-games', info.title);
  mkdirSync(at, { recursive: true });
  return at;
}

async function selftest() {
  const port = await listen(0);
  for (const name of files) {
    const got = await fetchBytes(`http://127.0.0.1:${port}/${name.split('/').map(encodeURIComponent).join('/')}`);
    if (!got.equals(asset(name))) throw new Error(`served '${name}' differs`);
  }
  console.log(`ok selftest title=${info.title} files=${files.size} browser=${browser() ? 'found' : 'none'}`);
  server.close();
}

async function main() {
  if (args[0] === '--selftest') return selftest();
  if (electron) require('./window.cjs').prepare(join(profile(), 'electron'));
  // The same port every time, so what the game keeps in the browser is found again.
  let port;
  try { port = await listen(info.port); } catch {
    // (A program that takes the connection and says nothing is not this game: fetchBytes stops waiting.)
    if (await same(info.port)) { console.log(`${info.title} is already running`); if (electron) process.exit(0); return; }
    port = await listen(0);
    moved = true;
    console.error(MOVED);
  }
  const url = `http://127.0.0.1:${port}/`;
  if (electron) return require('./window.cjs').open(url, info, args);
  const found = browser();
  if (args[0] === '--serve' || !found) {
    console.log(`${info.title}: ${url} (stop with Ctrl+C)`);
    if (args[0] === '--serve') return;
    const open = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    spawn(open[0], open[1], { stdio: 'ignore' }).on('error', () => {});
    return;
  }
  const child = spawn(found, [`--app=${url}`, `--user-data-dir=${profile()}`, '--no-first-run', '--no-default-browser-check', '--disable-background-mode', `--window-size=${info.width},${info.height}`, ...args], { stdio: 'ignore' });
  child.on('error', (e) => { console.error(e.message); process.exit(1); });
  child.on('exit', () => process.exit(0));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
