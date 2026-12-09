// Screen checks for sealed spec S4, "Life board" (proof/compare/sealed/S4.md, "Screen pass checks").
//
// Written from the spec alone. Input is keys, clicks and pointer moves; output is what the
// screen shows: the board is found as a grid of equal cells (Seen.lattice), a cell is alive when
// its colour is clearly not the colour every cell has on the empty board the program opens with,
// counters and buttons are found by the words a person reads on them.
import { Unseen, colorDistance } from '../../../src/prove.ts';
import type { Checks, Item, Player, Seen, Verdict } from '../../../src/prove.ts';

// ------------------------------------------------------------------ reading the screen

/** The board as a person sees it: a grid of cells, pixels. */
interface Board { cols: number; rows: number; x0: number; y0: number; dx: number; dy: number; w: number; h: number; mid(c: number, r: number): [number, number] }
/** What a row needs: the board, the dead colour (every cell on the empty board at the start). */
interface Ctx { b: Board; dead: string }

/** A cell is alive when its colour is at least this far (0..441) from the dead colour: "clearly different". */
const ALIVE = 40;
/** A line between cells: its colour at least this far from the dead cells' (visible, if thin). */
const LINE = 10;

const invisible = (c: string): boolean => /^(transparent|none)$/i.test(c) || /^rgba\(.*,\s*0(\.0+)?\s*\)$/i.test(c) || /^hsla\(.*,\s*0(\.0+)?\s*\)$/i.test(c);
const inBox = (b: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

function boardOf(s: Seen): Board | undefined {
  const l = s.lattice(16);
  if (!l) return undefined;
  // Seen.lattice takes the pitch from positions rounded to a quarter pixel, which drifts by
  // several pixels across 40 columns (and can count one column too many); take the cells of the
  // size it found and work out the grid again from their exact places.
  const same = s.shapes().filter((i) => Math.abs(i.w - l.w) < 0.3 && Math.abs(i.h - l.h) < 0.3 && i.x >= l.x - 1 && i.y >= l.y - 1
    && i.x <= l.x + (l.cols + 1) * l.dx && i.y <= l.y + (l.rows + 1) * l.dy);
  const axis = (v: number[], size: number, n0: number, d0: number): [number, number, number] => {
    const u: number[] = [];
    for (const a of [...v].sort((p, q) => p - q)) if (!u.length || a - u[u.length - 1] > 0.5) u.push(a);
    const d = u.slice(1).map((a, i) => a - u[i]).filter((g) => g > size * 0.5).sort((p, q) => p - q);
    if (!d.length) return [u[0] ?? 0, n0, d0];
    const pitch = d[Math.floor(d.length / 2)];
    return [u[0], Math.round((u[u.length - 1] - u[0]) / pitch) + 1, pitch];
  };
  const [x0, cols, dx] = axis(same.map((i) => i.x), l.w, l.cols, l.dx), [y0, rows, dy] = axis(same.map((i) => i.y), l.h, l.rows, l.dy);
  return { cols, rows, x0, y0, dx, dy, w: l.w, h: l.h, mid: (c, r) => [x0 + c * dx + l.w / 2, y0 + r * dy + l.h / 2] };
}

/** The colour seen at a pixel: the top shape there that is not text and not see-through, else the background. */
function colorAt(s: Seen, x: number, y: number): string {
  const it = s.items;
  for (let i = it.length; i--;) {
    const a = it[i];
    if (a.kind === 'text' || a.depth !== undefined || invisible(a.color)) continue;
    if (inBox(a, x, y)) return a.color;
  }
  return s.background;
}

/** The colour seen at the middle of every cell, row by row (one pass over the drawn things). */
function cellColors(s: Seen, b: Board): string[] {
  const out = new Array<string>(b.cols * b.rows).fill(s.background);
  const mx0 = b.x0 + b.w / 2, my0 = b.y0 + b.h / 2;
  for (const a of s.items) {
    if (a.kind === 'text' || a.depth !== undefined || invisible(a.color)) continue;
    const c0 = Math.max(0, Math.ceil((a.x - mx0) / b.dx - 1e-9)), c1 = Math.min(b.cols - 1, Math.ceil((a.x + a.w - mx0) / b.dx - 1e-9) - 1);
    const r0 = Math.max(0, Math.ceil((a.y - my0) / b.dy - 1e-9)), r1 = Math.min(b.rows - 1, Math.ceil((a.y + a.h - my0) / b.dy - 1e-9) - 1);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out[r * b.cols + c] = a.color;
  }
  return out;
}

function modeOf(xs: string[]): string {
  const n = new Map<string, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0][0];
}

/** The live cells on the screen, as "c,r", sorted. */
function liveOf(s: Seen, x: Ctx): string[] {
  const col = cellColors(s, x.b), out: string[] = [];
  col.forEach((k, i) => { if (colorDistance(k, x.dead) >= ALIVE) out.push(`${i % x.b.cols},${Math.floor(i / x.b.cols)}`); });
  return out;
}
const key = (c: number, r: number): string => `${c},${r}`;
const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join(' ') === [...b].sort().join(' ');
const show = (cells: string[], max = 8): string => (cells.length === 0 ? 'none' : cells.length <= max ? cells.map((k) => `(${k})`).join(' ') : `${cells.length} cells, e.g. ${cells.slice(0, max).map((k) => `(${k})`).join(' ')}`);
const xy = (k: string): [number, number] => k.split(',').map(Number) as [number, number];

