// The browser driver's own waits. A page whose load event never comes used to hold `open`
// forever (a test once sat for over ten minutes on a busy machine); now it fails in the
// driver's time limit like any protocol call, and its tab is closed. Without Chrome or Edge
// on the machine this is skipped.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { findChrome, launch } from '../src/chrome.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';

test('chrome: a page that never finishes loading fails in the time limit; a closed page answers nothing', { skip }, async () => {
  // The response is begun and never ended, so the page's load event never fires.
  const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.write('<p>still loading'); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as { port: number }).port;
  // Long enough for a slow machine to start the browser, which shares this limit.
  const browser = await launch({ timeout: 10000 });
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
