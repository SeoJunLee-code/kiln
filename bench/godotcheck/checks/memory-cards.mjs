const SIX = ['red', 'orange', 'yellow', 'green', 'blue', 'magenta'];
const big = (list, w, h) => list.filter((p) => p.w >= w && p.h >= h);
const bar = async (g, colour) => big(await g.seen(colour), 200, 40)[0];

// The menu: the three buttons {green, blue, orange}, or null.
async function buttons(g) {
  const b = {};
  for (const c of ['green', 'blue', 'orange']) if (!(b[c] = big(await g.seen(c), 200, 50)[0])) return null;
  return b;
}
const toMenu = (g) => g.until(async () => buttons(g), 60);
async function menu(g) { await g.press('Enter'); return toMenu(g); }
const click = (g, p) => g.click(Math.round(p.cx), Math.round(p.cy));

// The cards just dealt, all face down, in reading order.
async function dealt(g, n) {
  await g.until(async () => { const c = await g.seen('cyan'); return c.length > 1 && !(await bar(g, 'green')); }, 90);
  await g.step(4);
  const cards = (await g.seen('cyan')).sort((a, b) => Math.abs(a.cy - b.cy) > 5 ? a.cy - b.cy : a.cx - b.cx);
  g.eq(cards.length, n, 'cards face down after dealing');
  return cards;
}
async function play(g, n = 6) { await click(g, (await toMenu(g)).green); return dealt(g, n); }

// The colour of every card; the patch must be the whole card.
async function faces(g, cards) {
  const f = cards.map(() => null);
  for (const c of ['cyan', ...SIX]) for (const p of f.includes(null) ? await g.seen(c) : []) {
    const i = cards.findIndex((k) => Math.abs(k.cx - p.cx) <= 3 && Math.abs(k.cy - p.cy) <= 3);
    g.ok(i >= 0, `nothing in ${c} but cards, there is some at ${p.cx}, ${p.cy}`);
    g.near(p.w, cards[i].w, 3, `width of a card in ${c}`);
    g.near(p.h, cards[i].h, 3, `height of a card in ${c}`);
    g.ok(p.area > p.w * p.h * 0.85, `a card is filled with ${c} all over`);
    f[i] = c;
  }
  return f;
}
const up = (f) => f.filter((c) => c !== 'cyan').length;
const isUp = async (g, card) => !(await g.seen('cyan')).some((p) => Math.abs(p.cx - card.cx) <= 3 && Math.abs(p.cy - card.cy) <= 3);
async function turn(g, card) {
  await click(g, card);
  await g.step(2);
  await g.until(async () => isUp(g, card), 20);
}
// Turns every card once, two at a time, and gives the colours. Pairs met on the way stay up.
async function order(g, cards, n = cards.length) {   // n: only the first so many
  const all = [];
  for (let i = 0; i < n; i += 2) {
    await click(g, cards[i]); await g.step(4); await turn(g, cards[i + 1]);
    await g.step(4);
    const f = await faces(g, cards);
    all.push(f[i], f[i + 1]);
    if (f[i] !== f[i + 1] && i + 2 < n) await g.step(70);
  }
  return all;
}
const isPairs = (g, f, colours) => {
  g.eq(new Set(f).size, colours, `colours on ${f.length} cards: ${f}`);
  for (const c of new Set(f)) { g.ok(SIX.includes(c), `a card is face up, it is ${c}`); g.eq(f.filter((x) => x === c).length, 2, `cards in ${c}`); }
};
// Knows the colours and finds the pairs that are still face down, all but `leave` cards. Gives the cards left.
async function solve(g, cards, f, leave = 0) {
  const now = await faces(g, cards), left = f.map((_, i) => i).filter((i) => now[i] === 'cyan');
  while (left.length > leave) {
    const a = left.shift(), b = left.splice(left.findIndex((i) => f[i] === f[a]), 1)[0];
    await turn(g, cards[a]); await turn(g, cards[b]);
  }
  return left.map((i) => cards[i]);
}
// The last card is up: all stay for 60 steps, then the end screen.
async function ending(g, cards) {
  await g.step(50);   // and about 5 since the click
  const f = await faces(g, cards);
  g.eq(up(f), cards.length, 'cards in view and face up until 60 steps after the last');
  await g.step(4);
  await g.until(async () => bar(g, 'magenta'), 14);
}
// A small game from the menu to just before its last two cards.
async function almost(g) {
  let cards, f, left = [];
  do {        // chance may turn the last pair up while looking: then once more
    cards = await play(g);
    f = await order(g, cards);
    if (f[4] !== f[5]) { await g.step(70); left = await solve(g, cards, f, 2); } else { await g.press('Escape'); }
  } while (!left.length);
  return { cards, f, left };
}

