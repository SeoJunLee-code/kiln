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
});

test('player start: a failure says which stage took the time, in at most about 3 KB', () => {
  const text = startReport(failed());
  assert.ok(text.length <= 3000, `${text.length} characters`);
  for (const line of text.split('\n')) assert.match(line, /^player-start: /);
  assert.match(text, /stages ms: served=3 launched=3 opened=180 polled=15390 total=15400 seq=7 borrowed scene=arena3d\.kiln query=renderer=webgpu/);
  assert.match(text, /open ms: created=20 attached=25 enabled=40 navigated=60 loaded=170/);
  assert.match(text, /poll: ticks=12 maxGap=9800 .*kiln=false domInteractive=90 loadEventEnd=160/);
  assert.match(text, /resources \(40, last 8 by end\): file32\.ts 320-325, .*file39\.ts 390-395/);
  assert.match(text, /canvas: 2d@120\+9500/);
  assert.match(text, /gpu: requestAdapter@11010\+pending/);
  assert.match(text, /longtasks>200ms: 120\+9600 \(all 2, max 9600\)/);
  assert.match(text, /server: 2 requests; slowest \/ 4\+6 200/);
  assert.match(text, /server not ended: \/engine\/web\/inspect\.ts @150/);
  assert.match(text, /previous browser close: kill 3001ms \(Browser\.close answered at 1ms\)/);
  assert.match(text, /chrome stderr: x+ \| \[ERROR:gpu\] lost/);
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
  const ok = startLine({ ...failed(), ok: true });
  assert.equal(JSON.parse(ok).kilnReadyAt, 15390);
});
