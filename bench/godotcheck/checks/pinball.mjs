const ALL = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'magenta'];
const HEX = { yellow: '#FFE020', green: '#20D040', cyan: '#20D0FF', blue: '#3050FF', magenta: '#FF30D0', orange: '#FF9020' };
const none = async (g, colours, when) => { for (const c of colours) g.eq((await g.seen(c)).length, 0, `patches of ${c} ${when}`); };
const one = async (g, colour, what, box) => {
  const p = await g.seen(colour, box);
  g.eq(p.length, 1, `patches of ${what}`);
  return p[0];
};
// a bar or square drawn flat on the screen: the exact colour, filled all over
const bar = async (g, c, when) => {
  const b = await one(g, HEX[c], `the ${c} bar ${when}`);
  g.ok(b.w >= 200 && b.h >= 40, `the ${c} bar ${when} is at least 200 x 40, it is ${b.w} x ${b.h}`);
  g.ok(b.area >= 0.93 * b.w * b.h, `the ${c} bar ${when} is filled all over`);
};
const squares = (g, list, bottom, what) => {
  for (const p of list) {
    g.near(p.w, p.h, 1, `${what}: a square is as wide as high`);
    g.near(p.w, list[0].w, 1, `${what}: all of the same size`);
    g.ok(p.area >= 0.93 * p.w * p.h, `${what}: filled all over`);
    g.ok(p.y >= 0 && p.y + p.h <= bottom, `${what}: in the top ${bottom} pixels, one ends at ${p.y + p.h}`);
  }
};
const start = async (g) => { await g.press('Enter'); await g.step(20); };
const title = async (g) => {
  await g.step(5);
  await bar(g, 'cyan', 'on the title screen');
  await none(g, ALL.filter((c) => c !== 'cyan'), 'on the title screen');
  await g.step(120);
  await bar(g, 'cyan', 'on the title screen after 2 s without a key');
  await start(g);
  await none(g, ["magenta"], "after Enter");
};
const TOP = [0, 0, 960, 40], TABLE = [0, 40, 960, 540];
const round = (g, p, what) => {
  g.near(p.w, p.h, 2, `${what} is as wide as high`);
  g.near(p.area / (p.w * p.h), 0.785, 0.07, `${what} is a filled disc`);
};
const flippers = async (g) => {
  const f = (await g.seen(HEX.cyan)).sort((a, b) => a.cx - b.cx);
  g.eq(f.length, 2, 'cyan flippers');
  return f;
};
const width = async (g) => (await g.seen('blue')).reduce((n, p) => n + p.w, 0);
const balls = async (g) => (await g.seen('green')).length;
const launch = async (g) => { await g.press('Space'); };
// steps until a green square is gone, at most a minute: the ball never gets stuck.
const lose = async (g, had) => {
  for (let i = 0; i < 3600; i += 40) {
    await g.step(40);
    if ((await balls(g)) !== had) return;
  }
  g.ok(false, `the ball falls out at the bottom within a minute without a key, ${had} squares are still there`);
};
const waiting = async (g, first, left, when) => {
  g.eq(await balls(g), left, `green squares ${when}`);
  const b = await one(g, 'yellow', `the ball ${when}`);
  g.near(b.cx, first.cx, 2, `x of the ball that waits ${when}`);
  g.near(b.cy, first.cy, 2, `y of the ball that waits ${when}`);
};

check([24, 26], title);

check([7, 8, 13, 12, 19], async (g) => { // the ball, the squares, no bar
  await start(g);
  const b = await one(g, HEX.yellow, 'the ball');
  g.ok(b.w >= 14 && b.w <= 24 && b.h >= 14 && b.h <= 24, `the ball is 14 to 24 pixels across, it is ${b.w} x ${b.h}`);
  round(g, b, 'the ball');
  const s = await g.seen(HEX.green);
  g.eq(s.length, 3, 'green squares at the start');
  squares(g, s, 40, 'the balls left');
  await none(g, ['blue', 'red', 'magenta'], 'at the start of a game');
  g.eq((await g.seen('green')).length, 3, 'nothing else is green');
});

