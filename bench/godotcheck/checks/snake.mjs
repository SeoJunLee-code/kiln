// Board: 20 x 12 cells of 40 pixels, top left (80, 50). Cells are [column, row] from 0.
const X0 = 80, Y0 = 50, COLS = 20, ROWS = 12, C = 40;
const DIR = { Right: [1, 0], Left: [-1, 0], Up: [0, -1], Down: [0, 1] };
const cell = (p) => [Math.floor((p.cx - X0) / C), Math.floor((p.cy - Y0) / C)];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const plus = (a, d) => [a[0] + DIR[d][0], a[1] + DIR[d][1]];
const on = ([c, r]) => c >= 0 && r >= 0 && c < COLS && r < ROWS;
const bar = async (g, colour) => (await g.seen(colour)).find((p) => p.w >= 200 && p.h >= 40);

function fits(g, p, what) {
  const [c, r] = cell(p);
  g.ok(on([c, r]), `${what} is on the board, it is at ${p.cx}, ${p.cy}`);
  g.ok(p.w >= 24 && p.h >= 24 && p.area >= 576, `${what} fills at least 24 x 24, it is ${p.w} x ${p.h}, area ${p.area}`);
  g.ok(p.x >= X0 + c * C && p.y >= Y0 + r * C && p.x + p.w <= X0 + (c + 1) * C && p.y + p.h <= Y0 + (r + 1) * C,
    `${what} stays inside its cell: ${p.x}, ${p.y}, ${p.w} x ${p.h}`);
}
async function head(g) {
  const y = await g.seen('yellow');
  g.eq(y.length, 1, 'yellow heads');
  fits(g, y[0], 'the head');
  return cell(y[0]);
}
async function food(g) {
  const r = await g.seen('red');
  g.eq(r.length, 1, 'red foods');
  fits(g, r[0], 'the food');
  return cell(r[0]);
}
// Steps to just after a move, so that keys come well before the next one. Gives the steps it took.
async function sync(g) {
  const a = await head(g);
  for (let n = 1; n <= 24; n++) {
    await g.step(1);
    if (!same(await head(g), a)) { await g.step(2); return n; }
  }
  g.ok(false, 'the snake moves within 24 steps');
}
// The green cells are those of the trail behind the head (neighbours may be drawn joined).
async function body(g, s) {
  const green = await g.seen('green'), t = s.trail.slice(1, s.len);
  const box = (l, v, w, f) => f(...l.map((p) => p[v] + (w ? p[w] : 0)));
  const area = green.reduce((n, p) => n + p.area, 0);
  s.one ??= area / t.length;
  g.near(area / s.one, t.length, 0.45, 'green cells behind the head');
  const cs = t.map((c) => c[0]), rs = t.map((c) => c[1]);
  g.near(box(green, 'x', 0, Math.min), X0 + Math.min(...cs) * C + 4, 4.5, 'left side of the body');
  g.near(box(green, 'y', 0, Math.min), Y0 + Math.min(...rs) * C + 4, 4.5, 'top of the body');
  g.near(box(green, 'x', 'w', Math.max), X0 + Math.max(...cs) * C + 36, 4.5, 'right side of the body');
  g.near(box(green, 'y', 'h', Math.max), Y0 + Math.max(...rs) * C + 36, 4.5, 'bottom of the body');
}
// Starts a game from the title or the end screen, and looks at how it starts.
async function start(g) {
  await g.press('Enter');
  await g.until(async () => (await g.seen('yellow')).length, 60);
  const h = await head(g);
  g.ok(h[0] >= 8 && h[0] <= 12 && (h[1] === 5 || h[1] === 6), `the snake starts in the middle, its head is in column ${h[0] + 1}, row ${h[1] + 1}`);
  const s = { trail: [h, [h[0] - 1, h[1]], [h[0] - 2, h[1]]], len: 3, dir: 'Right', eaten: 0 };
  await body(g, s);
  g.eq((await g.seen('blue')).length, 0, 'blue squares at the start');
  s.food = await food(g);
  await sync(g);
  s.trail.unshift(plus(h, 'Right'));
  if (same(s.trail[0], s.food)) await ate(g, s);
  g.eq(String(await head(g)), String(s.trail[0]), 'head after the first move, to the right');
  return s;
}
async function ate(g, s) {
  s.eaten++; s.len++;
  s.food = await food(g);
  g.ok(!s.trail.slice(0, s.len - 1).some((c) => same(c, s.food)), `new food is on a free cell, it is at ${s.food}`);
}
// One move of 8 steps.
async function move(g, s, dir = s.dir) {
  if (dir !== s.dir) { await g.hold(dir); await g.step(3); await g.release(dir); await g.step(5); } else await g.step(8);
  s.dir = dir;
  s.trail.unshift(plus(s.trail[0], dir));
  if (on(s.trail[0]) && same(s.trail[0], s.food)) await ate(g, s);
}
// The way to the food that does not touch the body, else any free cell.
function way(s) {
  const taken = (c, d) => !on(c) || s.trail.some((t, k) => k + d <= s.len && same(t, c));
  const been = new Set([String(s.trail[0])]);
  let last = [], list = [{ at: s.trail[0], path: [] }];
  while (list.length) {
    const next = [];
    for (const { at, path } of list) for (const d in DIR) {
      const c = plus(at, d);
      if (been.has(String(c)) || taken(c, path.length + 1)) continue;
      been.add(String(c));
      last = [...path, d];
      if (same(c, s.food)) return last;
      next.push({ at: c, path: last });
    }
    list = next;
  }
  return last.slice(0, 1);
}
async function eat(g, s, n) {
  for (let moves = 0; s.eaten < n && moves < 900;) for (const d of way(s)) { await move(g, s, d); moves++; }
  g.eq(String(await head(g)), String(s.trail[0]), `head after food ${n}`);
}
async function score(g, n) {
  const b = await g.seen('blue');
  g.eq(b.length, n, 'blue squares');
  for (const p of b) {
    g.ok(p.y >= 10 && p.y + p.h <= 40 && p.x >= 0 && p.x + p.w <= 960, `score between y = 10 and 40, it is at ${p.y} to ${p.y + p.h}`);
    g.near(p.w, p.h, 2, 'a score square is as wide as high');
    g.near(p.cy, b[0].cy, 1, 'the score is one row');
  }
}
// The game ends with this move and not before.
async function dies(g, s, dir, what) {
  g.eq(String(await head(g)), String(s.trail[0]), `still playing before it runs ${what}`);
  g.ok(!(await bar(g, 'magenta')), `no end before it runs ${what}`);
  await move(g, s, dir);
  await g.until(async () => bar(g, 'magenta'), 90);
}

