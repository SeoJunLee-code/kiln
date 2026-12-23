// Board: 20 x 11 cells of 40 pixels, top left (80, 60). Rows are 1 to 11 from the top, as in the request.
const midY = (row) => 80 + (row - 1) * 40;
const rowOf = (p) => Math.round((p.cy - 80) / 40) + 1;
const ROAD = [7, 8, 9, 10], RIVER = [2, 3, 4, 5];
const whole = (p) => p.x > 81 && p.x + p.w < 879;          // not cut off at the side of the board
const bar = async (g, colour) => (await g.seen(colour)).find((p) => p.w >= 200 && p.h >= 40);
const lives = async (g) => (await g.seen('blue')).length;

async function rows(g, colour, list) {
  const by = Object.fromEntries(list.map((r) => [r, []]));
  for (const p of (await g.seen(colour)).sort((a, b) => a.x - b.x)) {
    g.ok(by[rowOf(p)], `${colour} only in the rows ${list}, there is some at ${p.cx}, ${p.cy}`);
    by[rowOf(p)].push(p);
  }
  return by;
}
async function frog(g) {
  const f = await g.seen('green');
  g.eq(f.length, 1, 'frogs');
  return { ...f[0], row: rowOf(f[0]), half: f[0].w / 2 };
}
async function atStart(g, what) {
  const f = await frog(g);
  g.near(f.cx, 460, 4, `x of the frog in column 10, ${what}`);
  g.near(f.cy, 480, 4, `y of the frog in row 11, ${what}`);
  return f;
}
async function newFrog(g, left, what) {
  await g.until(async () => { const f = await g.seen('green'); return f.length === 1 && f[0].cy > 465; }, 150);
  g.eq(await lives(g), left, `lives after ${what}`);
  await atStart(g, `after ${what}`);
}
// How far the cars or logs of each row go in n steps, in pixels a step.
async function speeds(g, colour, list, n = 30) {
  const v = {};
  for (let tries = 0; tries < 8 && Object.keys(v).length < list.length; tries++) {
    const a = await rows(g, colour, list);
    await g.step(n);
    const b = await rows(g, colour, list);
    for (const r of list) for (const p of a[r].filter(whole)) {
      const q = b[r].filter(whole).sort((s, t) => Math.abs(s.x - p.x) - Math.abs(t.x - p.x))[0];
      if (q && Math.abs(q.x - p.x) < 100) v[r] = (q.x - p.x) / n;
    }
  }
  for (const r of list) g.ok(v[r] !== undefined, `${colour} moves in row ${r}`);
  return v;
}
async function start(g) {
  await g.press('Enter');
  await g.until(async () => (await g.seen('green')).length === 1 && !(await bar(g, 'magenta')) && !(await bar(g, 'cyan')), 60);
}
const play = async (g) => { await start(g); g.v = { ...(await speeds(g, 'red', ROAD)), ...(await speeds(g, 'orange', RIVER)) }; };

