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
  await none(g, ['cyan', 'magenta'], 'after Enter');
};

// A look at the lane before a throw. Pins may hide one another, so patches of yellow are not yet pins.
const look = async (g) => {
  const ball = await one(g, 'blue', 'the ball');
  const pins = (await g.seen('yellow')).sort((a, b) => a.cx - b.cx);
  const x0 = Math.min(...pins.map((p) => p.x)), x1 = Math.max(...pins.map((p) => p.x + p.w));
  const y0 = Math.min(...pins.map((p) => p.y)), y1 = Math.max(...pins.map((p) => p.y + p.h));
  return { ball, pins, x0, x1, y0, y1, mid: (x0 + x1) / 2, score: (await g.seen('green')).length };
};
const samePins = (g, a, b, off, what) => {
  g.eq(b.pins.length, a.pins.length, `${what}: patches of yellow`);
  a.pins.forEach((p, i) => { g.near(b.pins[i].cx, p.cx, off, `${what}: x of a pin`); g.near(b.pins[i].cy, p.cy, off, `${what}: y of a pin`); });
};
const waits = (g, first, now, when) => {
  g.near(now.ball.cy, first.ball.cy, 4, `y of the ball waiting at the near end ${when}`);
  g.near(now.ball.w, first.ball.w, 4, `width of the ball waiting at the near end ${when}`);
};
// Space, then the 8 seconds after which the next throw must be possible
const LONG = 480;
const aim = async (g, mid) => { // the ball to the middle of the pins, if it does not wait there
  for (let i = 0; i < 60; i++) {
    const b = await one(g, 'blue', 'the ball');
    if (Math.abs(b.cx - mid) <= 6) return;
    const key = b.cx > mid ? 'Left' : 'Right';
    await g.hold(key); await g.step(3); await g.release(key); await g.step(3);
  }
  g.ok(false, 'the ball can be brought to the middle of the lane');
};
const throwBall = async (g, mid) => {
  if (mid) await aim(g, mid);
  const [a] = await g.seen('blue');
  await g.press('Space'); await g.step(37);
  const [b] = await g.seen('blue');
  g.ok(a && b && b.cy < a.cy - 10, 'Space throws the ball away from the player (at most 8 s after the last throw)');
  await g.step(LONG - 40);
};
const pushTo = async (g, key) => { // to the end of the way
  await g.hold(key); await g.step(400);
  const a = await one(g, 'blue', 'the ball');
  await g.step(60);
  const b = await one(g, 'blue', 'the ball');
  await g.release(key);
  g.near(b.cx, a.cx, 1, `the ball stops at the end of its way with ${key} held`);
  return b;
};
// how many pins the yellow patches can be: no fewer than there are patches; behind the three middle ones another may hide
const standing = (g, first, now, down, when) => {
  const s = now.pins.length, left = 10 - down;
  g.ok(s <= left, `${when}: ${down} counted, so at most ${left} stand; ${s} are seen`);
  g.eq(s === 0, left === 0, `${when}: no pin is seen only when all ten are counted`);
  if (first.pins.length === 10) g.eq(s, left, `${when}: pins that stand`);
  if (first.pins.length === 7) g.ok(left <= s + 3, `${when}: ${down} counted, ${left} should stand, ${s} patches are seen`);
};

check([24, 26], title);

