// The window that is already open: a sentence and Enter, and the game is there to be played. It draws
// the display list the proof reads (src/screen.ts), so what is seen is what is judged. The two
// proving inputs are worked out after the first picture, in a worker, so they never hold it up.
import '../../src/round.ts';
import { boundsOf, screenOf } from '../../src/screen.ts';
import type { Bounds } from '../../src/screen.ts';
import { step } from '../../src/sim.ts';
import type { InputScript } from '../../src/sim.ts';
import type { World } from '../../src/world.ts';
import { REFUSED, make, parts } from './make.ts';
import type { Made, Proof } from './make.ts';
import { open } from './pilot.ts';
import type { Game } from './place.ts';

const $ = (id: string): HTMLElement => document.getElementById(id)!, canvas = $('view') as HTMLCanvasElement, g = canvas.getContext('2d')!, field = $('s') as HTMLInputElement;
let world: World | undefined, game: Game | undefined, bounds: Bounds, made: Made | undefined, script: InputScript = new Map(), held = new Set<string>(), last = 0, late = 0;
/** What was measured of the last sentence, in ms from Enter: the first picture on the screen, and the first after a key had moved something. */
const clock = { enter: 0, picture: 0, key: 0, react: 0, readMs: 0, composeMs: 0, openMs: 0, drawMs: 0, proofMs: 0, tried: 0, win: false, lose: false, ok: false };
let waiting: 'picture' | undefined, before = '';
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

function draw(): void {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#14161a'; g.fillRect(0, 0, w, h);
  if (!world) return;
  const scr = screenOf(world, bounds, { width: w, height: h });
  for (const it of scr.items) {
    g.fillStyle = it.color;
    if (it.kind === 'text') {
      const size = it.h, end = it.pinned;
      g.font = `${end ? 700 : 500} ${end ? size * 1.8 : size}px system-ui, "Noto Color Emoji", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (end && it.text?.trim()) { g.fillStyle = '#000b'; g.fillRect(0, h / 2 - size * 2, w, size * 4); g.fillStyle = it.color; }
      g.fillText(it.text ?? '', it.x + it.w / 2, it.y + it.h / 2);
    } else if (it.kind === 'round') { g.beginPath(); g.ellipse(it.x + it.w / 2, it.y + it.h / 2, it.w / 2, it.h / 2, 0, 0, 7); g.fill(); }
    else { g.beginPath(); g.roundRect(it.x, it.y, it.w, it.h, it.kind === 'tile' ? 0 : Math.min(6, it.w / 6, it.h / 6)); g.fill(); }
  }
}
const mine = (): string => (world ? world.query('thing', 'pos').filter((id) => (world!.get(id, 'thing') as { who: number }).who).map((id) => { const p = world!.get(id, 'pos')!; return `${p.x},${p.y}`; }).join(' ') : '');

function begin(gm: Game): void {
  game = gm; world = open(gm, parts); bounds = boundsOf(world); script = new Map(); held = new Set(); last = performance.now(); late = 0;
}
function start(sentence: string, at: number): void {
  made = make(sentence);
  Object.assign(clock, { enter: at, picture: 0, key: 0, react: 0, readMs: made.readMs, composeMs: made.composeMs, proofMs: 0, tried: 0, win: false, lose: false, ok: !!made.game });
  // The sentence as it was read: what was not understood is marked.
  const t = made.table, box = $('read'); box.textContent = '';
  if (!t.ok) box.append(`${REFUSED(t)}: `);
  let i = 0;
  for (const u of t.unread) { box.append(t.text.slice(i, u.at![0])); const m = document.createElement('mark'); m.textContent = t.text.slice(...u.at!); m.title = u.why; box.append(m); i = u.at![1]; }
  box.append(t.text.slice(i));
  const t0 = performance.now();
  if (made.game) begin(made.game); else { world = undefined; game = undefined; }
  const t1 = performance.now();
  step1(); draw();
  clock.openMs = t1 - t0; clock.drawMs = performance.now() - t1;
  waiting = 'picture'; canvas.focus();
  if (made.game) worker.postMessage({ table: t });
}
const step1 = (): void => { if (world) step(world, script); };
worker.onmessage = (e: MessageEvent<{ text: string; game: Game; proof: Proof }>) => {
  if (e.data.text !== made?.table.text) return;
  const p = e.data.proof;
  Object.assign(clock, { proofMs: performance.now() - clock.enter, tried: p.tried, win: !!p.win, lose: !!p.lose });
  // The layout shown could not be won: the one that can takes its place.
  if (p.tried > 1) begin(e.data.game);
};

function frame(now: number): void {
  // This frame begins after the one before it was shown.
  if (waiting === 'picture') { clock.picture = performance.now() - clock.enter; waiting = undefined; before = mine(); }
  if (clock.key < 0) { clock.key = clock.react = performance.now() - clock.enter; clock.key = 1; }
  if (world) {
    late = Math.min(late + now - last, 100);
    let moved = false;
    while (late >= 1000 / 60) { step1(); late -= 1000 / 60; moved = true; }
    if (moved || !last) { draw(); if (!clock.react && held.size && before && mine() !== before) clock.key = -1; else if (!held.size) before = mine(); }
  }
  last = now;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const KEYS: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'space' }, LEFT: Record<string, string> = { a: 'left', d: 'right', w: 'up', s: 'down' };
function press(e: KeyboardEvent, down: boolean): void {
  if (document.activeElement === field || !world) return;
  const two = game!.keys.some((k) => k.who === 2), letter = LEFT[e.key.toLowerCase()], arrow = KEYS[e.key];
  // Two at one keyboard: W A S D are the first's, the arrows the second's.
  const key = letter ?? (arrow && two && arrow !== 'space' ? `2:${arrow}` : arrow);
  if (e.key.toLowerCase() === 'r' && down) return begin(game!);
  if (!key) return;
  e.preventDefault();
  if (held.has(key) === down) return;
  if (down) held.add(key); else held.delete(key);
  const list = script.get(world.tick) ?? [];
  script.set(world.tick, [...list, [key, down]]);
}
addEventListener('keydown', (e) => press(e, true));
addEventListener('keyup', (e) => press(e, false));
$('f').addEventListener('submit', (e) => e.preventDefault());
field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && field.value.trim()) { e.preventDefault(); start(field.value, e.timeStamp); } });
Object.assign(window, { kilnSentence: { clock, state: () => ({ made, game, tick: world?.tick, end: world && (world.get(world.ids.get('game')!, 'arena') as { end: number }).end }) }, ready: true });
field.focus();
