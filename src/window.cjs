// The window of a game packaged with its own browser engine (`kiln desktop --engine electron`).
// launcher.cjs serves the game as it does for an executable; inside Electron it calls this
// instead of looking for an installed Chrome or Edge, so the engine that draws is the one
// in the package. `--report FILE --hash TICK` runs the game to TICK in a hidden window,
// writes what the page says (state hash, cross-origin isolation, WebGPU) to FILE and quits:
// a packaged game has no console on Windows, so the answer goes to a file.
'use strict';
const { app, BrowserWindow } = require('electron');
const { statSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

/** Called before the app is ready: where the game keeps what it saves, and Linux's sandbox. */
exports.prepare = (profile) => {
  app.setPath('userData', profile);
  // A zip cannot keep chrome-sandbox setuid root, and Ubuntu 24.04 refuses the namespace
  // sandbox to programs it does not know. Without one of the two Electron stops at start, so
  // a package unzipped as is runs without it; the window shows only this game's own server.
  if (process.platform === 'linux') {
    let setuid = false;
    try { const s = statSync(join(dirname(process.execPath), 'chrome-sandbox')); setuid = s.uid === 0 && (s.mode & 0o4000) !== 0; } catch { /* none */ }
    if (!setuid) app.commandLine.appendSwitch('no-sandbox');
  }
};

const PROBE = `(async () => {
  const gpu = !!navigator.gpu;
  let adapter = null;
  if (gpu) try { const a = await navigator.gpu.requestAdapter(); adapter = a ? { fallback: !!a.isFallbackAdapter, vendor: a.info?.vendor ?? '', architecture: a.info?.architecture ?? '' } : null; } catch { /* none */ }
  return { isolated: crossOriginIsolated, sab: typeof SharedArrayBuffer === 'function', gpu, adapter, ua: navigator.userAgent };
})()`;

exports.open = async (url, info, args) => {
  await app.whenReady();
  const report = flag(args, '--report');
  const win = new BrowserWindow({
    width: info.width, height: info.height, title: info.title, show: !report, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  app.on('window-all-closed', () => app.quit());
  // Links out of the game open in the player's browser, not in this window.
  win.webContents.setWindowOpenHandler(({ url: to }) => { require('electron').shell.openExternal(to); return { action: 'deny' }; });
  await win.loadURL(url);
  if (!report) return;
  const tick = Number(flag(args, '--hash') ?? 0);
  const out = { engine: 'electron', electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, arch: process.arch };
  try {
    const until = Date.now() + 60000;
    while (!(await win.webContents.executeJavaScript('!!window.kiln'))) {
      if (Date.now() > until) throw new Error('the page did not start in 60 s');
      await new Promise((r) => setTimeout(r, 20));
    }
    // From the start of this process (Node's clock begins there).
    out.readyMs = Math.round(performance.now());
    Object.assign(out, await win.webContents.executeJavaScript(PROBE));
    out.hash = await win.webContents.executeJavaScript(`kiln.runTo(${tick})`);
    out.tick = await win.webContents.executeJavaScript('kiln.world.tick');
  } catch (e) { out.error = e.message; }
  writeFileSync(report, JSON.stringify(out) + '\n');
  app.quit();
};