// ---- a player that crosses: looks at the screen, works out where cars and logs will be, and goes where goal() says
async function look(g, side) {   // side: 1 the road, -1 the river
  const f = await frog(g), at = side > 0 ? await rows(g, 'red', ROAD) : await rows(g, 'orange', RIVER);
  // one that is just coming in at the side is as long as the longest of its row
  const ends = Object.fromEntries(Object.entries(at).map(([row, ps]) => {
    const w = Math.max(...ps.map((p) => p.w));
    return [row, ps.map((p) => whole(p) ? [p.x, p.x + p.w] : p.x <= 81 ? [p.x + p.w - w, p.x + p.w] : [p.x, p.x + w])];
  }));
  const spot = (row, t) => ends[row].map(([a, b]) => [a + g.v[row] * t, b + g.v[row] * t]);
  const near = (row, x, t, by) => at[row] && spot(row, t).some(([a, b]) => x + f.half + by > a && x - f.half - by < b);
  const during = (t, n, test) => { for (let i = 0; i <= n; i += 4) if (!test(t + i)) return false; return true; };
  return {
    f,
    free: (row, x, t, n, by = 8) => during(t, n, (u) => !near(row, x, u, by)),                  // nothing comes near
    log: (row, x, t) => spot(row, t).some(([a, b]) => x - f.half - 6 >= a && x + f.half + 6 <= b),
  };
}
// goal(look, row, x, t): is this the place and the time to press Up for the last time? Presses it, unless press is false.
async function go(g, goal, press = true, to = 480) {   // to: about where that will be
  if ((await frog(g)).row > 6) {
    const f = await walk(g, 1, (l, row, x, t) => row === 6 || goal(l, row, x, t), press && ((f) => f.row > 6));
    if (f.row > 6) return f;
  }
  return walk(g, -1, goal, press && (() => true), to);
}
async function walk(g, side, goal, press, to) {
  let dir = 'Right';
  if (side < 0) {
    const f = await frog(g), n = f.row === 6 ? Math.round((to - f.cx) / 40) : 0;
    for (let i = 2; i < Math.abs(n); i++) { await g.press(n > 0 ? 'Right' : 'Left'); await g.step(8); }
  }
  for (let tries = 0; tries < 60; tries++) {
    const l = await look(g, side), seen = new Set();
    const ok = (row, x, t, n) => x > 104 && x < 856 && (row === 11 || row === 6 ? true
      : side > 0 ? ROAD.includes(row) && l.free(row, x, t, n) : row > 1 && row < 6 && l.log(row, x, t) && l.log(row, x + g.v[row] * n, t + n));
    let list = [{ row: l.f.row, x: l.f.cx, t: 0, path: [] }], found;
    for (let i = 0; i < list.length && i < 12000 && !found; i++) {
      const s = list[i], drift = RIVER.includes(s.row) ? g.v[s.row] : 0;
      if (goal(l, s.row, s.x, s.t)) { found = s.path; break; }
      if (s.t > 240) continue;
      for (const [key, dr, dx, n] of [['Up', -1, 0, 12], [null, 0, 0, 4], ['Left', 0, -40, 12], ['Right', 0, 40, 12]]) {
        const row = s.row + dr, t = s.t + n, x0 = s.x + dx;
        if (!ok(row, x0, s.t, n) || (dr && ROAD.includes(s.row) && !l.free(s.row, s.x, s.t, 12))) continue;
        const x = x0 + (RIVER.includes(row) ? g.v[row] : 0) * n, id = `${row} ${t} ${Math.round(x / 6)}`;
        if (seen.has(id)) continue;
        seen.add(id);
        list.push({ row, x, t, path: [...s.path, key] });
      }
    }
    if (found && !found.length) { if (press && press(l.f)) await g.press('Up'); return l.f; }
    if (!found) {   // nothing near enough: from the safe strip, try again from another column
      if (l.f.row !== 6) { await g.step(8); continue; }
      if (l.f.cx > Math.min(780, to + 200)) dir = 'Left'; else if (l.f.cx < Math.max(180, to - 200)) dir = 'Right';
      for (let i = 0; i < 3; i++) { await g.press(dir); await g.step(8); }
      continue;
    }
    // some of the way, then look again
    let hops = 0, row = l.f.row;
    for (const key of found) {
      if (key) { await g.hold(key); await g.step(3); await g.release(key); await g.step(9); if (key === 'Up') row--; if (row < 6) hops++; } else await g.step(4);
      if (hops >= 2) break;
    }
  }
  g.ok(false, 'found a way over the road and the river');
}
const homes = async (g) => (await g.seen('magenta')).filter((p) => rowOf(p) === 1).sort((a, b) => a.x - b.x);
const inside = (hs) => (l, row, x) => row === 2 && hs.some((h) => Math.abs(x - h.cx) < h.w / 2 - 4);
const between = (hs) => (l, row, x) => row === 2 && hs.every((h) => Math.abs(x - h.cx) > h.w / 2 + l.f.half + 4);

// An Up that must do nothing: the frog is still on its log, which carries it on.
async function stays(g, f, before, what) {
  await g.step(9);
  const b = await frog(g);
  g.eq(b.row, 2, `row of the frog after a hop ${what}`);
  g.near(b.cx, f.cx + g.v[2] * 12, 6, `x of the frog after a hop ${what}`);
  g.eq(await lives(g), 3, `lives after a hop ${what}`);
  g.eq((await homes(g)).length, before, `empty homes after a hop ${what}`);
}
// Waits in row 10 for a car. The life goes when the car is there, not before.
async function runOver(g, left) {
  await go(g, (l, row, x, t) => row === 11 && l.free(10, x, t, 24));
  await g.step(9);
  const f = await frog(g);
  g.eq(f.row, 10, 'row of the frog on the road');
  const v = g.v[10];
  const gap = async () => Math.min(2000, ...(await rows(g, 'red', ROAD))[10].map((p) => v > 0 ? f.x - p.x - p.w : p.x - f.x - f.w).filter((d) => d > -f.w));
  let d = await gap();
  for (let i = 0; i < 40 && d > 12; i++) { await g.step(Math.max(1, Math.floor((Math.min(d, 200) - 8) / Math.abs(v)))); d = await gap(); }
  g.eq(await lives(g), left, `lives while the car is still ${d} pixels away`);
  await g.step(Math.ceil((d + 10) / Math.abs(v)));
  if (left > 1) await newFrog(g, left - 1, 'a car');
}