check(24, async (g) => {
  for (const wait of [2, 60]) {
    await g.step(wait);
    g.ok(await bar(g, 'cyan'), 'cyan bar of 200 x 40 on the title screen');
    for (const c of ['red', 'orange', 'yellow', 'green', 'blue', 'magenta']) g.eq((await g.seen(c)).length, 0, `${c} on the title screen`);
  }
  await start(g);
});

check([7, 19, 26], async (g) => {
  const s = await start(g);
  await eat(g, s, 1);
  for (const c of ['cyan', 'orange', 'magenta']) g.eq((await g.seen(c)).length, 0, `${c} while playing`);
  for (const c of ['red', 'yellow', 'green']) for (const p of await g.seen(c))
    g.ok(p.x >= 80 && p.y >= 50 && p.x + p.w <= 880 && p.y + p.h <= 530, `${c} is on the board only`);
  await score(g, 1);
});

check([8, 9], async (g) => {
  const s = await start(g);
  for (const d of ['Right', 'Down', 'Down', 'Left', 'Left', 'Left', 'Up']) {
    await move(g, s, d);
    g.eq(String(await head(g)), String(s.trail[0]), `head after ${d}`);
    if (!s.eaten) await body(g, s);
  }
});

check(10, async (g) => {   // the speed, looked at in every step
  await start(g);
  let a = await head(g), last = 0; const at = [];
  for (let n = 1; n <= 50; n++) {
    await g.step(1);
    const b = await head(g);
    if (same(a, b)) continue;
    g.eq(String(b), String(plus(a, 'Right')), 'one cell at a time');
    at.push(n); a = b;
  }
  g.ok(at.length >= 6, `6 moves in 50 steps, got ${at.length}`);
  for (let i = 1; i < at.length; i++) g.near(at[i] - at[i - 1], 8, 1, 'steps from move to move');
  g.near(at[5] - at[0], 40, 1, 'steps for 5 moves');
});

