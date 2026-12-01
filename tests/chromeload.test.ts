// The browser driver's own waits. A page whose load event never comes used to hold `open`
// forever (a test once sat for over ten minutes on a busy machine); now it fails in the
// driver's time limit like any protocol call, and its tab is closed. A browser that does not
// start in its limit is stopped, so the process that asked for it can still end. Without
// Chrome or Edge on the machine this is skipped.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { findChrome, launch } from '../src/chrome.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';

test('chrome: a page that never finishes loading fails in the time limit; a closed page answers nothing', { skip }, async () => {
  // The response is begun and never ended, so the page's load event never fires.
  const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.write('<p>still loading'); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as { port: number }).port;
  // Starting the browser gets its own, longer limit: a busy CI machine has taken most of 10 s.
  const browser = await launch({ timeout: 10000, start: 60000 });
  try {
    await assert.rejects(browser.open(`http://127.0.0.1:${port}/`), /did not load in 10000ms/);
    const page = await browser.open('data:text/html,<p>ready</p>');
    assert.equal(await page.eval('document.body.textContent'), 'ready');
    await page.close();
    await assert.rejects(page.eval('1'));
    await page.close();
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
});

test('chrome: a browser that does not start in its limit is stopped, and the process that asked can end', { skip }, async () => {
  // Another process, because what is checked is that it exits by itself. Before, the browser it
  // had started went on running, and so did it: node --test waited on such a file for six hours.
  const driver = new URL('../src/chrome.ts', import.meta.url).href;
  const script = `import { launch } from ${JSON.stringify(driver)};
await launch({ timeout: 1, start: 1 }).then(() => console.log('started'), (e) => console.log(e.message.split(':')[0]));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'], detached: process.platform !== 'win32' });
  let out = '';
  child.stdout.on('data', (c: Buffer) => { out += c.toString(); });
  const exited = await new Promise<boolean>((ok) => {
    const timer = setTimeout(() => ok(false), 30000);
    child.once('exit', () => { clearTimeout(timer); ok(true); });
  });
  // If it is still running, take it down with the browser it started (its process group).
  if (!exited) { try { process.kill(process.platform === 'win32' ? child.pid! : -child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
  assert.ok(exited, `the process was still running 30 s after launch gave up: ${out}`);
  assert.match(out, /^browser did not start in 1ms/);
});
