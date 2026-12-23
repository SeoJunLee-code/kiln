// The browser driver's own waits. A page whose load event never comes used to hold `open`
// forever (a test once sat for over ten minutes on a busy machine); now it fails in the
// driver's time limit like any protocol call, and its tab is closed. A browser that does not
// start in its limit is stopped, so the process that asked for it can still end. A call to a
// page being closed fails when it closes instead of at the limit. Without
// Chrome or Edge on the machine this is skipped.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLD_START, findChrome, launch, launches } from '../src/chrome.ts';

const skip = findChrome() ? false : 'no Chrome or Edge on this machine';

test('chrome: a page that never finishes loading fails in the time limit; a closed page answers nothing', { skip }, async () => {
  // The page is there, and a picture in it is asked for and never answered, so its load event never fires. Both come over
  // DevTools: from a server on this machine the page itself was sometimes not there in the 10 s (Windows CI, three times
  // since 12-18), and then it was Page.navigate that did not answer, which is not what is tested here.
  let asked = 0;
  const serve = { prefix: 'http://127.0.0.1/', answer: async (url: string) => {
    if (url.endsWith('.png')) { asked++; return new Promise<never>(() => {}); }
    return { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<p>still loading<img src="never.png">') };
  } };
  // Starting the browser gets its own, longer limit: a busy CI machine has taken most of 10 s.
  const browser = await launch({ timeout: 10000, start: 60000 });
  try {
    await assert.rejects(browser.open(serve.prefix, undefined, { serve }), /did not load in 10000ms/);
    assert.equal(asked, 1);
    const page = await browser.open('data:text/html,<p>ready</p>');
    assert.equal(await page.eval('document.body.textContent'), 'ready');
    await page.close();
    // At once: sent to a page still being closed, a call got no answer and waited out the 10 s.
    await assert.rejects(page.eval('1'), /the page was closed/);
    await page.close();
  } finally {
    await browser.close();
  }
});

test('chrome: a call still waiting when its page closes fails then, not at the time limit', { skip }, async () => {
  // Target.closeTarget answers before the page's session is gone; what was in flight got no reply.
  // Before, this eval failed only at the 10 s limit, every time.
  const browser = await launch({ timeout: 10000, start: 60000 });
  try {
    const page = await browser.open('data:text/html,<p>ready</p>');
    const stuck = page.eval('new Promise(() => {})').then(() => 'settled', (e: Error) => e.message);
    await new Promise((ok) => setTimeout(ok, 50));
    const began = performance.now();
    await page.close();
    assert.equal(await stuck, 'the page was closed');
    const took = performance.now() - began;
    assert.ok(took < 5000, `the waiting call failed ${Math.round(took)} ms after close`);
  } finally {
    await browser.close();
  }
});

test('chrome: a call that does not answer says what it ran and what else waited; open says when each step was done', { skip }, async () => {
  // What a slow player start is read from (openPlayer): the steps of `open`, a script run in the
  // page before its own, the browser's stderr, and how the browser closed.
  const browser = await launch({ timeout: 2000, start: 60000 });
  try {
    const page = await browser.open('data:text/html,<p>ready</p>', undefined, { init: 'window.__early = typeof document;' });
    assert.equal(await page.eval('window.__early'), 'object');
    const o = page.opened;
    assert.ok(o.created >= 0 && o.created <= o.attached && o.attached <= o.enabled && o.enabled <= o.navigated && o.navigated <= o.loaded, JSON.stringify(o));
    const other = page.eval('new Promise(() => {})').catch((e: Error) => e.message);
    const late = await page.eval('new Promise(() => { /* never */ })').then(() => '', (e: Error) => e.message);
    assert.match(late, /^Runtime\.evaluate did not answer in 2000ms \(expression "new Promise\(\(\) => \{ \/\* never \*\/ \}\)"; page age \d+ms; in flight: /);
    assert.match(await other, /did not answer in 2000ms/);
    assert.equal(typeof browser.stderr(), 'string');
    assert.ok(browser.stderr().length <= 1500);
  } finally {
    await browser.close();
  }
  assert.ok(browser.closed && /^(exit|kill)$/.test(browser.closed.how) && browser.closed.ms >= 0, JSON.stringify(browser.closed));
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
  // What a failed start says: when the browser first printed anything (PR #259: only the last 300
  // characters were said, which hid a start that was slow all the way and not stuck at one step).
  assert.match(out, /first stderr byte (never|at \d+ms)/);
});

test('chrome: a start says how long it took, and KILN_LAUNCH_TIMES keeps a line of it', { skip }, async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kiln-launches-')), 'launches.jsonl');
  process.env.KILN_LAUNCH_TIMES = file;
  let browser;
  try { browser = await launch(); } finally { delete process.env.KILN_LAUNCH_TIMES; }
  await browser.close();
  const s = browser.started;
  assert.ok(s.firstByte >= 0 && s.firstByte <= s.listening && s.listening <= s.connected, JSON.stringify(s));
  const line = JSON.parse(readFileSync(file, 'utf8').trim());
  assert.deepEqual([line.firstByte, line.listening, line.connected], [s.firstByte, s.listening, s.connected]);
  assert.equal(launches().at(-1), s);
  // A first start on a cold machine took 20 s idle (bench/chromestart.ts): the start is given more than a call.
  assert.ok(COLD_START >= 60000);
});

test('chrome: a player page gets its files over the DevTools connection, so its start sends no request over TCP', { skip }, async () => {
  // On Windows a fresh browser's loopback connects failed, about one start in 5,000, with
  // ERR_NO_BUFFER_SPACE (PR #236, #259). The connections the shared server sees while a page
  // starts may be Chrome's own preconnects, but none carries a request. A browser of its own
  // each time, and only what came during the start is counted: a page may ask for its models
  // after it has started (view3), and once its scene is closed those requests go to the server.
  const { openPlayer } = await import('../src/look.ts');
  const { closeShared, mount } = await import('../src/serve.ts');
  const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
  const conns: { requests: number }[] = [];
  const watch = await mount(ex('maze.kiln'), undefined, { onConnection: (c) => { conns.push(c); } });
  try {
    for (const scene of ['arena3d.kiln', 'maze.kiln']) {
      const browser = await launch();
      try {
        const before = conns.reduce((n, c) => n + c.requests, 0);
        const player = await openPlayer(ex(scene), { browser, query: 'renderer=webgl2' });
        assert.equal(await player.page.eval('!!window.kiln'), true);
        assert.equal(conns.reduce((n, c) => n + c.requests, 0) - before, 0, `requests over TCP while ${scene} started`);
      } finally { await browser.close(); }
    }
  } finally {
    watch.close();
    await closeShared();
  }
});

test('chrome: once closed it is let go: a process of its own that outlives it does not keep this one alive', { skip: skip || (process.platform === 'win32' ? 'the stand-in is a shell script' : false) }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-holder-')), stand = join(dir, 'browser');
  // The browser, and beside it a process that holds the stderr it was given for 20 s.
  writeFileSync(stand, `#!/bin/sh\nsleep 20 >/dev/null &\nexec '${findChrome()}' "$@" --no-sandbox\n`, { mode: 0o755 });
  const script = `const { launch } = await import(${JSON.stringify(new URL('../src/chrome.ts', import.meta.url).href)}); const b = await launch({ start: 60000 }); await b.close(); console.log(Date.now());`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, KILN_CHROME: stand } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const code = await new Promise((ok) => child.once('exit', ok)), after = Date.now() - Number(out);
  assert.equal(code, 0);
  assert.ok(after < 10000, `ended ${after} ms after the browser was closed`);
});

