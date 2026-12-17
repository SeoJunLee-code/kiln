// What openPlayer says when the player does not start (startReport) and the line it writes for
// each start when KILN_PLAYER_TIMES names a file (startLine). Pure: no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startLine, startReport } from '../src/look.ts';
import type { StartDiag } from '../src/look.ts';

const failed = (): StartDiag => ({
  ok: false, scene: 'arena3d.kiln', query: 'renderer=webgpu', seq: 7, borrowed: true, began: 1000, total: 15400,
  stages: { served: 3, launched: 3, opened: 180, polled: 15390 },
  page: { created: 20, attached: 25, enabled: 40, navigated: 60, loaded: 170 },
  poll: {
    error: '', ready: false, ticks: 12, maxGap: 9800, t0: 150, t1: 15160, visibility: 'visible', readyState: 'complete',
    nav: { domInteractive: 90, loadEventEnd: 160 },
    resources: Array.from({ length: 40 }, (_, i) => [`file${i}.ts`, i * 10, i * 10 + 5] as [string, number, number]),
    diag: {
      init: 1, rafAsked: 900, firstRaf: 11000,
      canvas: [{ type: '2d', at: 120, ms: 9500 }],
      gpu: [{ call: 'requestAdapter', at: 11010, ms: null, ok: null }],
      longtasks: [{ at: 120, ms: 9600 }, { at: 11000, ms: 60 }],
    },
  },
  loop: { max: 12, mean: 10 },
  requests: [{ path: '/', received: 1004, ended: 1010, status: 200 }, { path: '/engine/web/inspect.ts', received: 1150 }],
  lastClose: { how: 'kill', ms: 3001, asked: 1, answered: true },
  stderr: 'x'.repeat(5000) + '\n[ERROR:gpu] lost\n',
  error: 'the player did not start',
  net: {
    first: 62, dropped: 0, reqs: [
      { url: '/', sent: 0, init: 'other', extra: true, resp: { status: 200, conn: 11, reused: false, port: 5000, at: 4.2, timing: { req: 0.1, connectStart: 0.3, sendStart: 1, receiveHeadersEnd: 4 } }, data: 1, done: 5 },
      ...['web/player.ts', 'src/api.ts', 'src/expect.ts', 'src/fx.ts', 'src/physics.ts', 'src/scene.ts', 'src/sim.ts'].map((m, i) => ({
        url: `/engine/${m}`, sent: 10 + i, init: `script:${i ? 'player.ts' : 'index.html'}`, extra: true,
        resp: { status: 200, conn: 11 + (i % 2), reused: i > 1, port: 5000, at: 20 + i }, data: 1, done: 25 + i,
      })),
      { url: '/engine/src/world.ts', sent: 18, init: 'script:player.ts', data: 0 },
    ],
  },
  sockets: [{ port: 6001, accepted: 1003, requests: 5, bytes: 2400 }, { port: 6002, accepted: 1050, requests: 4, bytes: 1900, closed: 1200 }],
  port: 5000, portReused: true,
});

test('player start: a failure says which stage took the time, in at most about 4 KB', () => {
  const text = startReport(failed());
  assert.ok(text.length <= 4000, `${text.length} characters`);
  for (const line of text.split('\n')) assert.match(line, /^player-start: /);
  assert.match(text, /stages ms: served=3 launched=3 opened=180 polled=15390 total=15400 seq=7 borrowed scene=arena3d\.kiln query=renderer=webgpu/);
  assert.match(text, /open ms: created=20 attached=25 enabled=40 navigated=60 loaded=170 reached=loaded/);
  assert.match(text, /net: first event @62ms; 9 requests, 8 finished, 0 failed, 1 pending/);
  assert.match(text, /net not finished: src\/world\.ts sent@18 by script:player\.ts got nothing/);
  assert.match(text, /net graph: 9 static modules of web\/player\.ts; never sent: src\/store\.ts$/m);
  assert.match(text, /net conns: c11 x5 \(reused 3\), c12 x3 \(reused 2\)/);
  assert.match(text, /net timing: \/ req=0\.1 connectStart=0\.3 sendStart=1 receiveHeadersEnd=4/);
  assert.match(text, /sockets: 2; :6001 @3 req=5 bytes=2400 open, :6002 @50 req=4 bytes=1900 closed@200/);
  assert.match(text, /port: 5000 reused=yes/);
  assert.match(text, /poll: ticks=12 maxGap=9800 .*kiln=false domInteractive=90 loadEventEnd=160/);
  assert.match(text, /resources \(40, last 8 by end\): file32\.ts 320-325, .*file39\.ts 390-395/);
  assert.match(text, /canvas: 2d@120\+9500/);
  assert.match(text, /gpu: requestAdapter@11010\+pending/);
  assert.match(text, /longtasks>200ms: 120\+9600 \(all 2, max 9600\)/);
  assert.match(text, /server: 2 requests; slowest \/ 4\+6 200/);
  assert.match(text, /server not ended: \/engine\/web\/inspect\.ts @150/);
  assert.match(text, /previous browser close: kill 3001ms \(Browser\.close answered at 1ms\)/);
  assert.match(text, /chrome stderr: x+ \| \[ERROR:gpu\] lost/);
  // On the server every openPlayer shares (mount): the connections it accepted during this start, and no port to be reused.
  const shared = startReport({ ...failed(), shared: true, portReused: undefined });
  assert.match(shared, /sockets: 2 new; :6001 @3/);
  assert.match(shared, /port: 5000 shared$/m);
  assert.equal(JSON.parse(startLine({ ...failed(), shared: true })).shared, true);
});

test('player start: the times line is one JSON object with the stages and the page probe', () => {
  const line = startLine(failed());
  assert.ok(!line.includes('\n'));
  const o = JSON.parse(line);
  assert.equal(o.ok, false);
  assert.equal(o.seq, 7);
  assert.equal(o.kilnReadyAt, undefined);
  assert.deepEqual(o.canvas, [['2d', 120, 9500]]);
  assert.equal(o.longtaskMax, 9600);
  assert.equal(o.reached, 'loaded');
  assert.equal(o.error, 'the player did not start');
  assert.deepEqual(o.net, { first: 62, sent: 9, done: 8, failed: 0, pending: 1, conns: 2, reused: 5, dropped: 0 });
  assert.equal(o.sockets, 2);
  assert.equal(o.portReused, true);
  assert.deepEqual(o.neverSent, ['src/store.ts']);
  // An open that failed part way says the last step it passed.
  assert.equal(JSON.parse(startLine({ ...failed(), page: { created: 20, attached: 25, enabled: -1, navigated: -1, loaded: -1 } })).reached, 'attached');
  const ok = startLine({ ...failed(), ok: true });
  assert.equal(JSON.parse(ok).kilnReadyAt, 15390);
});