check([9, 21], async (g) => { // the bumpers
  await start(g);
  const o = await g.seen(HEX.orange);
  g.ok(o.length >= 3, `at least three bumpers, ${o.length}`);
  g.eq((await g.seen('orange')).length, o.length, 'nothing else is orange');
  for (const p of o) {
    round(g, p, `the bumper at ${p.cx}, ${p.cy}`);
    g.ok(p.cy < 290, `the bumper at ${p.cx}, ${p.cy} is in the upper half of the table`);
  }
});

check(10, async (g) => { // the flippers: where, and which key lifts which, for as long as it is held
  await start(g);
  const rest = await flippers(g);
  g.ok(rest.every((f) => f.cy > 360), 'the flippers are near the bottom');
  g.ok(rest[1].x - (rest[0].x + rest[0].w) >= 5, 'there is a gap between them');
  g.near(rest[0].cy, rest[1].cy, 6, 'both at the same height');
  for (const [key, i] of [['Left', 0], ['Right', 1]]) {
    await g.hold(key);
    for (const n of [20, 60]) {
      await g.step(n);
      const f = await flippers(g);
      g.ok(f[i].cy < rest[i].cy - 5, `${key} holds its flipper up, ${n} steps on: y ${f[i].cy.toFixed(0)}, at rest ${rest[i].cy.toFixed(0)}`);
      g.near(f[1 - i].cy, rest[1 - i].cy, 1, `${key} leaves the other flipper down`);
    }
    await g.release(key); await g.step(30);
    const f = await flippers(g);
    g.near(f[i].cy, rest[i].cy, 1, `the flipper falls back when ${key} is let go`);
  }
});

check(11, async (g) => { // waits for Space, then gets to the bumpers without a key
  await start(g);
  const a = await one(g, 'yellow', 'the ball'), o = await g.seen('orange');
  await g.step(180);
  await waiting(g, a, 3, 'after 3 s without Space');
  const x0 = Math.min(...o.map((p) => p.x)), x1 = Math.max(...o.map((p) => p.x + p.w)), y1 = Math.max(...o.map((p) => p.y + p.h));
  await launch(g);
  let up = false, there = false;
  for (let i = 0; i < 100 && !there; i++) {
    await g.step(3);
    const [b] = await g.seen('yellow');
    if (!b) continue;
    if (i < 10 && b.cy < a.cy - 40) up = true;
    there = b.cy <= y1 && b.cx >= x0 - 10 && b.cx <= x1 + 10;
  }
  g.ok(up, 'Space shoots the ball up');
  g.ok(there, 'the ball gets to the part of the table where the bumpers are within 5 s');
});

check([8, 9, 12], async (g) => { // the flight: falls faster and faster, is pushed away by bumpers, each hit counts
  await start(g);
  const o = await g.seen('orange'), ball = await one(g, 'yellow', 'the ball');
  const path = [], N = 4;
  await launch(g);
  for (let i = 0; i < 75; i++) {
    await g.step(N);
    const seen = await g.seen('yellow');
    g.ok(seen.length <= 1, 'one ball at a time');
    if (!seen.length) { path.push(null); continue; }
    const b = seen[0];
    g.ok(b.y >= 0 && b.x >= 0 && b.x + b.w <= 960, 'the ball is in view');
    path.push({ x: b.cx, y: b.cy, bar: await width(g) });
    if (i % 8 === 7 && (await balls(g)) < 3) break;
  }
  const p = path.filter(Boolean);
  g.ok(p.length >= 0.8 * path.length, 'the ball is seen all the way');
  // speeds between looks; free flight has the same change of speed again and again
  const ddx = [], ddy = [];
  for (let i = 2; i < path.length; i++) if (path[i] && path[i - 1] && path[i - 2]) {
    ddy.push(path[i].y - 2 * path[i - 1].y + path[i - 2].y); ddx.push(path[i].x - 2 * path[i - 1].x + path[i - 2].x);
  }
  const middle = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
  g.ok(middle(ddy) > 0.1, `the ball falls faster and faster: its speed down grows by ${middle(ddy).toFixed(2)} pixels per ${N} steps`);
  g.ok(Math.abs(middle(ddx)) < middle(ddy) / 2, 'it falls towards the bottom, not to a side');
  // hits
  let hits = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if (!a || !b) continue;
    g.ok(b.bar >= a.bar, 'the score bar never gets shorter');
    if (b.bar === a.bar) continue;
    hits++;
    g.ok(b.bar - a.bar >= 5, `the bar grows by at least 5 pixels for a hit, it grew by ${b.bar - a.bar}`);
    const far = (q, k) => Math.hypot(q.x - k.cx, q.y - k.cy) - (k.w + ball.w) / 2;
    const k = o.reduce((m, n) => (Math.min(far(a, n), far(b, n)) < Math.min(far(a, m), far(b, m)) ? n : m));
    g.ok(Math.min(far(a, k), far(b, k)) < 40, 'the bar grows when the ball is at a bumper');
    const c = path[i + 1];
    if (c && c.bar === b.bar) g.ok(far(c, k) > far(b, k) - 1, 'the ball is pushed away from the bumper it touched');
  }
  g.ok(hits >= 1, 'the ball hits a bumper, and the bar grows');
  const bars = await g.seen(HEX.blue);
  g.eq(bars.length, 1, 'one blue bar');
  g.ok(bars[0].y + bars[0].h <= 40, 'the score bar is in the top 40 pixels');
  g.ok(bars[0].area >= 0.93 * bars[0].w * bars[0].h, 'the score bar is filled all over');
});

