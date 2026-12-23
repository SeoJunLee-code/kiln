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
// Walking by the map: metres at 3 m a second, quarter turns at 90 degrees a second.
const L = 'Left', R = 'Right';
const turn = async (g, key, degrees = 90) => { await g.hold(key); await g.step(Math.round(degrees * 60 / 90)); await g.release(key); };
const walk = async (g, m, key = 'Up') => { await g.hold(key); await g.step(Math.round(m * 20)); await g.release(key); };
const go = async (g, way) => { for (const s of way) await (typeof s === 'number' ? walk(g, s) : turn(g, s)); };
const TO_KEY = [4, R, 4, R, 4, L, 4, L, 12, L, 4, L, 4, R, 4, R];       // from S to 4 metres before the middle of K, looking east at it
const KEY_TO_DOOR = [L, L, 4, L, 4, L, 4, R, 4, R, 4, L, 4, L];         // from K to 3 metres before the opening of D, looking east at it
const TO_DOOR = [4, R, 4, R, 4, L, 4, L, 8, R, 4, L];                   // the same place straight from S
const HUD = [880, 0, 960, 70], VIEW = [0, 0, 879, 540];                 // the square that shows the key; the rest
const seeKey = async (g) => { const p = await g.seen('yellow'); g.eq(p.length, 1, 'yellow patches 4 metres before the key'); return p[0]; };
const seeDoor = async (g, when) => { const p = await g.seen('red'); g.eq(p.length, 1, `red patches ${when}`); return p[0]; };
const hud = async (g) => {
  const s = await one(g, HEX.yellow, 'the yellow square at the top right', HUD);
  g.near(s.w, 30, 1, 'width of the square that shows the key'); g.near(s.h, 30, 1, 'its height');
  g.ok(s.area >= 0.95 * s.w * s.h, 'it is filled all over');
  g.ok([900, 885].some((x) => Math.abs(s.x - x) <= 1.5) && [20, 5].some((y) => Math.abs(s.y - y) <= 1.5), `it is at (900, 20), its corner is at ${s.x}, ${s.y}`);
};
// pixels per metre at 1 metre, from how far a point at u (from the middle) goes to v in a turn of so many degrees to the right
const focal = (u, v, degrees) => {
  let lo = 150, hi = 2000;
  for (let i = 0; i < 40; i++) {
    const f = (lo + hi) / 2;
    if (f * Math.tan(Math.atan(u / f) - degrees * Math.PI / 180) > v) lo = f; else hi = f;
  }
  return lo;
};

check([38, 40], title);

check([22, 23, 25, 33], async (g) => { // from S there are only walls to be seen: nothing shows through them
  await start(g);
  for (const way of ['east', 'south', 'west', 'north']) {
    await none(g, ALL, `from S looking ${way}`);
    await turn(g, R);
  }
  await walk(g, 5);
  await none(g, ALL, 'at the wall at the end of the first passage');
});

check([7, 22, 26], async (g) => { // the key is where the map has it, large enough, at the height of the eyes
  await start(g);
  await go(g, TO_KEY);
  await none(g, ['red', 'green', 'cyan', 'blue', 'magenta'], 'at the key');
  const a = await seeKey(g);
  g.near(a.cx, 480, 45, 'x of the key straight ahead');
  g.near(a.cy, 270, 40, 'y of the key, at the height of the eyes');
  await turn(g, R, 15);
  const b = await seeKey(g);
  const f = focal(a.cx - 480, b.cx - 480, 15);
  g.ok(f > 200 && f < 1200, `Right turns the view to the right, 90 degrees a second: the key went from x ${a.cx.toFixed(0)} to ${b.cx.toFixed(0)}`);
  const size = Math.max(a.w, a.h) * 4 / f;
  g.ok(size >= 0.36 && size < 1.5, `the key is at least 0.4 metres in size, it looks like ${size.toFixed(2)}`);
  await turn(g, L, 15);
  await walk(g, 2);
  const c = await seeKey(g);
  g.near(c.cy, 270, 60, 'y of the key from 2 metres: still at the height of the eyes');
  g.near(Math.max(c.w, c.h) / Math.max(a.w, a.h), 2, 0.4, 'the key from 2 metres is twice as large as from 4: it is in the middle of its cell');
});

check(24, async (g) => { // turning: a whole turn in 4 seconds, either way
  await start(g);
  await go(g, TO_KEY);
  const a = await seeKey(g);
  for (const key of [R, L]) {
    await turn(g, key, 180);
    await none(g, ['yellow'], `after half a turn with ${key}`);
    await turn(g, key, 180);
    g.near((await seeKey(g)).cx, a.cx, 30, `x of the key after a whole turn of 4 s with ${key}`);
  }
  await turn(g, L, 15);
  g.ok((await seeKey(g)).cx > a.cx + 40, 'Left turns to the left: the key goes to the right');
});

