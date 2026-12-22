// The relay as an authoritative server (`kiln relay --scene`): it runs each room's game and
// decides every tick, and the players are the page's own code (web/netplay.ts) over real
// sockets. The server's clock is the test's, so the run is the same each time.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadBackend } from '../src/physics.ts';
import { relay } from '../src/relay.ts';
import type { Meter, RoomInfo } from '../src/relay.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { ACTIONS } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { join as joinNet } from '../web/netplay.ts';
import type { Net } from '../web/netplay.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

const SCENE = `world players=3 seed=7
entity red
  pos 0 0
  box 1 1
  vel
  ctrl 6
  tag runner
entity blue
  pos 6 0
  box 1 1
  vel
  ctrl 6 player=2
  tag runner
entity green
  pos 3 5
  box 1 1
  vel
  ctrl 6 player=3
  tag runner
entity coin
  pos 3 0
  box 1 1
  trigger #runner got despawn-self
`;

const dice = (seed: number): (() => number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const pause = (ms = 1) => new Promise((ok) => setTimeout(ok, ms));

// What a browser gives netplay.ts: sockets (kept here, so that the test can cut one) and a
// sessionStorage. Each page has its own relay address (?page=N), so its own stored seat.
const sockets: WebSocket[] = [], sent = new Map<WebSocket, { t: number; h?: string }[]>();
const Real = globalThis.WebSocket;
globalThis.WebSocket = class extends Real {
  constructor(url: string | URL) { super(url); sockets.push(this); sent.set(this, []); }
  override send(data: string): void { sent.get(this)!.push(JSON.parse(data)); super.send(data); }
} as typeof WebSocket;
const stored = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) },
});

interface Page { net: Net; world: World; held: Set<string>; socket: WebSocket; random: () => number }

/**
 * Page `p` goes wrong at tick `t` every time it runs it (rolling back runs it again), as a page
 * whose script differs would, until the server's state is taken.
 */
function wrong(p: Page, t: number): void {
  const s = p.net.session()!;
  p.world.pre = [(w) => { if (w.tick === t && s.resyncs === 0) w.seed = 999; }];
}

/** The hash of tick `t` a page sent. */
const said = (p: Page, t: number): string | undefined => sent.get(p.socket)!.find((m) => m.t === t && m.h)?.h;

/** A page opened (or loaded again) on relay `at`: a fresh world, and the seat its sessionStorage keeps. */
function open(scene: string, at: string, n: number, seed: number): Page {
  const world = parseScene(scene).world, held = new Set<string>();
  return { net: joinNet(`${at}?page=${n}`, 'r', 3, () => world, held), world, held, socket: sockets.at(-1)!, random: dice(seed) };
}

/**
 * Three pages play `scene` through a relay that runs it, for `end` ticks of the server. `meddle`
 * is called before each server tick with its number. Returns the pages (page 3 may have been
 * loaded again), the room as listed and the meter.
 */
async function served(scene: string, end: number, meddle: (tick: number, pages: Page[], at: string) => Promise<void> | void) {
  let tick: (() => void) | null = null;
  const clock = (go: () => void): (() => void) => { tick = go; return () => { tick = null; }; };
  const meter: Meter = { in: 0, inBytes: 0, out: 0, outBytes: 0 };
  const server = await relay(0, '127.0.0.1', { grace: 30_000, authority: { scene }, clock, meter });
  const at = `ws://127.0.0.1:${server.port}/relay`;
  const pages = [open(scene, at, 1, 1), open(scene, at, 2, 2), open(scene, at, 3, 3)];
  const frame = (): void => pages.forEach((p) => {
    if (p.random() < 0.1) {
      p.held.clear();
      for (const a of ACTIONS.slice(0, 4)) if (p.random() < 0.4) p.held.add(a);
    }
    p.net.step();
  });
  try {
    for (let i = 0; i < 500 && !(tick && pages.every((p) => p.net.session())); i++) await pause();
    assert.ok(tick, 'the server did not start');
    for (let t = 0; t < end; t++) {
      await meddle(t, pages, at);
      tick!();
      frame();
      await pause();
    }
    // The server stops; the pages take its last decisions.
    for (let i = 0; i < 500 && !pages.every((p) => said(p, end)); i++) { frame(); await pause(); }
    const rooms = (await (await fetch(`http://127.0.0.1:${server.port}/relay/rooms`)).json()) as RoomInfo[];
    for (const s of sockets) s.close();
    return { pages, rooms, meter };
  } finally { server.close(); }
}

/** Every page ends where the server is: the decisions replayed headless give the server's hash, and each page's world. */
function agree(scene: string, end: number, pages: Page[], rooms: RoomInfo[]): void {
  const [one, two, three] = pages.map((p) => p.net.session()!);
  assert.deepEqual(rooms.map((r) => [r.room, r.joined, r.started, r.tick]), [['r', 3, true, end]]);
  const text = one.inputText();
  assert.equal(run(scene, { input: text, ticks: end }).hash, rooms[0].hash);
  // A page that took the server's state has the decisions from there on.
  assert.ok(text.endsWith(two.inputText()) && text.endsWith(three.inputText()));
  for (const p of pages) {
    assert.deepEqual([p.net.session()!.confirmed, p.net.session()!.desync], [end, null]);
    // The hash of tick `end` each page sent the server once it was sure of it.
    assert.equal(said(p, end), rooms[0].hash);
  }
}