check(22, async (g) => {
  for (const wait of [2, 60]) {
    await g.step(wait);
    g.ok(await bar(g, 'cyan'), 'cyan bar of 200 x 40 on the title screen');
    for (const c of ['red', 'orange', 'yellow', 'green', 'blue', 'magenta']) g.eq((await g.seen(c)).length, 0, `${c} on the title screen`);
  }
  await start(g);
});

check([7, 11, 12, 17, 24], async (g) => {   // a new game
  await start(g);
  await atStart(g, 'in a new game');
  for (const c of ['cyan', 'yellow']) g.eq((await g.seen(c)).length, 0, `${c} in a new game`);
  const b = await g.seen('blue');
  g.eq(b.length, 3, 'lives');
  for (const p of b) {
    g.ok(p.y >= 10 && p.y + p.h <= 50, `lives between y = 10 and 50, one is at ${p.y} to ${p.y + p.h}`);
    g.near(p.w, p.h, 2, 'a life is as wide as high');
  }
  const h = (await g.seen('magenta')).sort((a, c) => a.x - c.x);
  g.eq(h.length, 5, 'empty homes, and nothing else in magenta');
  for (const p of h) {
    g.ok(p.w >= 40 && p.w <= 60, `a home is 40 to 60 wide, it is ${p.w}`);
    g.ok(p.x >= 80 && p.x + p.w <= 880 && p.y >= 60 && p.y + p.h <= 100, `a home is in row 1, it is at ${p.x}, ${p.y}, ${p.w} x ${p.h}`);
  }
  for (let i = 1; i < 5; i++) g.near(h[i].cx - h[i - 1].cx, (h[4].cx - h[0].cx) / 4, 4, 'from home to home');
  g.near(h[0].x - 80, 880 - h[4].x - h[4].w, 8, 'room left and right of the homes');
  g.ok(h[4].cx - h[0].cx >= 480, 'the homes are spread over the row');
});

check(8, async (g) => {
  await start(g);
  let f = await atStart(g, 'in a new game');
  g.ok(f.w >= 24 && f.w <= 36 && f.h >= 24 && f.h <= 36, `the frog is 24 to 36 wide and high, it is ${f.w} x ${f.h}`);
  const hop = async (key, dx, dy, hold = 0) => {
    const from = f;
    await g.hold(key);
    await g.step(10);
    for (const n of hold ? [0, hold] : [0]) {
      await g.step(n);
      f = await frog(g);
      g.near(f.cx, from.cx + dx, 2, `x, ${key} down for ${10 + n} steps`);
      g.near(f.cy, from.cy + dy, 2, `y, ${key} down for ${10 + n} steps`);
    }
    await g.release(key);
    await g.step(1);
  };
  await hop('Left', -40, 0, 50);
  await hop('Right', 40, 0, 50);
  g.v = { ...(await speeds(g, 'red', ROAD)), ...(await speeds(g, 'orange', RIVER)) };
  await go(g, (l, row, x, t) => row === 11 && l.free(10, x, t, 52), false);
  await hop('Up', 0, -40, 20);
  await hop('Down', 0, 40);
  await hop('Down', 0, 0);
  for (let i = 0; i < 9; i++) await hop('Left', -40, 0);
  await hop('Left', 0, 0);
  await g.step(5);
  for (let i = 0; i < 19; i++) await g.press('Right'), await g.step(8);
  f = await frog(g);
  g.near(f.cx, 860, 4, 'x after 19 times Right from column 1');
  await hop('Right', 0, 0);
  g.eq(await lives(g), 3, 'lives');
});

// Sizes, gaps, speeds and directions, for as long as a car takes over the whole board.
async function traffic(g, colour, list, [w0, w1], [h0, h1], [gap0, gap1]) {
  await start(g);
  const v = await speeds(g, colour, list, 60), s = Math.abs(v[list[0]]) * 60;
  g.ok(s >= 39 && s <= 121, `${colour} goes 40 to 120 pixels a second, it goes ${s}`);
  for (const r of list) {
    g.near(Math.abs(v[r]) * 60, s, 2.5, `speed of row ${r}, as in row ${list[0]}`);
    if (r > list[0]) g.ok(v[r] * v[r - 1] < 0, `rows ${r - 1} and ${r} go opposite ways`);
  }
  const n = Math.ceil(1100 / s * 60 / 16);
  let old;
  for (let i = 0; i < 16; i++) {
    const now = await rows(g, colour, list);
    for (const r of list) {
      g.ok(now[r].length, `${colour} in row ${r} after ${i * n} steps`);
      now[r].forEach((p, k) => {
        g.ok(p.h >= h0 && p.h <= h1, `${colour} is ${h0} to ${h1} high, it is ${p.h}`);
        g.ok(p.w <= w1 && (p.w >= w0 || !whole(p)), `${colour} is ${w0} to ${w1} long, it is ${p.w}`);
        g.near(p.cy, midY(r), 8, `${colour} in the middle of row ${r}`);
        if (k) {
          const gap = p.x - now[r][k - 1].x - now[r][k - 1].w;
          g.ok(gap >= gap0 - 1.5 && gap <= gap1 + 1.5, `gap in row ${r} from ${gap0} to ${gap1}, it is ${gap}`);
        }
        if (old && whole(p) && p.x - v[r] * n > 90 && p.x + p.w - v[r] * n < 870)
          g.ok(old[r].some((q) => Math.abs(p.x - v[r] * n - q.x) <= 3), `row ${r} keeps its speed`);
      });
    }
    old = now;
    await g.step(n);
  }
}
check(9, (g) => traffic(g, 'red', ROAD, [60, 100], [24, 36], [160, 800]));
check(10, (g) => traffic(g, 'orange', RIVER, [120, 200], [24, 38], [80, 160]));

