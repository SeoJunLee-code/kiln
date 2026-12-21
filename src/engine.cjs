// The browser src/chrome.ts drives when Kiln's own engine (Electron, in a bundle's engine/
// folder) stands in for Chrome. Electron speaks the DevTools protocol but cannot make a page
// for it (Target.createTarget answers "Not supported"), so chrome.ts asks for one here, over
// HTTP on 127.0.0.1 (--kiln-port): `/open?id=ID&w=W&h=H&show=0|1`, and `/quit`. (Not stdin: a
// Windows Electron saw it closed at once.) The window loads about:blank#kiln-ID, which chrome.ts
// finds among the targets and attaches to as it would to a Chrome tab. A page that is not shown
// renders offscreen: it draws and can be photographed without a display.
'use strict';
const { app, BrowserWindow } = require('electron');
const { createServer } = require('node:http');

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const profile = arg('user-data-dir');
if (profile) app.setPath('userData', profile);
// Pages stay open with no window shown; /quit, or the driver's end, ends the program.
app.on('window-all-closed', () => {});
// With no window to show (no --kiln-window), no Dock icon on macOS either.
if (!process.argv.includes('--kiln-window')) app.dock?.hide();

// The driver went away without asking to quit: nothing else will.
const parent = Number(arg('kiln-parent'));
if (parent) setInterval(() => { try { process.kill(parent, 0); } catch { app.exit(0); } }, 1000).unref();

app.whenReady().then(() => {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/open') {
      const show = url.searchParams.get('show') === '1';
      const win = new BrowserWindow({
        show, width: +url.searchParams.get('w'), height: +url.searchParams.get('h'), useContentSize: true, autoHideMenuBar: true,
        webPreferences: { offscreen: !show, backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      win.loadURL(`about:blank#kiln-${url.searchParams.get('id')}`);
      res.end('ok');
    } else if (url.pathname === '/quit') {
      res.end('ok', () => app.exit(0));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  server.listen(Number(arg('kiln-port')), '127.0.0.1');
});