check(10, async (g) => {   // the opposite key, in each direction, and hidden behind another key
  const s = await start(g);
  const against = async (key) => {
    await g.hold(key); await g.step(3); await g.release(key); await g.step(5);
    s.trail.unshift(plus(s.trail[0], s.dir));
    g.eq(String(await head(g)), String(s.trail[0]), `${key} does nothing while it moves ${s.dir}`);
  };
  await against('Left');
  await move(g, s, 'Up'); await against('Down');
  await move(g, s, 'Left'); await against('Right');
  await move(g, s, 'Down'); await against('Up');
  // moving down: Right and at once Up, before the next move
  for (const k of ['Right', 'Up']) { await g.hold(k); await g.step(2); await g.release(k); }
  await g.step(4);
  g.eq(String(await head(g)), String(plus(s.trail[0], 'Right')), 'Right, then Up before the next move: it turns right');
});

check([11, 12], async (g) => {   // twenty foods
  const s = await start(g);
  for (let n = 1; n <= 20; n++) {
    await eat(g, s, n);
    await score(g, s.eaten);
    if (n % 4) continue;
    await move(g, s, way(s)[0]);
    await move(g, s, way(s)[0]);
    await score(g, s.eaten);
    if (s.eaten === n) await body(g, s);
  }
});

check(11, async (g) => {   // chosen at random
  const first = [];
  for (let i = 0; i < 4; i++) {
    if (i) await g.restart();
    await g.press('Enter');
    await g.until(async () => (await g.seen('red')).length, 60);
    first.push(String(await food(g)));
  }
  g.ok(new Set(first).size > 1, `the first food is not always in the same cell: ${first.join(' / ')}`);
});

check([13, 25], async (g) => {   // the four edges, and a new game after each
  let s = await start(g);
  await eat(g, s, 2);
  for (const to of ['Right', 'Up', 'Left', 'Down']) {
    if (DIR[to][0] + DIR[s.dir][0] === 0 && DIR[to][1] + DIR[s.dir][1] === 0) {   // turn round in two moves
      const d = DIR[to][0] ? (s.trail[0][1] > 5 ? 'Up' : 'Down') : (s.trail[0][0] > 9 ? 'Left' : 'Right');
      await move(g, s, d);
    }
    while (on(plus(s.trail[0], to))) await move(g, s, to);
    await dies(g, s, to, `into the edge (${to})`);
    await g.step(60);
    g.ok(await bar(g, 'magenta'), 'the end screen stays until Enter');
    s = await start(g);
    g.ok(!(await bar(g, 'magenta')), 'no magenta bar in the new game');
  }
});

check(13, async (g) => {   // into the body
  const s = await start(g);
  await eat(g, s, 4);
  const [c, r] = s.trail[0], flat = DIR[s.dir][0] !== 0;
  // away from the edge first, then round a square of 2 x 2
  const turn = flat ? (r > 5 ? 'Up' : 'Down') : (c > 9 ? 'Left' : 'Right');
  await move(g, s, turn);
  const next = DIR[turn][0] ? (s.trail[0][1] > 5 ? 'Up' : 'Down') : (s.trail[0][0] > 9 ? 'Left' : 'Right');
  for (let i = 0; i < 4; i++) await move(g, s, turn);
  const back = { Up: 'Down', Down: 'Up', Left: 'Right', Right: 'Left' };
  await move(g, s, next);
  await move(g, s, back[turn]);
  await dies(g, s, back[next], 'into its body');
});

check(14, async (g) => {
  const s = await start(g);
  await move(g, s, 'Down');
  const look = async () => JSON.stringify([await g.seen('yellow'), await g.seen('green'), await g.seen('red')]);
  await g.press('P');
  const a = await look();
  for (let i = 0; i < 3; i++) { await g.step(25); g.eq(await look(), a, 'the picture while paused'); }
  const h = await head(g);
  await g.press('P');
  await sync(g);
  g.eq(String(await head(g)), String(plus(h, 'Down')), 'it goes on the way it went');
});

skip([18, 20, 21, 22], 'said of the other lines: every check looks for these colours at these places');
skip(23, 'how good the rest looks is for a person; that it has none of the seven colours is checked under 7 and 24');
skip([3, 30, 31, 32], 'nothing to see');