check([7, 21], async (g) => { // where everything stands
  await start(g);
  const a = await look(g);
  await none(g, ['red', 'orange', 'cyan', 'magenta', 'green'], 'at the start of a game');
  g.near(a.ball.w, a.ball.h, 5, 'the ball is round');
  g.near(a.ball.area / (a.ball.w * a.ball.h), 0.785, 0.08, 'the ball is a filled disc');
  g.ok(a.ball.cy > 270 && a.ball.y + a.ball.h <= 540, 'the ball is at the near end and in view');
  g.ok(a.pins.length >= 1 && a.pins.length <= 10, `one to ten patches of pins, ${a.pins.length}`);
  g.ok(a.x0 > 0 && a.x1 < 960 && a.y0 > 0, 'all the pins are in view');
  g.ok(a.y1 < a.ball.y - 60, 'the pins stand at the far end');
  g.ok(a.x1 - a.x0 > 1.5 * a.pins[0].w || a.pins.length === 1, 'the pins stand side by side');
  if (a.pins.length >= 7) { // the point of the triangle is towards the player: lowest on the screen, in the middle
    const low = a.pins.reduce((p, q) => (q.y + q.h > p.y + p.h ? q : p));
    const l = a.pins[0], r = a.pins.at(-1), wide = a.x1 - a.x0;
    g.near(low.cx, a.mid, wide * 0.08, 'the pin nearest to the player is in the middle');
    g.ok(low.y + low.h > l.y + l.h + 1 && low.y + low.h > r.y + r.h + 1, 'the outer pins are farther away than the point');
    g.near(l.y + l.h, r.y + r.h, 3, 'both ends of the back row are equally far');
    // seven columns, evenly spaced: 1 1 2 2 2 1 1 pins
    const cols = [0, 1, 2, 3, 4, 5, 6].map((i) => l.cx + (r.cx - l.cx) * i / 6);
    for (const p of a.pins) g.ok(cols.some((c) => Math.abs(c - p.cx) < wide * 0.075), `a pin at x ${p.cx.toFixed(0)} is in one of the seven columns`);
    for (const c of cols) g.ok(a.pins.some((p) => Math.abs(c - p.cx) < wide * 0.075), `a pin in the column at x ${c.toFixed(0)}`);
  }
});

check(9, async (g) => { // waits, moves only while a key is held, to that side, and not for ever
  await start(g);
  const a = await look(g);
  await g.step(120);
  const b = await look(g);
  g.near(b.ball.cx, a.ball.cx, 1, 'x of the waiting ball'); waits(g, a, b, 'after 2 s');
  for (const [key, sign] of [['Left', -1], ['Right', 1]]) {
    const p = await one(g, 'blue', 'the ball');
    await g.hold(key); await g.step(15); await g.release(key); await g.step(15);
    const q = await one(g, 'blue', 'the ball');
    await g.step(30);
    const r = await one(g, 'blue', 'the ball');
    g.ok((q.cx - p.cx) * sign > 3, `${key} moves the ball to that side, it moved ${(q.cx - p.cx).toFixed(1)}`);
    g.near(r.cx, q.cx, 1.5, `the ball stops when ${key} is let go`);
  }
});

check(9, async (g) => { // the ends of its way
  await start(g);
  const a = await look(g);
  const l = await pushTo(g, 'Left'), r = await pushTo(g, 'Right');
  g.ok(l.x > 0 && r.x + r.w < 960, 'the ball stays in view');
  g.near((l.cx + r.cx) / 2, a.mid, 20, 'the way is as far to the left as to the right of the middle of the pins');
  for (const e of [l, r]) { g.near(e.cy, a.ball.cy, 5, 'the ball has not fallen off the lane'); g.near(e.w, a.ball.w, 5, 'the ball has not fallen off the lane: width'); }
  samePins(g, a, await look(g), 1, 'the pins do not move with the ball');
});

check([10, 7], async (g) => { // straight, the same speed, smaller with the distance
  await start(g);
  const first = await look(g);
  const run = async () => {
    const path = [await one(g, 'blue', 'the ball')];
    await g.press('Space');
    let n = 3;
    for (; n < LONG; n += 6) {
      await g.step(6);
      const [b] = await g.seen('blue');
      if (!b || b.y < first.y1 + 4 || b.cy > path.at(-1).cy + 2) break;
      path.push(b);
    }
    await g.step(LONG - n);
    return path;
  };
  const one1 = await run();
  await g.hold('Left'); await g.step(10); await g.release('Left'); await g.step(10);
  const two = await run();
  for (const p of [one1, two]) {
    g.ok(p.length >= 5, 'the ball is seen on its way to the pins');
    const a = p[0], z = p.at(-1);
    g.ok(z.w < 0.75 * a.w, 'the ball gets smaller with the distance');
    for (const q of p) g.near(q.cx, a.cx + (z.cx - a.cx) * (q.cy - a.cy) / (z.cy - a.cy), 4, 'the ball stays on a straight line');
    g.near(z.cx - first.mid, (a.cx - first.mid) * z.w / a.w, 6, 'the ball rolls along the lane, not across it');
  }
  for (let i = 0; i < Math.min(one1.length, two.length); i++) g.near(two[i].cy, one1[i].cy, 4, `the second throw is as fast as the first, look ${i}`);
});