test('net server: the relay runs the game; a page that drops stalls nobody and comes back to the server state, a wrong one is put right', async () => {
  const END = 300;
  let away = 0;
  const { pages, rooms, meter } = await served(SCENE, END, async (t, pages, at) => {
    if (t === 60) {
      pages[2].socket.close();
      for (let i = 0; i < 200 && !/player 3 is away/.test(pages[0].net.status()); i++) await pause();
      assert.match(pages[0].net.status(), /player 3 is away/);
    }
    if (t === 150) {
      away = pages[0].net.session()!.world.tick;
      pages[2] = open(SCENE, at, 3, 33);
    }
    if (t === 150) wrong(pages[1], 210);
  });
  // While player 3 was away the others went on: the server said it held nothing.
  assert.ok(away > 140, `player 1 was at ${away} when player 3 came back`);
  assert.equal(pages[2].net.session()!.player, 3);
  assert.match(pages[0].net.status(), /player 3 is back/);
  assert.ok(pages[1].net.session()!.resyncs >= 1, 'the wrong state was not put right');
  assert.equal(pages[0].net.session()!.resyncs, 0);
  assert.ok(pages[0].net.session()!.rollbacks > 5, 'the pages never rolled back: the test did not test');
  agree(SCENE, END, pages, rooms);
  // What the server sends a tick: its decision to three pages, a few dozen bytes.
  assert.ok(meter.outBytes / END < 200, `${meter.outBytes / END} bytes a tick`);
});

const skip = existsSync(join(root, 'backends/rapier/node_modules')) ? false : 'the rapier backend is not installed';

test('net server: with rigid bodies a page that comes back or goes wrong replays the decisions from the start', { skip }, async () => {
  await loadBackend('rapier');
  let scene = 'world players=3 gravity=0,30 physics=rapier\nentity floor\n  pos -20 5\n  box 40 1\n  solid\n';
  for (let p = 1; p <= 3; p++) scene += `entity p${p}\n  pos ${p * 4 - 8} 4\n  box 1 1\n  vel\n  ctrl 5 player=${p}\n`;
  for (let i = 0; i < 6; i++) scene += `entity r${i}\n  pos ${(i % 3) * 3 - 3} ${-i}\n  box 1 1\n  rigid ${i % 2 ? 'ball' : 'box'}\n`;
  scene += 'entity swing\n  pos 2 0\n  box 1 1\n  rigid\n  joint hinge world -2 0\n';
  const END = 150;
  const { pages, rooms } = await served(scene, END, (t, pages, at) => {
    if (t === 40) pages[2].socket.close();
    if (t === 80) pages[2] = open(scene, at, 3, 44);
    if (t === 60) wrong(pages[1], 100);
  });
  assert.ok(pages[1].net.session()!.resyncs >= 1, 'the wrong state was not put right');
  agree(scene, END, pages, rooms);
});

test('net server: kiln relay --scene runs a game for several players and refuses a game for one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-server-'));
  writeFileSync(join(dir, 'three.kiln'), SCENE);
  writeFileSync(join(dir, 'one.kiln'), 'entity a\n  pos 0 0\n  box 1 1\n');
  const cli = (file: string) => spawn(process.execPath, [join(root, 'src/cli.ts'), 'relay', '--port', '0', '--scene', join(dir, file)], { stdio: ['ignore', 'pipe', 'ignore'] });
  const firstLine = (child: ReturnType<typeof cli>) => new Promise<string>((ok) => {
    let out = '';
    child.stdout!.on('data', (d) => { out += d; if (out.includes('\n')) ok(out.split('\n')[0]); });
    child.on('exit', () => ok(out.split('\n')[0]));
  });
  assert.match(await firstLine(cli('one.kiln')), /^E K004 .*one\.kiln is a game for one/);
  const three = cli('three.kiln');
  try {
    const line = await firstLine(three);
    const m = /^ok relay ws:\/\/127\.0\.0\.1:(\d+)\/relay \(server of .*three\.kiln, 3 players\)$/.exec(line);
    assert.ok(m, line);
    // The server's game says how many play: a page that asks for two gets a seat of three.
    const s = new Real(`ws://127.0.0.1:${m[1]}/relay?room=x&players=2&v=2`), got: string[] = [];
    s.onmessage = (e) => got.push(e.data as string);
    for (let i = 0; i < 300 && !got.length; i++) await pause(10);
    assert.match(got[0], /"you":1/);
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${m[1]}/relay/rooms`)).json(), [{ room: 'x', players: 3, joined: 1, started: false }]);
    s.close();
  } finally { three.kill(); }
});

test('net: a page whose connection to the relay does not open says so and joins when it does', async () => {
  // A port nothing listens on: the first connection of each page is refused.
  const gone = await relay(0);
  gone.close();
  const at = `ws://127.0.0.1:${gone.port}/relay`, scene = 'world players=2\nentity a\n  pos 0 0\n  box 1 1\n', nets = [21, 22].map((n) => joinNet(`${at}?page=${n}`, 'late', 2, () => parseScene(scene).world, new Set()));
  for (let i = 0; i < 2000 && !nets.every((n) => /trying again/.test(n.status())); i++) await pause();
  assert.deepEqual(nets.map((n) => n.status()), Array(2).fill('no connection to the relay, trying again'));
  const server = await relay(gone.port);
  try {
    for (let i = 0; i < 5000 && !nets.every((n) => n.session()); i++) await pause();
    assert.deepEqual(nets.map((n) => n.status()).sort(), ['player 1 of 2', 'player 2 of 2']);
  } finally { server.close(); }
});