test('chrome: a browser that is stopped and answers nothing is killed by close, and the process that used it can end', { skip: skip || (process.platform === 'win32' ? 'Windows has no SIGSTOP' : false) }, async () => {
  const script = `import { execFileSync } from 'node:child_process';
    const { launch } = await import(${JSON.stringify(new URL('../src/chrome.ts', import.meta.url).href)});
    const b = await launch({ start: 60000, timeout: 1000 });
    const pid = Number(execFileSync('ps', ['-A', '-o', 'pid=,ppid=,comm=']).toString().split('\\n').map((l) => l.trim().split(/\\s+/)).find((l) => Number(l[1]) === process.pid && !/(^|\\/)ps$/.test(l[2]))[0]);
    process.kill(pid, 'SIGSTOP');
    await b.close();
    console.log(JSON.stringify({ pid, how: b.closed.how, at: Date.now() }));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  // Without the kill it never ends: stopped here, so that this test fails and does not hang.
  const limit = setTimeout(() => child.kill('SIGKILL'), 90000);
  const code = await new Promise((ok) => child.once('exit', ok));
  clearTimeout(limit);
  const said = JSON.parse(out), after = Date.now() - said.at;
  if (code !== 0) try { process.kill(said.pid, 'SIGKILL'); } catch { /* already gone */ }
  assert.equal(code, 0, 'the process did not end by itself');
  assert.equal(said.how, 'kill');
  assert.ok(after < 10000, `ended ${after} ms after the browser was closed`);
});

test('chrome: when the browser goes, what waits on it fails then, not at the time limit, and so does what is asked after', { skip }, async () => {
  // Under load a browser left before its answer to Browser.close reached here, and close waited out 30 s.
  const browser = await launch({ timeout: 20000, start: 60000 });
  const page = await browser.open('data:text/html,<p>ready</p>'), began = performance.now();
  const stuck = page.eval('new Promise(() => {})').then(() => 'settled', (e: Error) => e.message);
  await page.send('Browser.crash').catch(() => { /* its own answer never comes */ });
  assert.equal(await stuck, 'Runtime.evaluate: the browser is gone');
  await assert.rejects(page.eval('1'), /^Error: Runtime\.evaluate: the browser is gone$/);
  await assert.rejects(browser.open('about:blank'), /^Error: Target\.createTarget: the browser is gone$/);
  await browser.close();
  // All of it inside the limit of one call: before, each waited its own.
  assert.ok(performance.now() - began < 20000, `${Math.round(performance.now() - began)} ms`);
});

test('chrome: a browser that a signal ends as it starts is started once more, and says which; one that exits by itself is not', { skip: skip || (process.platform === 'win32' ? 'the stand-in is a shell script' : false) }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-died-')), stand = join(dir, 'browser'), starts = join(dir, 'starts');
  // Does `how` in its first `times` starts, and is the browser after that.
  const go = async (how: string, times: number): Promise<{ out: string; said: string; starts: number }> => {
    writeFileSync(starts, '');
    writeFileSync(stand, `#!/bin/sh\necho x >> '${starts}'\n[ $(wc -l < '${starts}') -le ${times} ] && { ${how}; }\nexec '${findChrome()}' "$@" --no-sandbox\n`, { mode: 0o755 });
    const script = `const { launch } = await import(${JSON.stringify(new URL('../src/chrome.ts', import.meta.url).href)}); try { const b = await launch({ start: 60000 }); const p = await b.open('data:text/html,up'); console.log(await p.eval('document.body.textContent')); await b.close(); } catch (e) { console.log(e.message); }`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, KILN_CHROME: stand } });
    let out = '', said = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { said += d; });
    await new Promise((ok) => child.once('close', ok));
    return { out: out.trim(), said, starts: readFileSync(starts, 'utf8').length / 2 };
  };
  const once = await go('kill -KILL $$', 1);
  assert.deepEqual([once.out, once.starts], ['up', 2]);
  assert.match(once.said, /^kiln: browser ended by SIGKILL \d+ ms after it was started(?: \(its program has 1 name\))?: it printed nothing; started once more$/m);
  const twice = await go('echo why >&2; kill -ABRT $$', 2);
  assert.match(twice.out, /^browser ended by SIGABRT \d+ ms after it was started(?: \(its program has 1 name\))?: why$/);
  assert.equal(twice.starts, 2);
  for (const [how, says] of [['exit 3', /^browser exited with 3 \d+ ms after/], ['kill -TERM $$', /^browser ended by SIGTERM \d+ ms after/]] as const) {
    const r = await go(how, 1);
    assert.match(r.out, says);
    assert.equal(r.starts, 1, how);
  }
});

test('chrome: on macOS a browser makes no copy of itself, whose going would end another that starts', { skip: skip || (process.platform === 'darwin' ? false : 'only macOS has the copy') }, async () => {
  // The copy's program is a hard link to the browser's, made within a second of the start.
  const names = (): number => statSync(findChrome()!).nlink, before = names(), browser = await launch();
  try {
    const page = await browser.open('about:blank');
    await page.eval('new Promise((r) => setTimeout(r, 2000))');
    assert.equal(names(), before);
  } finally { await browser.close(); }
});