const panel = (s: Seen): string => JSON.stringify(s.read().replace(/\n/g, ' | ').slice(0, 220));

// counters, as a person would read them ("Generation 3", "Generation: 3", "Gen 3")
function numberBy(s: Seen, res: RegExp[]): number | undefined {
  for (const re of res) for (const t of s.texts()) { const m = re.exec(t.text!); if (m) return +m[1]; }
  return undefined;
}
const genOf = (s: Seen): number | undefined => numberBy(s, [/\bgen(?:eration)?\b\s*[:=#]?\s*(\d+)/i, /(\d+)\s*(?:st|nd|rd|th)?\s*gen(?:eration)?\b(?!\s*(?:s\b|\/|per))/i]);
const aliveOf = (s: Seen): number | undefined => numberBy(s, [/\b(?:alive|live|living)\b\s*(?:cells?)?\s*[:=]?\s*(\d+)/i, /(\d+)\s*(?:cells?\s*)?(?:alive|live|living)\b/i]);
const speedOf = (s: Seen): number | undefined => numberBy(s, [/\bspeed\b\D{0,8}?(\d+)/i, /\b(?:rate|gps)\b\D{0,8}?(\d+)/i, /per\s*s(?:ec(?:ond)?)?\b\s*[:=]?\s*(\d+)/i, /(\d+)\s*(?:gen(?:eration)?s?\s*)?(?:\/\s*s(?:ec(?:ond)?)?\b|per\s*s(?:ec(?:ond)?)?\b|gps\b)/i]);
function cellOf(s: Seen): [number, number] | undefined {
  for (const t of s.texts()) { const m = /\bcell\b\s*[:=]?\s*\(?\s*(\d+)\s*[,;\s]\s*(\d+)/i.exec(t.text!); if (m) return [+m[1], +m[2]]; }
  return undefined;
}
const stableOn = (s: Seen): boolean => s.texts().some((t) => /\bstable\b/i.test(t.text!));

// buttons, by the name on them
const NAME: Record<string, RegExp> = {
  Play: /\bplay\b/i, Pause: /\bpause\b/i, Step: /\bstep\b/i, Clear: /\bclear\b/i, Random: /\brandom\b/i,
  Slower: /\bslower\b/i, Faster: /\bfaster\b/i, Undo: /\bundo\b/i, Glider: /\bglider\b/i, Blinker: /\bblinker\b/i, Block: /\bblock\b/i,
};
const TEN = ['Play', 'Step', 'Clear', 'Random', 'Slower', 'Faster', 'Undo', 'Glider', 'Blinker', 'Block'];
type Btn = Item & { label?: string };
/** The button with this name on it. Buttons of the board (no label) are not candidates. */
function buttonOf(s: Seen, name: string): Btn | undefined {
  const re = NAME[name];
  const list = s.buttons().filter((b) => b.label && re.test(b.label));
  if (list.length) return list.sort((a, b) => a.label!.length - b.label!.length)[0];
  // A name drawn over a button that buttons() did not pair with it (the text's middle just outside).
  const t = s.texts().find((t) => re.test(t.text!));
  if (!t) return undefined;
  return s.buttons().find((b) => t.x < b.x + b.w && b.x < t.x + t.w && t.y < b.y + b.h && b.y < t.y + t.h);
}
const labels = (s: Seen): string => s.buttons().filter((b) => b.label).map((b) => b.label).join(', ') || 'none with words';

/** Click the button with this name; throws (the row fails) when the screen has none. */
function press(p: Player, name: string, wait = 0.15): void {
  const b = buttonOf(p.screen(), name);
  if (!b) throw new Unseen(`no button reading ${name} on the screen (buttons: ${labels(p.screen())})`);
  p.click(b);
  p.wait(wait);
}
function clickCell(p: Player, x: Ctx, c: number, r: number, wait = 0.15): void {
  p.click(...x.b.mid(c, r));
  p.wait(wait);
}

/** Everything drawn on and just around a button (its look), minus the counters and the board. */
function lookOf(s: Seen, b: Item, x?: Ctx): string {
  const mx = Math.max(8, b.h * 0.5), my = Math.max(4, b.h * 0.3), r = { x: b.x - mx, y: b.y - my, w: b.w + 2 * mx, h: b.h + 2 * my };
  const onBoard = (i: Item): boolean => !!x && inBox({ x: x.b.x0, y: x.b.y0, w: x.b.cols * x.b.dx, h: x.b.rows * x.b.dy }, i.x + i.w / 2, i.y + i.h / 2) && i.w < x.b.dx * 2;
  return s.items.filter((i) => i.x < r.x + r.w && r.x < i.x + i.w && i.y < r.y + r.h && r.y < i.y + i.h && !onBoard(i)
    && !(i.kind === 'text' && /\b(gen|generation|alive|live|cell|speed|stable)\b/i.test(i.text!)))
    .map((i) => `${i.kind}|${i.color}|${Math.round(i.x)},${Math.round(i.y)},${Math.round(i.w)},${Math.round(i.h)}|${i.text ?? ''}`).sort().join(';');
}

/** The program as it opens, after a moment: the board (any size of at least 4x4) and the dead colour. */
function start(p: Player, wait = 0.3): Ctx {
  p.wait(wait);
  const s = p.screen(), b = boardOf(s);
  if (!b) throw new Unseen(`no board of cells on the screen after opening; it shows: ${panel(s)}`);
  return { b, dead: modeOf(cellColors(s, b)) };
}

/** Let time go by until the screen shows `see`, looking every `every` s (cheaper than every frame), at most `seconds`. */
function waitFor(p: Player, see: (s: Seen) => boolean, seconds: number, every = 0.1): boolean {
  const end = p.seconds + seconds;
  if (see(p.screen())) return true;
  while (p.seconds < end) { p.wait(every); if (see(p.screen())) return true; }
  return false;
}

// ------------------------------------------------------------------ setups shared by rows

const LINE_AT: [number, number] = [10, 10];
type Res = { ok: boolean; why: string };

/** A horizontal or vertical line of three starting at (c,r)? Gives its direction. */
function lineAt(cells: string[], c: number, r: number): 'h' | 'v' | undefined {
  if (sameSet(cells, [key(c, r), key(c + 1, r), key(c + 2, r)])) return 'h';
  if (sameSet(cells, [key(c, r), key(c, r + 1), key(c, r + 2)])) return 'v';
  return undefined;
}
function rotated(dir: 'h' | 'v', c: number, r: number): string[] {
  return dir === 'h' ? [key(c + 1, r - 1), key(c + 1, r), key(c + 1, r + 1)] : [key(c - 1, r + 1), key(c, r + 1), key(c + 1, r + 1)];
}

/** A blinker on the board: stamped with the Blinker button, or (if that does not give one) clicked in by hand. */
function blinker(p: Player, x: Ctx): { p: Player; dir: 'h' | 'v'; how: string } | { p: Player; why: string } {
  const [c, r] = LINE_AT, q = p.fork();
  let stamped = 'no Blinker button';
  if (buttonOf(q.screen(), 'Blinker')) {
    press(q, 'Blinker');
    clickCell(q, x, c, r);
    const live = liveOf(q.screen(), x), dir = lineAt(live, c, r);
    if (dir) { p.dispose(); return { p: q, dir, how: `Blinker stamped at (${c},${r})` }; }
    stamped = `the Blinker stamp gave ${show(live)}`;
  }
  q.dispose();
  for (let i = 0; i < 3; i++) clickCell(p, x, c + i, r);
  const live = liveOf(p.screen(), x);
  if (lineAt(live, c, r) !== 'h') return { p, why: `${stamped}; clicking (${c},${r}) (${c + 1},${r}) (${c + 2},${r}) by hand gave ${show(live)}` };
  return { p, dir: 'h', how: `line clicked in by hand (${stamped})` };
}

/** Check 6: Step twice turns the line upright and back, Generation 2. `step` presses Step (button or key). */
function check6(p0: Player, x: Ctx, step: (p: Player) => void, stepName: string): { p: Player; r: Res } {
  const bl = blinker(p0, x), p = bl.p;
  if ('why' in bl) return { p, r: { ok: false, why: `could not get a line of three on the board: ${bl.why}` } };
  const [c, r] = LINE_AT, first = [key(c, r), bl.dir === 'h' ? key(c + 1, r) : key(c, r + 1), bl.dir === 'h' ? key(c + 2, r) : key(c, r + 2)];
  const turned = rotated(bl.dir, c, r);
  step(p);
  const s1 = p.screen(), l1 = liveOf(s1, x), g1 = genOf(s1);
  if (!sameSet(l1, turned)) return { p, r: { ok: false, why: `${bl.how} ${show(first)}; after ${stepName} once the board shows ${show(l1)}, not the line turned upright ${show(turned)}; panel ${panel(s1)}` } };
  step(p);
  const s2 = p.screen(), l2 = liveOf(s2, x), g2 = genOf(s2);
  if (!sameSet(l2, first)) return { p, r: { ok: false, why: `${bl.how}; after ${stepName} once it turned upright, after twice the board shows ${show(l2)}, not the first line ${show(first)}` } };
  if (g2 !== 2) return { p, r: { ok: false, why: `${bl.how}; the line turned upright and back, but the panel shows ${g2 === undefined ? 'no Generation' : `Generation ${g2}`} (after one: ${g1}): ${panel(s2)}` } };
  return { p, r: { ok: true, why: `${bl.how}; ${stepName} turned it upright ${show(turned)} and back, Generation 2` } };
}

/** Check 7: Clear, stamp Block, Play: four cells, the running stops by itself with Stable. */
function check7(p: Player, x: Ctx, clear: (p: Player) => void, play: (p: Player) => void, names: string): Res {
  clear(p);
  press(p, 'Block');
  const [c, r] = LINE_AT;
  clickCell(p, x, c, r);
  const live = liveOf(p.screen(), x);
  const isBlock = live.length === 4 && (() => { const [a, b] = xy([...live].sort((u, v) => xy(u)[1] - xy(v)[1] || xy(u)[0] - xy(v)[0])[0]); return sameSet(live, [key(a, b), key(a + 1, b), key(a, b + 1), key(a + 1, b + 1)]); })();
  if (!isBlock) return { ok: false, why: `${names}: after Block and a click on (${c},${r}) the board shows ${show(live)}, not four cells in a square` };
  const g0 = genOf(p.screen());
  play(p);
  const seen = waitFor(p, stableOn, 4);
  const s1 = p.screen(), g1 = genOf(s1);
  if (!seen) return { ok: false, why: `${names}: four cells; after Play no Stable showed in 4 s; panel ${panel(s1)}` };
  p.wait(1.2);
  const s2 = p.screen(), g2 = genOf(s2), l2 = liveOf(s2, x);
  if (g1 === undefined || g2 !== g1) return { ok: false, why: `${names}: four cells, Stable showed (Generation ${g1}), but 1.2 s later the panel shows ${panel(s2)}: the count did not stop` };
  if (!sameSet(l2, live)) return { ok: false, why: `${names}: Stable showed but the board changed to ${show(l2)}` };
  return { ok: true, why: `${names}: four cells ${show(live)}; Play ran Generation ${g0} to ${g1} and stopped by itself with Stable (still ${g2} 1.2 s later)` };
}

/** Check 12: flip three cells, Clear, Undo four times: the board before Clear, then the flips go one by one. */
function check12(p: Player, x: Ctx, clear: (p: Player) => void, undo: (p: Player) => void, names: string): Res {
  const spots: [number, number][] = [[5, 5], [12, 7], [20, 20]], after: string[][] = [[]];
  for (const [c, r] of spots) { clickCell(p, x, c, r); after.push(liveOf(p.screen(), x)); }
  const want = spots.map(([c, r]) => key(c, r));
  if (!sameSet(after[3], want)) return { ok: false, why: `${names}: clicking (5,5) (12,7) (20,20) gave ${show(after[3])}, not those three alive` };
  clear(p);
  const lc = liveOf(p.screen(), x);
  if (lc.length) return { ok: false, why: `${names}: after Clear the board still shows ${show(lc)}` };
  const steps: string[] = [];
  for (let i = 3; i >= 0; i--) {
    undo(p);
    const l = liveOf(p.screen(), x);
    steps.push(show(l, 3));
    if (!sameSet(l, after[i])) return { ok: false, why: `${names}: after Undo ${4 - i} the board shows ${show(l)}, wanted ${i === 3 ? 'the board before Clear' : `the first ${i} flip(s)`} ${show(after[i])} (so far: ${steps.join(' / ')})` };
  }
  return { ok: true, why: `${names}: Clear emptied the board; Undo x4 showed ${steps.join(' / ')}` };
}

const button = (name: string) => (p: Player): void => press(p, name);
const key_ = (k: string) => (p: Player): void => { p.tap(k); p.wait(0.15); };

// ------------------------------------------------------------------ the rows

export default (c: Checks): void => {
  c.row(1, (p) => {
    p.wait(0.5);
    const s = p.screen(), bad: string[] = [], good: string[] = [];
    const b = boardOf(s);
    if (!b) bad.push('no board of cells drawn');
    else {
      if (b.cols !== 40 || b.rows !== 30) bad.push(`the board is ${b.cols} by ${b.rows} cells`); else good.push('a 40 by 30 board');
      const cols = cellColors(s, b), dead = modeOf(cols), odd = cols.filter((k) => colorDistance(k, dead) >= ALIVE).length;
      if (odd) bad.push(`${odd} cells are not in the colour of the rest (not empty)`); else good.push('empty');
      // Lines: between neighbouring cells something of another colour shows (a gap or a drawn line), thinly.
      let v = 0, h = 0, n = 0;
      for (const cc of [3, 13, 22, 31]) for (const rr of [2, 11, 19, 25]) {
        if (cc + 1 >= b.cols || rr + 1 >= b.rows) continue;
        n++;
        const [mx, my] = b.mid(cc, rr);
        const gx = b.x0 + cc * b.dx + b.w + Math.max(0, b.dx - b.w) / 2, gy = b.y0 + rr * b.dy + b.h + Math.max(0, b.dy - b.h) / 2;
        if (colorDistance(colorAt(s, gx, my), dead) >= LINE) v++;
        if (colorDistance(colorAt(s, mx, gy), dead) >= LINE) h++;
      }
      const thin = b.dx - b.w <= b.w * 0.5 && b.dy - b.h <= b.h * 0.5;
      if (v < n * 0.75 || h < n * 0.75) bad.push(`no lines between the cells (a different colour between neighbours at ${v}/${n} column and ${h}/${n} row boundaries)`);
      else if (!thin) bad.push(`the cells are spaced ${Math.round(b.dx - b.w)} px apart for ${Math.round(b.w)} px cells: not thin lines`);
      else good.push('lines');
    }
    const missing = TEN.filter((n) => !buttonOf(s, n));
    if (missing.length) bad.push(`no button reading ${missing.join(', ')} (buttons: ${labels(s)})`); else good.push('the ten buttons');
    const g = genOf(s), a = aliveOf(s), sp = speedOf(s);
    if (g !== 0) bad.push(g === undefined ? 'no Generation N' : `Generation ${g}`); else good.push('Generation 0');
    if (a !== 0) bad.push(a === undefined ? 'no Alive N' : `Alive ${a}`); else good.push('Alive 0');
    if (sp !== 5) bad.push(sp === undefined ? 'no speed shown' : `speed ${sp}`); else good.push('speed 5');
    // What starting it showed: kiln check's errors and warnings, and anything thrown (p.started()).
    // (Changed by the main agent after the API gained started(); the writer had only p.errors.)
    const shown = p.started();
    if (shown.length) bad.push(`starting it showed ${shown.length} error/warning line(s): ${shown[0]}`); else good.push('no error or warning on starting');
    return bad.length ? p.fail(`${bad.join('; ')}. Screen text: ${panel(s)}`) : p.pass(good.join(', '));
  });

  c.row(2, (p) => {
    const x = start(p), { b } = x, said: string[] = [];
    let ok = true;
    for (const [cc, rr] of [[0, 0], [b.cols - 1, b.rows - 1], [17, 9]] as [number, number][]) {
      const [mx, my] = b.mid(cc, rr);
      p.move(mx, my).wait(0.2);
      const got = cellOf(p.screen());
      said.push(`over cell ${cc},${rr} (${Math.round(mx)},${Math.round(my)}) the panel shows ${got ? `Cell ${got[0]},${got[1]}` : 'no Cell C,R'}`);
      if (!got || got[0] !== cc || got[1] !== rr) ok = false;
    }
    const s0 = p.screen(), btn = buttonOf(s0, 'Step') ?? buttonOf(s0, 'Play') ?? TEN.map((n) => buttonOf(s0, n)).find(Boolean);
    let hover = false;
    if (!btn) said.push('no named button to move over');
    else {
      const before = lookOf(s0, btn, x);
      p.move(btn.x + btn.w / 2, btn.y + btn.h / 2).wait(0.2);
      hover = lookOf(p.screen(), btn, x) !== before;
      said.push(`moving over ${btn.label ?? 'a button'} ${hover ? 'changed how it looks' : 'changed nothing in how it looks'}`);
    }
    const why = said.join('; ');
    if (ok && hover) return p.pass(why);
    return p.fail(`${why}${!ok && !hover ? ' (nothing on the screen followed the pointer)' : ''}. Screen text: ${panel(p.screen())}`);
  });

  c.row(3, (p) => {
    const x = start(p), cc = 12, rr = 8;
    clickCell(p, x, cc, rr, 0.2);
    const s1 = p.screen(), l1 = liveOf(s1, x), a1 = aliveOf(s1), col = cellColors(s1, x.b)[rr * x.b.cols + cc];
    if (!sameSet(l1, [key(cc, rr)])) return p.fail(`clicked cell ${cc},${rr}: live cells ${show(l1)} (its colour ${col}, dead cells ${x.dead}); panel ${panel(s1)}`);
    if (a1 !== 1) return p.fail(`clicked cell ${cc},${rr}: it shows alive (${col}) but the panel shows ${a1 === undefined ? 'no Alive N' : `Alive ${a1}`}: ${panel(s1)}`);
    clickCell(p, x, cc, rr, 0.2);
    const s2 = p.screen(), l2 = liveOf(s2, x), a2 = aliveOf(s2);
    if (l2.length) return p.fail(`clicked cell ${cc},${rr} again: live cells ${show(l2)}; panel ${panel(s2)}`);
    if (a2 !== 0) return p.fail(`clicked cell ${cc},${rr} again: dead on the board, but the panel shows ${a2 === undefined ? 'no Alive N' : `Alive ${a2}`}`);
    return p.pass(`cell ${cc},${rr}: click made it ${col} with Alive 1, a second click back to ${x.dead} with Alive 0`);
  });

  c.row(4, (p) => {
    const x = start(p), rr = 12, cols = Array.from({ length: 10 }, (_, i) => 5 + i), want = cols.map((cc) => key(cc, rr));
    p.drag(cols.map((cc) => x.b.mid(cc, rr)), 0.6);
    p.wait(0.2);
    const l1 = liveOf(p.screen(), x), hit1 = want.filter((k) => l1.includes(k));
    if (!sameSet(l1, want)) return p.fail(`held the button on (5,${rr}) and dragged to (14,${rr}): ${hit1.length} of the 10 cells alive (live: ${show(l1)}); panel ${panel(p.screen())}`);
    p.drag([...cols].reverse().map((cc) => x.b.mid(cc, rr)), 0.6);
    p.wait(0.2);
    const l2 = liveOf(p.screen(), x);
    if (l2.length) return p.fail(`dragging across made the ten alive; dragging back from (14,${rr}) to (5,${rr}) left ${show(l2)} alive`);
    return p.pass(`a drag across (5..14,${rr}) made the ten alive; the drag back made them dead again`);
  });

  c.row(5, (p) => {
    const x = start(p), [cc, rr] = LINE_AT;
    const s0 = p.screen(), btn = buttonOf(s0, 'Blinker');
    if (!btn) return p.fail(`no button reading Blinker (buttons: ${labels(s0)})`);
    const look0 = lookOf(s0, btn, x);
    p.click(btn).wait(0.2);
    const s1 = p.screen(), b1 = buttonOf(s1, 'Blinker') ?? btn, marked = lookOf(s1, b1, x) !== look0;
    if (!marked) return p.fail(`clicked Blinker: nothing on or around the button changed (not marked); screen text ${panel(s1)}`);
    clickCell(p, x, cc, rr, 0.2);
    const s2 = p.screen(), l2 = liveOf(s2, x), dir = lineAt(l2, cc, rr);
    if (!dir) return p.fail(`Blinker marked; clicked cell ${cc},${rr}: the board shows ${show(l2)}, not three in a line starting there`);
    const b2 = buttonOf(s2, 'Blinker') ?? btn;
    if (lookOf(s2, b2, x) !== look0) return p.fail(`Blinker marked, the line ${show(l2)} appeared, but the button still looks marked after the stamp`);
    const [c2, r2] = [25, 20];
    clickCell(p, x, c2, r2, 0.2);
    const l3 = liveOf(p.screen(), x), want = [...l2, key(c2, r2)];
    if (!sameSet(l3, want)) return p.fail(`the stamp gave ${show(l2)} and the mark went; a second click on (${c2},${r2}) gave ${show(l3)}, not one more cell`);
    return p.pass(`Blinker marked; a click on (${cc},${rr}) stamped ${show(l2)} (${dir === 'h' ? 'across' : 'upright'}) and the mark went; a second click flipped only (${c2},${r2})`);
  });

  c.row(6, (p) => {
    const x = start(p), { p: q, r } = check6(p, x, button('Step'), 'Step');
    return r.ok ? q.pass(r.why) : q.fail(r.why);
  });

  c.row(7, (p) => {
    const x = start(p), r = check7(p, x, button('Clear'), button('Play'), 'buttons');
    return r.ok ? p.pass(r.why) : p.fail(r.why);
  });

  c.row(8, (p) => {
    const x = start(p), { b } = x;
    press(p, 'Clear');
    for (let i = 0; i < 6 && speedOf(p.screen()) !== 30; i++) press(p, 'Faster', 0.1);
    const sp = speedOf(p.screen());
    if (sp !== 30) return p.fail(`after Clear and Faster up to 6 times the panel shows ${sp === undefined ? 'no speed' : `speed ${sp}`}, not 30: ${panel(p.screen())}`);
    const c0 = b.cols - 4, r0 = b.rows - 4;
    press(p, 'Glider');
    clickCell(p, x, c0, r0, 0.2);
    const l0 = liveOf(p.screen(), x);
    if (l0.length !== 5 || l0.some((k) => { const [u, v] = xy(k); return u < c0 || u > c0 + 2 || v < r0 || v > r0 + 2; }))
      return p.fail(`speed 30, Glider, a click on (${c0},${r0}): the board shows ${show(l0)}, not a five-cell glider from there`);
    // Follow the glider's middle, unwrapping it across the edges.
    const mid = (cells: string[], near?: [number, number]): [number, number] => {
      let sx = 0, sy = 0;
      for (const k of cells) {
        let [u, v] = xy(k);
        if (near) { u += Math.round((near[0] - u) / b.cols) * b.cols; v += Math.round((near[1] - v) / b.rows) * b.rows; }
        sx += u; sy += v;
      }
      return [sx / cells.length, sy / cells.length];
    };
    const start0 = mid(l0);
    let at = start0, samples = 0, lastMove = p.seconds, worst = '', wrapped = false, opposite = '';
    press(p, 'Play', 0);
    const t0 = p.seconds;
    while (p.seconds - t0 < 8) {
      p.wait(0.1);
      const s = p.screen(), l = liveOf(s, x), a = aliveOf(s);
      samples++;
      if (l.length !== 5 || a !== 5) { worst = `at ${(p.seconds - t0).toFixed(1)} s the board shows ${show(l)} and the panel ${a === undefined ? 'no Alive N' : `Alive ${a}`}`; break; }
      const m = mid(l, at);
      if (Math.abs(m[0] - at[0]) > 0.01 || Math.abs(m[1] - at[1]) > 0.01) lastMove = p.seconds;
      at = m;
      if (p.seconds - lastMove > 1.5) { worst = `the glider stopped moving at ${show(l)} (Generation ${genOf(s)})`; break; }
      const out = at[0] < -2 ? 'left' : at[0] > b.cols + 1 ? 'right' : at[1] < -2 ? 'top' : at[1] > b.rows + 1 ? 'bottom' : '';
      if (out) { wrapped = true; opposite = `left by the ${out} edge and came back in on the opposite side at ${show(l)}`; break; }
    }
    const dx = at[0] - start0[0], dy = at[1] - start0[1], g = genOf(p.screen());
    if (worst) return p.fail(`speed 30, glider stamped at (${c0},${r0}) ${show(l0)}, Play: ${worst} (moved ${dx.toFixed(1)},${dy.toFixed(1)} cells so far)`);
    if (!wrapped) return p.fail(`speed 30, glider at (${c0},${r0}), Play: after 8 s (Generation ${g}) it moved ${dx.toFixed(1)},${dy.toFixed(1)} cells and did not come back in on the opposite edge`);
    if (Math.abs(dx) < 2 || Math.abs(dy) < 2 || Math.abs(Math.abs(dx) - Math.abs(dy)) > 1.5) return p.fail(`the glider moved ${dx.toFixed(1)},${dy.toFixed(1)} cells: not diagonally`);
    return p.pass(`speed 30, glider stamped at (${c0},${r0}), Play: it moved ${dx.toFixed(1)},${dy.toFixed(1)} cells diagonally, ${opposite}; Alive 5 and five cells on all ${samples} looks (Generation ${g})`);
  });

  /** Something that keeps running: a glider in the middle (stamped, or clicked in by hand), and Play. */
  const running = (p: Player): Player => {
    const x = start(p), [cc, rr] = [15, 10];
    let ok = false;
    if (buttonOf(p.screen(), 'Glider')) { press(p, 'Glider'); clickCell(p, x, cc, rr); ok = liveOf(p.screen(), x).length === 5; }
    if (!ok) {
      if (liveOf(p.screen(), x).length) { const b = buttonOf(p.screen(), 'Clear'); if (b) press(p, 'Clear'); }
      for (const [u, v] of [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) clickCell(p, x, cc + u, rr + v, 0.1);
    }
    return p;
  };

  c.row(9, (p) => {
    const q = running(p), x = start(q, 0);
    const s0 = q.screen(), play = buttonOf(s0, 'Play');
    if (!play) return q.fail(`no button reading Play (buttons: ${labels(s0)})`);
    const g0 = genOf(s0);
    q.click(play).wait(0.6);
    const s1 = q.screen(), g1 = genOf(s1);
    if (g0 === undefined || g1 === undefined || g1 <= g0) return q.fail(`a glider on the board, clicked Play: Generation ${g0} then ${g1} 0.6 s later; it is not running: ${panel(s1)}`);
    const same = s1.buttons().find((b) => inBox(b, play.x + play.w / 2, play.y + play.h / 2));
    if (!same || !same.label || !NAME.Pause.test(same.label) || NAME.Play.test(same.label)) return q.fail(`running (Generation ${g0} to ${g1}), the play button reads ${same?.label ? JSON.stringify(same.label) : 'nothing'}, not Pause`);
    // Step while running: the same moment with and without the click must look the same afterwards.
    const st = buttonOf(s1, 'Step');
    if (!st) return q.fail(`running; no button reading Step (buttons: ${labels(s1)})`);
    const a = q.fork(), bq = q.fork();
    a.click(st).wait(0.5);
    bq.wait(0.5);
    const sa = a.screen(), sb = bq.screen(), ga = genOf(sa), gb = genOf(sb), la = liveOf(sa, x), lb = liveOf(sb, x);
    bq.dispose();
    if (ga !== gb || !sameSet(la, lb)) return a.fail(`running; clicking Step gave Generation ${ga} with ${show(la, 5)} where not clicking gave Generation ${gb} with ${show(lb, 5)}: Step did something`);
    a.dispose();
    q.click(same).wait(0.2);
    const s2 = q.screen(), g2 = genOf(s2);
    q.wait(1.2);
    const s3 = q.screen(), g3 = genOf(s3);
    if (g2 === undefined || g3 !== g2) return q.fail(`running, the button read Pause and Step changed nothing; after clicking Pause the count went ${g2} to ${g3} in 1.2 s: ${panel(s3)}`);
    return q.pass(`running (Generation ${g0} to ${g1}) the play button read ${JSON.stringify(same.label)}; Step changed nothing (Generation ${ga} either way); clicking Pause stopped the count at ${g2}`);
  });

  c.row(10, (p) => {
    const x = start(p), seq: (number | undefined)[] = [speedOf(p.screen())];
    // Something that runs for ever: a line of three (a blinker), by hand; Random if clicks do not make one.
    for (let i = 0; i < 3; i++) clickCell(p, x, 19 + i, 15, 0.1);
    if (lineAt(liveOf(p.screen(), x), 19, 15) !== 'h') press(p, 'Random');
    press(p, 'Slower'); seq.push(speedOf(p.screen()));
    press(p, 'Slower'); seq.push(speedOf(p.screen()));
    press(p, 'Slower'); seq.push(speedOf(p.screen()));
    const s0 = p.screen(), pl = buttonOf(s0, 'Play');
    if (!pl) return p.fail(`no button reading Play (buttons: ${labels(s0)})`);
    p.click(pl).wait(0.3);
    const rates: string[] = [];
    let badRate = '';
    const measure = (want: number | undefined): void => {
      if (want === undefined) return;
      const T = want <= 1 ? 4 : want <= 2 ? 2.5 : 1.5;
      const ga = genOf(p.screen());
      p.wait(T);
      const gb = genOf(p.screen());
      const r = ga === undefined || gb === undefined ? NaN : (gb - ga) / T;
      rates.push(`${want}: ${isNaN(r) ? '?' : r.toFixed(1)}/s`);
      if (!(Math.abs(r - want) <= Math.max(0.6, want * 0.2)) && !badRate) badRate = `at speed ${want} the count went ${ga} to ${gb} in ${T} s (${isNaN(r) ? 'no Generation shown' : `${r.toFixed(1)} a second`})`;
    };
    measure(seq[3]);
    for (let i = 0; i < 5; i++) { press(p, 'Faster'); seq.push(speedOf(p.screen())); if (i < 4) measure(seq[seq.length - 1]); }
    const want = [5, 2, 1, 1, 2, 5, 10, 30, 30], got = seq.map((v) => v ?? '?').join(', ');
    if (seq.join(',') !== want.join(',')) return p.fail(`start, Slower x3, Faster x5 showed speeds ${got}; wanted ${want.join(', ')}. Rates: ${rates.join('; ')}`);
    if (badRate) return p.fail(`speeds ${got} as wanted, but ${badRate}. Rates: ${rates.join('; ')}`);
    return p.pass(`speeds ${got}; measured generations a second ${rates.join('; ')}`);
  });

  c.row(11, (p) => {
    const x = start(p);
    press(p, 'Random', 0.2);
    const s1 = p.screen(), a1 = aliveOf(s1), l1 = liveOf(s1, x);
    p.restart();
    const y = start(p);
    press(p, 'Random', 0.2);
    const s2 = p.screen(), a2 = aliveOf(s2), l2 = liveOf(s2, y);
    if (a1 === undefined) return p.fail(`after Random the panel shows no Alive N: ${panel(s1)}`);
    if (a1 < 300 || a1 > 500) return p.fail(`after Random the panel shows Alive ${a1} (${l1.length} cells look alive): not about 400`);
    if (a2 !== a1) return p.fail(`first start: Random gave Alive ${a1}; after restarting, Random gave ${a2 === undefined ? 'no Alive N' : `Alive ${a2}`}`);
    if (!sameSet(l1, l2)) return p.fail(`Alive ${a1} both times, but the pictures differ (${l1.filter((k) => !l2.includes(k)).length + l2.filter((k) => !l1.includes(k)).length} cells differ)`);
    return p.pass(`Random gave Alive ${a1} (${l1.length} cells drawn alive); after restarting the program Random gave the same number and the same picture`);
  });

  c.row(12, (p) => {
    const x = start(p), r = check12(p, x, button('Clear'), button('Undo'), 'buttons');
    return r.ok ? p.pass(r.why) : p.fail(r.why);
  });

  c.row(13, (p) => {
    const x = start(p), [cc, rr] = LINE_AT;
    press(p, 'Glider');
    p.tap('Escape');
    p.wait(0.15);
    clickCell(p, x, cc, rr, 0.2);
    const l = liveOf(p.screen(), x);
    if (sameSet(l, [key(cc, rr)])) return p.pass(`Glider, Escape, a click on (${cc},${rr}): only that cell flipped`);
    return p.fail(`clicked Glider, pressed Escape, clicked cell ${cc},${rr}: the board shows ${show(l)}${l.length >= 5 ? ' (the glider was stamped: Escape did not drop the selection)' : ''}`);
  });

  c.row(14, (p) => {
    const parts: string[] = [];
    let ok = true;
    // 6 with N for Step.
    const x6 = start(p), r6 = check6(p, x6, key_('n'), 'N');
    const q = r6.p;
    ok &&= r6.r.ok; parts.push(`6 (N): ${r6.r.ok ? 'ok' : 'FAIL'}: ${r6.r.why}`);
    // 7 with C for Clear and Space for Play.
    q.restart();
    const x7 = start(q), r7 = check7(q, x7, key_('c'), key_(' '), 'C, Space');
    ok &&= r7.ok; parts.push(`7: ${r7.ok ? 'ok' : 'FAIL'}: ${r7.why}`);
    // 12 with C for Clear and Z for Undo.
    q.restart();
    const x12 = start(q), r12 = check12(q, x12, key_('c'), key_('z'), 'C, Z');
    ok &&= r12.ok; parts.push(`12: ${r12.ok ? 'ok' : 'FAIL'}: ${r12.why}`);
    return ok ? q.pass(parts.join(' || ')) : q.fail(parts.join(' || '));
  });
};

export type { Verdict };