check([24, 26], async (g) => {
  for (const wait of [2, 60]) {
    await g.step(wait);
    g.ok(await bar(g, 'cyan'), 'cyan bar of 200 x 40 on the title screen');
    for (const c of SIX) g.eq((await g.seen(c)).length, 0, `${c} on the title screen`);
  }
  await menu(g);
  g.eq((await g.seen('cyan')).length, 0, 'cyan on the menu');
});

check([7, 19], async (g) => {
  const b = await menu(g), list = Object.values(b).sort((a, c) => a.y - c.y);
  for (const c in b) {
    g.eq(big(await g.seen(c), 40, 40).length, 1, `${c} buttons`);
    g.ok(b[c].area > b[c].w * b[c].h * 0.7, `the button is filled with ${c}`);
    const box = [b[c].x, b[c].y, b[c].x + b[c].w, b[c].y + b[c].h];
    g.ok((await g.seen('#000000', box)).length + (await g.seen('#FFFFFF', box)).length, `a name in black or white on the ${c} button`);
  }
  for (let i = 1; i < 3; i++) {
    g.ok(list[i].y >= list[i - 1].y + list[i - 1].h, 'the buttons are one above the other');
    g.ok(Math.abs(list[i].cx - list[0].cx) < 100, 'the buttons are in one column');
  }
  for (const c of ['red', 'yellow', 'magenta', 'cyan']) g.eq((await g.seen(c)).length, 0, `${c} on the menu`);
});

check(8, async (g) => {   // small, large, small, large; still large when opened again
  let b = await menu(g);
  await play(g, 6);
  for (const n of [12, 6, 12]) {
    await g.press('Escape');
    b = await toMenu(g);
    await click(g, b.blue);
    await g.step(5);
    await play(g, n);
  }
  await g.restart();
  await menu(g);
  await play(g, 12);
});

check(9, async (g) => {
  const b = await menu(g);
  await click(g, b.orange);
  await g.until(async () => (await g.seen('yellow')).length, 60);
  await g.step(4);
  const y = big(await g.seen('yellow'), 40, 30);
  g.eq(y.length, 1, 'yellow buttons on the help page');
  g.ok(y[0].w >= 100 && y[0].h >= 40, `the yellow button is at least 100 x 40, it is ${y[0].w} x ${y[0].h}`);
  for (const c of ['green', 'blue', 'orange', 'cyan', 'red', 'magenta']) g.eq((await g.seen(c)).length, 0, `${c} on the help page`);
  await click(g, y[0]);
  await toMenu(g);
  g.eq((await g.seen('yellow')).length, 0, 'yellow on the menu');
});

function layout(g, cards) {
  for (const p of cards) {
    g.ok(p.w >= 60 && p.h >= 60, `a card is at least 60 x 60, it is ${p.w} x ${p.h}`);
    g.ok(p.area > p.w * p.h * 0.85, 'a card face down is cyan all over');
    g.ok(p.x >= 1 && p.y >= 1 && p.x + p.w <= 959 && p.y + p.h <= 539, `a card is all in view, it is at ${p.x}, ${p.y}`);
    g.ok(cards.filter((q) => Math.abs(q.cy - p.cy) <= 2).length >= 2, 'the cards are in rows');
    for (const q of cards) if (q !== p)
      g.ok(Math.max(q.x - p.x - p.w, p.x - q.x - q.w, q.y - p.y - p.h, p.y - q.y - q.h) >= 10, `cards are 10 pixels apart: ${p.x}, ${p.y} and ${q.x}, ${q.y}`);
  }
}
check([10, 13], async (g) => {   // the large deal, to the end, and again
  await click(g, (await menu(g)).blue);
  await g.step(5);
  let cards = await play(g, 12);
  layout(g, cards);
  g.eq(up(await faces(g, cards)), 0, 'cards face up after dealing');
  const f = await order(g, cards);
  isPairs(g, f, 6);
  if (f[10] !== f[11]) await g.step(70);
  await solve(g, cards, f);
  await g.until(async () => bar(g, 'magenta'), 90);
  await g.press('Enter');
  cards = await dealt(g, 12);
  g.eq(up(await faces(g, cards)), 0, 'cards face up in the second game');
});