check([26, 33], async (g) => { // taking it
  await start(g);
  await go(g, TO_KEY);
  await walk(g, 2.4);
  g.eq((await g.seen('yellow', HUD)).length, 0, 'no square before the player is in the cell of the key');
  g.eq((await g.seen('yellow', VIEW)).length, 1, 'the key is there until the player is in its cell');
  await walk(g, 1.3);
  await hud(g);
  await g.step(30);
  for (let i = 0; i < 4; i++) { g.eq((await g.seen('yellow', VIEW)).length, 0, 'yellow in the maze after the key is taken'); await turn(g, R); }
  await go(g, [L, L, 5]);
  g.eq((await g.seen('yellow')).length, 1, 'yellow away from the cell of the key: the square alone');
  await go(g, [L, L]);
  g.eq((await g.seen('yellow', VIEW)).length, 0, 'the key has not come back');
});

check([24, 27, 23], async (g) => { // the door: its size, the height of the eyes, the speed of walking
  await start(g);
  await go(g, TO_DOOR);
  const a = await seeDoor(g, '3 metres before the door');
  g.near(a.cx, 480, 50, 'x of the door straight ahead');
  g.near(a.h / a.w, 1.25, 0.08, 'the door fills the opening, 2 metres wide and 2.5 high: height by width');
  g.near((a.y + a.h - 270) / a.w * 2, 1.6, 0.2, 'metres from the foot of the door up to the eyes');
  g.ok(a.area >= 0.93 * a.w * a.h, 'the door is red all over');
  await turn(g, R, 10);
  const t = await seeDoor(g, 'after a turn of 10 degrees');
  const f = focal(a.x + a.w - 480, t.x + t.w - 480, 10);
  await turn(g, L, 10);
  const far = (p) => 2 * f / p.w;
  g.near(far(a), 3, 0.6, 'metres to the door from the middle of the cell two cells before it');
  await walk(g, 1);
  const b = await seeDoor(g, 'one metre on');
  g.near(far(a) - far(b), 1, 0.13, 'metres walked with Up in 1/3 s');
  await walk(g, 1, 'Down');
  const c = await seeDoor(g, 'one metre back');
  g.near(far(c) - far(b), 1, 0.13, 'metres walked with Down in 1/3 s');
});

check(27, async (g) => { // without the key the door is a wall
  await start(g);
  await go(g, TO_DOOR);
  await walk(g, 10);
  const a = await seeDoor(g, 'after walking against the door without the key for 2 s');
  g.ok(a.w > 800, 'the player stands close to the door');
  await g.step(60);
  await turn(g, R);
  await none(g, ['green'], 'beside the closed door');
  await turn(g, L);
  await walk(g, 1, 'Down');
  const b = await seeDoor(g, 'one metre back from the door');
  g.ok(b.w > 300 && b.w < 960, 'the player is still in front of it');
});

check([25, 7], async (g) => { // every passage walked too far and the first at a slant: the walls hold, and lead the player along
  await start(g);
  await walk(g, 5, 'Down');
  await turn(g, L, 30);
  await walk(g, 9);
  await turn(g, R, 30);
  await go(g, [R, 7, R, 7, L, 3.4, L, 15, L, 7, L, 7, R, 7, R]);
  const k = await one(g, 'yellow', 'the key, seen after walking against walls all the way');
  g.ok(k.cx > 480, 'the key is a little to the right for a player at the north wall');
  await go(g, [7]);
  await hud(g);
});

check([27, 28, 39, 40], async (g) => { // with the key: the door opens, the pillar, the way out, a new game
  await start(g);
  await go(g, [...TO_KEY, 4]);
  await hud(g);
  await go(g, KEY_TO_DOOR);
  await seeDoor(g, 'before the player who has the key comes against it');
  await none(g, ['green', 'magenta', 'cyan'], 'before the closed door');
  await walk(g, 4);
  await g.step(60);
  await none(g, ['red'], 'after the player with the key came against the door');
  await turn(g, R);
  await none(g, ['red'], 'in the opening of the door');
  await hud(g);
  const p = await one(g, 'green', 'the pillar');
  g.near(p.cx, 480, 100, 'x of the pillar in the middle of E');
  g.ok(p.h > 1.5 * p.w, 'the pillar is higher than wide');
  await walk(g, 0.6);
  await none(g, ['magenta'], 'before the player is in E');
  const q = await one(g, 'green', 'the pillar');
  g.near(q.w / p.w, 2 / 1.4, 0.3, 'the pillar is 2 metres away, then 1.4: how much wider it looks');
  await walk(g, 1);
  await g.step(10);
  await bar(g, 'magenta', 'in the cell E');
  await none(g, ['cyan'], 'on the end screen');
  await g.step(120);
  await bar(g, 'magenta', '2 s later');
  // a new game: at S again, looking east, without the key, the door closed
  await start(g);
  await none(g, ALL, 'at the start of the new game');
  await go(g, TO_KEY);
  g.near((await seeKey(g)).cx, 480, 45, 'x of the key in the new game');
  await go(g, [L, L, L, 4, L, 4, R, 4, R, 4, L, 4, L, 3.4]);
  await seeDoor(g, 'in the new game');
  await turn(g, R);
  await none(g, ['green'], 'beside the closed door in the new game');
});

skip([3, 32, 34, 35, 36, 37], 'taste, or how the page is to be read');
skip([44, 45, 46], 'nothing of the picture');