check([8, 12, 13], async (g) => { // a throw at the middle: pins fall, are counted, taken away; the others stay
  await start(g);
  const a = await look(g);
  await throwBall(g, a.mid);
  const b = await look(g);
  squares(g, await g.seen(HEX.green), 90, 'the score');
  g.eq((await g.seen(HEX.green)).length, b.score, 'squares in the green asked for');
  g.ok(b.score >= 2 && b.score <= 10, `pins fell and knocked over others: 2 to 10 counted, ${b.score}`);
  waits(g, a, b, 'for the second throw');
  if (b.score === 10) { samePins(g, a, b, 2, 'ten new pins after all ten have fallen'); return; }
  standing(g, a, b, b.score, 'after the first throw');
  for (const p of b.pins) {
    g.ok(a.pins.some((q) => p.x >= q.x - 5 && p.x + p.w <= q.x + q.w + 5 && p.y + p.h <= q.y + q.h + 4 && p.y >= q.y - 4),
      `the pin at ${p.cx.toFixed(0)}, ${p.cy.toFixed(0)} stands where one stood`);
  }
  await g.step(120);
  samePins(g, b, await look(g), 1, 'the pins that stand stay where they are');
});

check([11, 12], async (g) => { // both gutters, and ten new pins after two throws
  await start(g);
  const a = await look(g);
  for (const key of ['Left', 'Right', 'Left']) {
    await pushTo(g, key);
    await throwBall(g);
    const b = await look(g);
    g.eq(b.score, 0, `pins counted after a throw from the far ${key}`);
    samePins(g, a, b, 1.5, `no pin is hit from the far ${key}`);
    waits(g, a, b, `after a throw from the far ${key}`);
  }
});

check([14, 12, 13, 25, 26], async (g) => { // a whole game, the end screen, a new game
  await start(g);
  const a = await look(g);
  let score = 0;
  for (let frame = 1; frame <= 3; frame++) {
    let down = 0;
    for (let ball = 1; ball <= 2 && down < 10; ball++) {
      await none(g, ['cyan', 'magenta', 'red', 'orange'], `before throw ${ball} of frame ${frame}`);
      await throwBall(g, a.mid);
      const now = (await g.seen('green')).length;
      g.ok(now >= score, 'the score never goes down');
      down += now - score; score = now;
      g.ok(down <= 10, `at most ten pins in frame ${frame}, ${down} counted`);
      if (ball === 1 && down < 10) standing(g, a, await look(g), down, `frame ${frame} after the first throw`);
    }
    if (frame < 3) samePins(g, a, await look(g), 2, `ten new pins after frame ${frame}`);
  }
  await bar(g, 'magenta', 'after three frames');
  await none(g, ['cyan'], 'on the end screen');
  const end = await g.seen(HEX.green);
  g.eq(end.length, score, 'green squares on the end screen');
  squares(g, end, 90, 'the score on the end screen');
  await g.picture('end');
  await g.step(120);
  await bar(g, 'magenta', '2 s later');
  await start(g);
  await none(g, ['magenta', 'cyan', 'green'], 'in the new game');
  const b = await look(g);
  samePins(g, a, b, 1.5, 'the pins of the new game'); waits(g, a, b, 'in the new game');
  g.near(b.ball.cx, a.ball.cx, 2, 'x of the ball in the new game');
  await throwBall(g);
  await none(g, ['magenta'], 'after one throw of the new game');
  g.ok((await g.seen('green')).length <= 10, 'the new game counts from nothing');
});

skip([3, 18, 20, 22, 23], 'taste, or how the page is to be read');
skip(19, 'held where each colour is looked for: none of the others is there');
skip([30, 31, 32], 'nothing of the picture');