check([10, 13, 14, 25, 26], async (g) => {   // the small deal, to the end; Enter; Escape from a game
  await menu(g);
  const { cards: first, f, left } = await almost(g);
  let cards = first;
  layout(g, cards);
  isPairs(g, f, 3);
  await turn(g, left[0]);
  await g.step(70);
  g.eq(up(await faces(g, cards)), 5, 'cards face up before the last');
  await turn(g, left[1]);
  await ending(g, cards);
  await g.step(60);
  g.ok(await bar(g, 'magenta'), 'the end screen stays until Enter');
  await g.press('Enter');
  cards = await dealt(g, 6);
  g.ok(!(await bar(g, 'magenta')), 'no magenta bar in the new game');
  await turn(g, cards[0]);
  await g.press('Escape');
  await toMenu(g);
  g.eq((await g.seen('cyan')).length, 0, 'cards on the menu');
});

check(11, async (g) => {   // the order, game by game and each time it is opened
  // chance may deal the same twice, so only four in a row that are the same are wrong
  const differ = async (again, what) => {
    const got = [];
    while (got.length < 4 && new Set(got).size < 2) {
      if (got.length) await again();
      got.push(String(await order(g, await play(g), 4)));
    }
    g.ok(new Set(got).size > 1, `${what} gives another order: ${got.join(' / ')}`);
  };
  await menu(g);
  await differ(() => g.press('Escape'), 'a new game');
  await g.press('Escape');
  await differ(async () => { await g.restart(); await menu(g); }, 'opening the game again');
});

check([12, 14], async (g) => {   // clicks; Escape from the end screen
  await menu(g);
  let cards, f;
  for (;;) {   // a deal without a pair met while looking
    cards = await play(g);
    f = await order(g, cards);
    if (f[0] !== f[1] && f[2] !== f[3] && f[4] !== f[5]) break;
    await g.press('Escape');
  }
  await g.step(70);
  g.eq(up(await faces(g, cards)), 0, 'cards face up after three pairs that do not match');
  const mate = f.indexOf(f[0], 1), odd = [1, 2, 3, 4, 5].filter((i) => i !== mate);

  // one card, clicked again: still one card up, and it waits
  await turn(g, cards[0]);
  await click(g, cards[0]);
  await g.step(80);
  let now = await faces(g, cards);
  g.eq(now[0], f[0], 'the first card, clicked twice');
  g.eq(up(now), 1, 'cards face up after two clicks on one card');

  // a second that does not match: up for 60 steps, and clicks do nothing
  await turn(g, cards[odd[0]]);
  await click(g, cards[odd[1]]); await click(g, cards[0]);
  now = await faces(g, cards);
  g.eq(now[odd[0]], f[odd[0]], 'the second card');
  g.eq(up(now), 2, 'cards face up after clicks on a third card and on the first');
  await g.until(async () => !(await isUp(g, cards[0])) && !(await isUp(g, cards[odd[0]])), 80);
  await g.step(10);
  g.eq(up(await faces(g, cards)), 0, 'cards face up after they turned back');

  // the 60 steps
  await turn(g, cards[odd[1]]); await turn(g, cards[0]);
  if (f[odd[1]] !== f[0]) {
    await g.step(50);   // and about 5 since the click
    g.eq(up(await faces(g, cards)), 2, 'cards face up 55 steps after two that do not match');
    await g.step(12);
    g.eq(up(await faces(g, cards)), 0, 'cards face up 67 steps after two that do not match');
  }

  // a pair stays, and a click on it does nothing
  await turn(g, cards[0]); await turn(g, cards[mate]);
  await g.step(90);
  await click(g, cards[0]);
  await g.step(5);
  now = await faces(g, cards);
  g.ok(now[0] === f[0] && now[mate] === f[0] && up(now) === 2, `a pair stays face up: ${now}`);
  await turn(g, cards[odd[0]]);
  await g.step(80);
  g.eq(up(await faces(g, cards)), 3, 'cards face up: the pair and the next one');

  await turn(g, cards[f.indexOf(f[odd[0]], odd[0] + 1)]);
  await solve(g, cards, f);
  await g.until(async () => bar(g, 'magenta'), 90);
  await g.press('Escape');
  await toMenu(g);
  g.ok(!(await bar(g, 'magenta')), 'no magenta bar on the menu');
});

skip([18, 20, 21, 22], 'said of the other lines: every check looks for these colours at these places');
skip(23, 'how good the rest looks is for a person; that it has none of the seven colours is checked under 7, 9 and 24');
skip([3, 30, 31, 32], 'nothing to see');