check([7, 10], async (g) => {   // on the river: beside a log, on a log, off the board with it
  await play(g);
  await go(g, (l, row) => row === 6, false);
  await g.step(90);
  g.eq((await frog(g)).row, 6, 'row of the frog, on the safe strip');
  g.eq(await lives(g), 3, 'lives, on the safe strip');
  await go(g, (l, row, x, t) => row === 6 && l.free(5, x, t, 12, 6));
  await newFrog(g, 2, 'a hop into the water');

  await go(g, (l, row) => row === 5, false);
  const v = g.v[5], a = await frog(g);
  await g.step(30);
  const b = await frog(g);
  g.near(b.cx - a.cx, v * 30, 2, 'the log carries the frog in 30 steps');
  g.near(b.cy, a.cy, 1, 'y of the frog on the log');
  const way = v > 0 ? 880 - b.cx : b.cx - 80;
  await g.step(Math.floor((way - 24) / Math.abs(v)));
  g.eq((await frog(g)).row, 5, 'row of the frog just before the side of the board');
  g.eq(await lives(g), 2, 'lives just before the side of the board');
  await g.step(Math.ceil(64 / Math.abs(v)));
  await newFrog(g, 1, 'being carried off the board');
});

check(11, async (g) => {   // the bank, an empty home, a filled one
  await play(g);
  const h = await homes(g);
  await stays(g, await go(g, between(h)), 5, 'against the bank');
  const f = await go(g, inside(h));
  await newFrog(g, 3, 'filling a home');
  const y = await g.seen('yellow'), into = h.find((p) => Math.abs(p.cx - f.cx) < p.w / 2);
  g.eq(y.length, 1, 'yellow homes');
  g.near(y[0].cx, into.cx, 2, 'x of the filled home');
  g.near(y[0].w, into.w, 2, 'width of the filled home');
  g.near(y[0].cy, into.cy, 2, 'y of the filled home');
  g.eq((await homes(g)).length, 4, 'empty homes');
  await stays(g, await go(g, inside(y), true, y[0].cx), 4, 'into the filled home');
});

check([9, 12, 23], async (g) => {   // three cars, and a new game from the beginning
  await play(g);
  await go(g, inside(await homes(g)));
  await newFrog(g, 3, 'filling a home');
  for (const left of [3, 2, 1]) await runOver(g, left);
  await g.until(async () => bar(g, 'magenta'), 150);
  await g.step(60);
  g.ok(await bar(g, 'magenta'), 'the end screen stays until Enter');
  await start(g);
  await atStart(g, 'in the second game');
  g.eq(await lives(g), 3, 'lives in the second game');
  g.eq((await homes(g)).length, 5, 'empty homes in the second game');
  g.eq((await g.seen('yellow')).length, 0, 'filled homes in the second game');
});

check(12, async (g) => {   // all five homes
  await play(g);
  const h = (await homes(g)).sort((a, b) => Math.abs(a.cx - 480) - Math.abs(b.cx - 480));
  for (let n = 1; n <= 5; n++) {
    g.ok(!(await bar(g, 'magenta')), `no end with ${n - 1} homes filled`);
    await go(g, inside([h[n - 1]]), true, h[n - 1].cx);
    if (n < 5) { await newFrog(g, 3, `home ${n}`); g.eq((await g.seen('yellow')).length, n, 'filled homes'); }
  }
  await g.until(async () => bar(g, 'magenta'), 150);
});

skip([16, 18, 19, 20], 'said of the other lines: every check looks for these colours at these places');
skip(21, 'how good the rest looks is for a person; that it has none of the seven colours is checked under 7 and 22');
skip([3, 28, 29, 30], 'nothing to see');