check(10, async (g) => { // a flipper that swings up under the ball shoots it up the table
  await start(g);
  const f = await flippers(g), best = [];
  for (let n = 3; n > 0 && best.length < 8;) {
    await launch(g);
    for (let i = 0; i < 300 && best.length < 8 && (i % 10 || (await balls(g)) === n); i++) {
      const [b] = await g.seen('yellow', TABLE);
      const k = b && f.findIndex((q, j) => (j ? b.cx >= q.x - 4 && b.cx <= q.cx + 4 : b.cx >= q.cx - 4 && b.cx <= q.x + q.w + 4)); // over the free half
      if (!b || k < 0 || b.cy < f[k].y - 25 || b.cy > f[k].y + f[k].h) { await g.step(!b || b.cy > f[0].y - 90 ? 2 : b.cy > f[0].y - 180 ? 5 : 9); continue; }
      const key = k ? 'Right' : 'Left';
      await g.hold(key);
      let top = b.cy;
      for (let j = 0; j < 10; j++) { await g.step(4); const [c] = await g.seen('yellow', TABLE); if (c) top = Math.min(top, c.cy); }
      await g.release(key); await g.step(4);
      best.push(Math.round(b.cy - top));
      if (best.at(-1) >= 120) return;
    }
    if ((await balls(g)) >= n) break;
    n = await balls(g);
  }
  g.ok(false, `a flipper shoots the ball at least 120 pixels up; tries: ${best.join(', ') || 'the ball never came to a flipper'}`);
});

check([14, 11, 13, 25, 26], async (g) => { // three balls, the end, a new game
  await start(g);
  const a = await one(g, 'yellow', 'the ball'), o = await g.seen('orange');
  for (let left = 3; left > 0; left--) {
    await waiting(g, a, left, `with ${left} balls left`);
    await none(g, ['magenta', 'red'], `with ${left} balls left`);
    await launch(g);
    await g.step(10);
    g.ok((await one(g, 'yellow', 'the ball', TABLE)).cy < a.cy - 20, 'Space shoots this ball too');
    const before = await width(g);
    await lose(g, left);
    await g.step(60);
    if (left > 1) g.ok((await width(g)) >= before, 'the score is kept when a ball is lost');
  }
  await bar(g, 'magenta', 'after the third ball');
  await g.step(120);
  await bar(g, 'magenta', '2 s later');
  await start(g);
  await none(g, ['magenta', 'blue'], 'in the new game');
  await waiting(g, a, 3, 'in the new game');
  g.eq((await g.seen('orange')).length, o.length, 'bumpers in the new game');
  await flippers(g);
});

skip([3, 18, 20, 22, 23], 'taste, or how the page is to be read');
skip([30, 31, 32], 'nothing of the picture');
