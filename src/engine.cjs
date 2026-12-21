// The browser src/chrome.ts drives when Kiln's own engine (Electron, in a bundle's engine/
// folder) stands in for Chrome. Electron speaks the DevTools protocol but cannot make a page
// for it (Target.createTarget answers "Not supported"), so chrome.ts asks for one here, on
// stdin: `open ID WIDTH HEIGHT SHOW`. The window loads about:blank#kiln-ID, which chrome.ts
// finds among the targets and attaches to as it would to a Chrome tab. A page that is not shown
// renders offscreen: it draws and can be photographed without a display.
'use strict';
const { app, BrowserWindow } = require('electron');

const profile = process.argv.find((a) => a.startsWith('--user-data-dir='));
if (profile) app.setPath('userData', profile.slice('--user-data-dir='.length));
// Pages stay open with no window shown; stdin ending ends the program.
app.on('window-all-closed', () => {});
// With no window to show (no --kiln-window), no Dock icon on macOS either.
if (!process.argv.includes('--kiln-window')) app.dock?.hide();

app.whenReady().then(() => {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      const [op, id, w, h, show] = buf.slice(0, i).trim().split(' ');
      if (op !== 'open') continue;
      const win = new BrowserWindow({
        show: show === '1', width: +w, height: +h, useContentSize: true, autoHideMenuBar: true,
        webPreferences: { offscreen: show !== '1', backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      win.loadURL(`about:blank#kiln-${id}`);
    }
  });
  // The driver went away without closing: nothing else will.
  process.stdin.on('end', () => app.exit(0));
});
