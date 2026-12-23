// Network play: peers that exchange only inputs end up with the same game.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { Authority, Session, goodTaps, someTaps } from '../src/net.ts';
import type { Message } from '../src/net.ts';
import { loadBackend } from '../src/physics.ts';
import { relay } from '../src/relay.ts';
import { run } from '../src/run.ts';
import { KilnFail, parseScene, serialize } from '../src/scene.ts';
import { hash, parseInput } from '../src/sim.ts';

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

// A small linear congruential generator: the test's own dice, the same every run.
const dice = (seed: number): (() => number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;

/** Three sessions that pass messages through a network that delays each by up to `lag` rounds. */
function play(scene: string, rounds: number, lag: number, meddle?: (round: number, sessions: Session[]) => void): Session[] {
  const sessions = [1, 2, 3].map((player) => new Session(parseScene(scene).world, { player, players: 3 }));
  const random = dice(11), mail: { due: number; to: number; m: Message }[] = [];
  const held = [0, 0, 0];
  // Messages from one peer to another keep their order, as on a socket.
  const last = new Map<string, number>();
  const post = (round: number, from: number, m: Message | null): void => {
    if (!m) return;
    for (let to = 0; to < 3; to++) {
      if (to === from) continue;
      const due = Math.max(last.get(`${from} ${to}`) ?? 0, round + Math.floor(random() * (lag + 1)));
      last.set(`${from} ${to}`, due);
      mail.push({ due, to, m });
    }
  };
  for (let round = 0; round < rounds + 4 * lag + 40; round++) {
    for (let i = mail.findIndex((x) => x.due <= round); i >= 0; i = mail.findIndex((x) => x.due <= round)) {
      const [x] = mail.splice(i, 1);
      sessions[x.to].receive(x.m);
    }
    sessions.forEach((s, i) => {
      if (round < rounds && random() < 0.1) held[i] = Math.floor(random() * 16);
      if (s.world.tick >= rounds) s.settle();
      else {
        post(round, i, s.local(held[i]));
        s.advance();
      }
      post(round, i, s.check());
    });
    meddle?.(round, sessions);
  }
  return sessions;
}

test('net: three peers over a slow network reach one state, which the recorded input reproduces', () => {
  const sessions = play(SCENE, 400, 8);
  const [a, b, c] = sessions.map((s) => s.world);
  assert.deepEqual(sessions.map((s) => [s.world.tick, s.desync]), [[400, null], [400, null], [400, null]]);
  assert.ok(sessions[0].rollbacks > 10, `only ${sessions[0].rollbacks} rollbacks: the test did not test`);
  assert.equal(hash(b), hash(a));
  assert.equal(hash(c), hash(a));
  // The same inputs headless, without any network: the same state, events and all.
  const replay = run(SCENE, { input: sessions[0].inputText(), ticks: 400 });
  assert.equal(replay.hash, hash(a));
  assert.deepEqual(replay.world.events.map((e) => `${e.tick} ${e.name} ${e.a}`), a.events.map((e) => `${e.tick} ${e.name} ${e.a}`));
});

test('net: a peer too far ahead waits, and a state that drifts is reported', () => {
  const alone = new Session(parseScene(SCENE).world, { player: 1, players: 3, window: 20 });
  for (let t = 0; t < 100; t++) { alone.local(2); alone.advance(); }
  assert.equal(alone.world.tick, 22);
  assert.equal(alone.local(2), null);
  // Nonsense from the wire is dropped.
  for (const bad of [{ p: 1, t: 0, k: 1 }, { p: 9, t: 5, k: 1 }, { p: 2, t: -1, k: 1 }, { p: 2, t: 1e9, k: 1 }, { p: 2, t: 5, k: 999 }]) alone.receive(bad as Message);
  assert.equal(alone.confirmed, 2);
  // One peer's world is changed behind its back: the hashes stop agreeing.
  const sessions = play(SCENE, 200, 3, (round, s) => { if (round === 70) s[1].world.seed++; });
  assert.ok(sessions.some((s) => s.desync !== null), 'nobody noticed');
});

/**
 * Three peers and an authoritative server over a network that delays each message by up to
 * `lag` rounds. The server runs one tick a round. `meddle` may stop a peer (it then neither
 * runs nor sends) or change its world.
 */
function served(scene: string, rounds: number, lag: number, meddle?: (round: number, sessions: Session[], stopped: Set<number>, held: number[]) => void) {
  const server = new Authority(parseScene(scene).world);
  const sessions = [1, 2, 3].map((player) => new Session(parseScene(scene).world, { player, players: 3, server: true }));
  const random = dice(5), held = [0, 0, 0], stopped = new Set<number>();
  // Each way between the server (-1) and a peer keeps its order, as on a socket.
  const mail: { due: number; to: number; from: number; m: Message }[] = [], last = new Map<string, number>();
  const post = (round: number, from: number, to: number, m: Message | null): void => {
    if (!m) return;
    const due = Math.max(last.get(`${from} ${to}`) ?? 0, round + Math.floor(random() * (lag + 1)));
    last.set(`${from} ${to}`, due);
    mail.push({ due, to, from, m });
  };
  for (let round = 0; round < rounds + 4 * lag + 60; round++) {
    for (let i = mail.findIndex((x) => x.due <= round); i >= 0; i = mail.findIndex((x) => x.due <= round)) {
      const [x] = mail.splice(i, 1);
      if (x.to >= 0) sessions[x.to].receive(x.m);
      else for (const back of server.receive(x.from + 1, x.m)) post(round, -1, x.from, back);
    }
    if (server.world.tick < rounds) {
      const decision = server.step();
      for (let to = 0; to < 3; to++) post(round, -1, to, decision);
    }
    sessions.forEach((s, i) => {
      if (stopped.has(i)) return;
      if (round < rounds && random() < 0.1) held[i] = Math.floor(random() * 16);
      // What a page does each frame (web/netplay.ts): ticks at once while behind the server.
      for (let n = 0, more = true; more && n < 120; n++) {
        if (s.world.tick >= rounds) { s.settle(); more = false; } else { post(round, i, -1, s.local(held[i])); more = s.advance() && s.catching; }
        post(round, i, -1, s.check());
      }
    });
    meddle?.(round, sessions, stopped, held);
  }
  return { server, sessions };
}

test('net: with an authoritative server a peer that stops stalls nobody, a wrong state is put right, and all end at the server state', () => {
  let away = 0;
  const { server, sessions } = served(SCENE, 400, 3, (round, s, stopped, held) => {
    held[2] = 1;
    if (round === 100) stopped.add(2);
    if (round === 200) { away = s[0].world.tick; stopped.delete(2); }
    // Peer 2's world goes wrong for good: rolling back no longer reaches a tick before it.
    if (round >= 250 && round < 265) s[1].world.seed = 999;
  });
  // While player 3 sent nothing the others ran on: the server said it held nothing.
  assert.ok(away > 180, `player 1 was at ${away} when player 3 came back`);
  const text = server.inputText();
  assert.match(text, /^\d+ 3:left up$/m);
  assert.ok(sessions[1].resyncs >= 1, 'the wrong state was not put right');
  assert.equal(sessions[0].resyncs, 0);
  assert.ok(sessions[0].rollbacks > 10, `only ${sessions[0].rollbacks} rollbacks: the test did not test`);
  for (const s of sessions) assert.deepEqual([s.world.tick, s.confirmed >= 400, s.desync, hash(s.world)], [400, true, null, hash(server.world)]);
  assert.equal(sessions[0].inputText(), text);
  assert.equal(sessions[2].inputText(), text);
  assert.equal(run(SCENE, { input: text, ticks: 400 }).hash, hash(server.world));
});

test('net: the server takes only what is its own: not another player, not a tick already run, not a second word', () => {
  const server = new Authority(parseScene(SCENE).world);
  // The transport says who sent a message; what the message says of itself does not count.
  server.receive(2, { p: 1, t: 2, k: 1 });
  server.receive(1, { p: 1, t: 3, k: 2 });
  server.receive(1, { p: 1, t: 3, k: 8 });
  for (const bad of [{ t: 4, k: 999 }, { t: 4.5, k: 1 }, { t: 1e6, k: 1 }]) server.receive(1, bad as Message);
  assert.deepEqual([server.receive(0, { t: 4, k: 1 }), server.receive(4, { t: 4, k: 1 }), server.receive(1, { t: 30, h: 'nope' })], [[], [], []]);
  for (let i = 0; i < 5; i++) server.step();
  server.receive(1, { t: 4, k: 4 });
  server.step();
  assert.equal(server.inputText(), '2 2:left down\n3 right down\n3 2:left up\n4 right up\n');
  // A peer's late input lost to the server is taken back on the peer too.
  const peer = new Session(parseScene(SCENE).world, { player: 1, players: 3, server: true });
  peer.local(4);
  peer.advance();
  peer.advance();
  peer.advance();
  for (const t of [0, 1, 2]) peer.receive({ t, d: t === 2 ? [2, 1] : undefined });
  peer.settle();
  assert.equal(peer.inputText(), '2 2:left down\n');
  assert.deepEqual([peer.world.tick, peer.rollbacks], [3, 1]);
});

// A button, a slider and a text line for each player: what is tapped and typed goes with the inputs.
const TALK = `world players=3 seed=3
entity bell
  pin top
  box 4 1
  button rang
  label %
  tally rang
entity how
  pin left
  box 4 1
  slider max=9 event=set
` + [1, 2, 3].map((p) => `entity line${p}
  pin bottom
  box 6 1
  field event=said max=40
  for ${p}
`).join('');

/** What a player does now and then: rings, sets the slider, types into a line of theirs, or tries another's. */
const does = (random: () => number, p: number): string[] => {
  const n = Math.floor(random() * 40);
  return n > 3 ? [] : [['bell'], [`how=${Math.floor(random() * 10)}`], [`line${p}=안녕_${Math.floor(random() * 99)}`, 'bell'], [`line${(p % 3) + 1}=stolen`]][n];
};

test('net: taps, sliders and typing go with the inputs: three peers over a slow network reach one state, which the input script reproduces', () => {
  const random = dice(23), sessions = [1, 2, 3].map((player) => new Session(parseScene(TALK).world, { player, players: 3 }));
  const mail: { due: number; to: number; m: Message }[] = [], last = new Map<string, number>();
  let said = 0;
  for (let round = 0; round < 460; round++) {
    for (let i = mail.findIndex((x) => x.due <= round); i >= 0; i = mail.findIndex((x) => x.due <= round)) sessions[mail[i].to].receive(mail.splice(i, 1)[0].m);
    sessions.forEach((s, i) => {
      if (s.world.tick >= 400) return s.settle();
      const taps = round < 380 ? does(random, i + 1) : [], m = s.local(0, taps);
      s.advance();
      if (m && taps.length) said++;
      for (let to = 0; m && to < 3; to++) if (to !== i) {
        const due = Math.max(last.get(`${i} ${to}`) ?? 0, round + Math.floor(random() * 9));
        last.set(`${i} ${to}`, due);
        mail.push({ due, to, m });
      }
    });
  }
  const [a, b, c] = sessions.map((s) => s.world);
  assert.ok(said > 60 && sessions[0].rollbacks > 10, `${said} taps, ${sessions[0].rollbacks} rollbacks: the test did not test`);
  assert.deepEqual([a.tick, hash(b), hash(c)], [400, hash(a), hash(a)]);
  const text = sessions[1].inputText();
  assert.equal(sessions[2].inputText(), text);
  assert.match(text, /^\d+ 1:bell tap$/m);
  assert.match(text, /^\d+ 2:line2=안녕_\d+ tap$/m);
  assert.match(text, /^\d+ 2:line3=stolen tap$/m);
  const replay = run(TALK, { input: text.replace(/.*=stolen tap\n/g, ''), ticks: 400 });
  assert.equal(replay.hash, hash(a), 'a tap on what is for another did something');
  for (const p of [1, 2, 3]) assert.match(String(a.get(a.ids.get(`line${p}`)!, 'field')!.text), /^안녕/);
});

test('net: with an authoritative server a tap that comes late counts in the next tick, once, and a peer that comes back hears of every one', () => {
  const server = new Authority(parseScene(TALK).world), peer = new Session(parseScene(TALK).world, { player: 1, players: 3, server: true });
  const say = (m: Message | null): void => { if (m) server.receive(1, m); };
  // The peer predicts its own tap; the server, already past that tick, gives it to a later one.
  const m = peer.local(0, ['bell'])!;
  assert.deepEqual(m, { p: 1, t: 2, k: 0, e: ['bell'] });
  for (let i = 0; i < 3; i++) peer.advance();
  assert.equal(peer.world.get(peer.world.ids.get('bell')!, 'tally')!.n, 1);
  const told: Message[] = [];
  for (let i = 0; i < 5; i++) told.push(server.step());
  say(m);
  server.receive(2, { t: 5, k: 0, e: ['line2=hi', 'line1=stolen'] });
  told.push(server.step());
  assert.deepEqual(told.at(-1), { t: 5, e: ['1:bell', '2:line2=hi', '2:line1=stolen'] });
  for (const d of told) peer.receive(d);
  while (peer.world.tick < 6) peer.advance();
  assert.equal(hash(peer.world), hash(server.world));
  assert.equal(server.world.get(server.world.ids.get('bell')!, 'tally')!.n, 1);
  assert.equal(server.world.get(server.world.ids.get('line1')!, 'field')!.text, '');
  assert.equal(server.inputText(), '5 1:bell tap\n5 2:line2=hi tap\n5 2:line1=stolen tap\n');
  assert.equal(peer.inputText(), server.inputText());
  // Nonsense, too many at once and words that would be other input lines are not taken.
  for (const e of [['a b'], ['x#'], ['bell\n9 left down'], 'bell', [], [7], new Array(17).fill('bell'), ['line1=' + 'x'.repeat(1000)], ['2:bell']]) server.receive(3, { t: 9, k: 0, e } as Message);
  for (let i = 0; i < 6; i++) server.step();
  assert.equal(server.inputText().split('\n').length, 4);
  // A queue goes out in frames the relay takes, in order and whole.
  const queue = Array.from({ length: 40 }, (_, i) => `line1=${'가'.repeat(i * 20)}`), whole = [...queue], out: string[] = [];
  while (queue.length) { const part = someTaps(queue); assert.ok(Buffer.byteLength(JSON.stringify(part)) < 4000, 'too long for a frame'); out.push(...part); }
  assert.deepEqual(out, whole);
});

test('net: each player has a focus of their own; a tap for another player is an error in an input file, and so is a player the world has not', async () => {
  const w = (input: string, ticks: number) => run(TALK, { input, ticks }).world;
  const both = w('5 1:line1 tap\n6 2:line2 tap\n8 2:line2=hey tap\n9 2:enter down\n10 1:line1=yo tap\n11 enter down\n', 20);
  assert.deepEqual(both.query('focus').map((id) => both.names[id]), ['line1', 'line2']);
  assert.deepEqual(both.events.map((e) => `${e.name} ${e.a}`), ['said line2', 'said line1']);
  // Two who press one button in one tick are two presses; one who does it twice in a tick is one, as with no network.
  const bells = (input: string): unknown => { const x = w(input, 20); return x.get(x.ids.get('bell')!, 'tally')!.n; };
  assert.deepEqual([bells('5 1:bell tap\n5 2:bell tap\n5 3:bell tap\n'), bells('5 2:bell tap\n5 2:bell tap\n'), bells('5 bell tap\n5 bell tap\n')], [3, 1, 1]);
  const once = run(TALK.replace('button rang', 'button rang despawn-self+emit:gone'), { input: '5 1:bell tap\n5 2:bell tap\n', ticks: 20 }).world;
  assert.deepEqual([once.ids.has('bell'), once.events.map((e) => e.name)], [false, ['rang', 'gone', 'rang', 'gone']]);
  assert.throws(() => w('5 2:line1=no tap\n', 9), (e: KilnFail) => /player 2 taps 'line1', which is for player 1/.test(e.diags[0].msg) && e.diags[0].line === 1);
  assert.throws(() => w('5 2:nobody tap\n', 9), (e: KilnFail) => /input taps 'nobody'/.test(e.diags[0].msg));
  assert.match((await command('check', { scene: TALK.replace('for 3', 'for 4') })).text, /^W K324 .*'line3' is for player 4, but the world has 3/m);
});

const root = fileURLToPath(new URL('..', import.meta.url));
const skip = existsSync(join(root, 'backends/rapier/node_modules')) ? false : 'the rapier backend is not installed';

test('net: only what is on the page can be pressed by a player of a network game, and a text from one is characters', () => {
  const scene = `world players=2
entity pages
  pin top
  box 8 1
  tabs
entity first
  pin center
  box 3 1
  page pages One
  button one
entity second
  pin center
  box 3 1
  page pages Two
  button two
entity menu
  pin left
  grid show=1
entity top
  in menu
  box 3 1
  button top
entity low
  in menu
  box 3 1
  button low
entity esc
  pin right
  box 3 1
  button resumed resume
  menu
entity rock
  pos 0 0
  box 1 1
entity name
  pin bottom
  box 4 1
  field max=20
entity line
  pin bottom-right
  label [b]hi[/b]
  rich
`;
  const heard = (names: string[]): string => run(scene, { input: names.map((n, i) => `${i + 3} 2:${n} tap\n`).join(''), ticks: 20 }).world.events.map((e) => e.name).join();
  assert.equal(heard(['first', 'second', 'top', 'low', 'esc']), 'one,top');
  assert.equal(heard(['pages=1', 'first', 'second', 'menu=1', 'top', 'low']), 'two,low');
  // Names a peer makes up do nothing, live too, where no input file is checked.
  const live = new Session(parseScene(scene).world, { player: 1, players: 2, delay: 0 });
  live.receive({ p: 2, t: 0, k: 0, e: ['rock', 'nobody', 'rock=9', 'name=[b]Ada[/b]'] });
  live.local(0);
  live.advance();
  assert.deepEqual([live.world.events, live.world.get(live.world.ids.get('name')!, 'field')!.text], [[], '(b]Ada(/b]']);
  const bad = ['\u0007', '\u009b', '\u202e', '\u2066', '\ud83d', '\n', ' '].map((c) => goodTaps([`name=a${c}b`]));
  assert.deepEqual(bad, bad.map(() => false));
  assert.ok(goodTaps(['name=안녕_🙂_é_[url=x]_%']));
});

test('net: what is for another player is not on the screen the engine works out either, by the rule the page draws by', async () => {
  const { boundsOf, screenOf } = await import('../src/screen.ts');
  const w = parseScene(`${TALK}entity hand2\n  pin right\n  grid\n  for 2\nentity card\n  in hand2\n  box 2 1\n  label Ace\n`).world;
  const seen = (me?: number): string => {
    const s = screenOf(w, boundsOf(w), { width: 640, height: 400, me });
    return [...new Set(s.items.map((i) => w.names[i.id]!))].filter((n) => /line|card/.test(n)).sort().join();
  };
  assert.deepEqual([seen(1), seen(2), seen(3), seen()], ['line1', 'card,line2', 'line3', 'card,line1,line2,line3']);
});

test('net: a page and a relay, or two pages, of different versions say so instead of parting without a word', async () => {
  const server = await relay(0), at = `ws://127.0.0.1:${server.port}/relay?players=2`;
  try {
    const now = client(`${at}&room=a&v=2`);
    assert.equal((await now.next(1))[0].v, 2);
    const old = client(`${at}&room=a`), said = (await old.next(1))[0];
    assert.equal(said.full, true);
    assert.match(String(said.why), /this page speaks version 1 .* and the room version 2/);
    // Pages of one version still meet, and a quick match does not put two versions together.
    const quick = client(at), other = client(`${at}&v=2`);
    assert.deepEqual([(await quick.next(1))[0].you, (await other.next(1))[0].room], [1, 'a']);
    for (const c of [now, old, quick, other]) c.socket.close();
  } finally { server.close(); }
  const served = await relay(0, '127.0.0.1', { authority: { scene: SCENE } });
  try { assert.match(String((await client(`ws://127.0.0.1:${served.port}/relay?players=3`).next(1))[0].why), /this server version 2/); } finally { served.close(); }
  // A relay from before versions: the page stops there and says why.
  const g = globalThis as Record<string, unknown>, kept = [g.WebSocket, g.sessionStorage, g.location];
  let closed = false;
  g.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  g.location = { protocol: 'http:', host: 'x' };
  g.WebSocket = class { onmessage?: (e: { data: string }) => void; close() { closed = true; } constructor() { setTimeout(() => this.onmessage?.({ data: '{"you":1,"room":"r","token":"t"}' })); } };
  try {
    const { join: enter } = await import('../web/netplay.ts');
    const net = enter('ws://x/relay', 'r', 2, () => parseScene(SCENE).world, new Set());
    await until(() => closed, 'the page to leave');
    assert.match(net.status(), /the relay speaks version 1 of the network game and this page version 2/);
  } finally { [g.WebSocket, g.sessionStorage, g.location] = kept; }
});

test('net: a peer that comes back says nothing anew of the ticks it already said, though their history is late', () => {
  const peers = [1, 2].map((player) => new Session(parseScene(TALK.replace('players=3', 'players=2').replace(/entity line3[^]*$/, '')).world, { player, players: 2 })), sent: Message[] = [];
  for (let t = 0; t < 20; t++) {
    const m = peers.map((s, i) => s.local(i ? 0 : 1, t === 4 ? [`line${i + 1}=hey`] : [])!);
    m.forEach((x, i) => { peers[1 - i].receive(x); sent.push(x); });
    peers.forEach((s) => s.advance());
  }
  const back = new Session(parseScene(TALK.replace('players=3', 'players=2').replace(/entity line3[^]*$/, '')).world, { player: 1, players: 2, said: 22 });
  // It may run ahead on guesses while nothing has come, but it does not write its own past.
  for (let t = 0; t < 5; t++) { assert.equal(back.local(8, ['bell']), null); back.advance(); }
  for (const m of sent) back.receive({ p: m.p, t: m.t, ks: [m.k!], ...(m.e ? { es: [[0, m.e]] } : {}) });
  while (back.world.tick < 20) { assert.equal(back.local(8), null); back.advance(); }
  assert.deepEqual([hash(back.world), back.inputText()], [hash(peers[1].world), peers[1].inputText()]);
  assert.equal(back.local(8, ['bell'])!.t, 22);
});

test('net: two processes on real connections, late both ways and one cut off in the middle, have the same hashes', async () => {
  const server = await relay(0), END = 420, two = TALK.replace('players=3', 'players=2').replace(/entity line3[^]*$/, '');
  // A page of its own: the page's code (web/netplay.ts) over a socket whose messages wait up to 90 ms each way, in order.
  const page = `
const { join } = await import(process.argv[1] + 'web/netplay.ts'), { parseScene } = await import(process.argv[1] + 'src/scene.ts');
await import(process.argv[1] + 'src/ui.ts');
const [, , at, scene, end, cut, name] = process.argv, store = new Map(), Real = WebSocket, hashes = {};
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
globalThis.location = { protocol: 'http:', host: 'x' };
let real, n = +name * 7919;
const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
const late = () => { let due = 0; const line = []; return (go) => { line.push(go); due = Math.max(due, performance.now() + random() * 90); setTimeout(() => line.shift()(), due - performance.now()); }; };
globalThis.WebSocket = class {
  constructor(url) {
    const s = real = new Real(url), come = late(), go = late();
    s.onopen = () => this.onopen?.();
    s.onmessage = (e) => come(() => this.onmessage?.(e));
    s.onclose = () => come(() => this.onclose?.());
    this.send = (m) => { const { t, h } = JSON.parse(m); if (h) hashes[t] = h; go(() => s.readyState === 1 && s.send(m)); };
  }
};
const held = new Set(), enter = () => join(at, 'r', 2, ((w) => () => w)(parseScene(scene).world), held);
let net = enter(), gone = false, told = false;
setInterval(() => {
  const s = net.session();
  if (random() < 0.04) net.tap(['bell', 'how=' + Math.floor(random() * 9), 'line' + net.me() + '=말' + Math.floor(random() * 99)][Math.floor(random() * 3)]);
  net.step();
  // The connection is cut; the page is loaded again a little later and comes back to its seat.
  if (+cut && !gone && s?.world.tick > cut) { gone = true; real.close(); const w = net; net = { session: () => null, me: () => 0, tap() {}, step() {} }; setTimeout(() => { net = enter(); }, 200); }
  if (told || !s || s.confirmed < +end + 30 || !hashes[end]) return;
  told = true;
  console.log(JSON.stringify({ hashes, desync: s.desync, back: gone, rollbacks: s.rollbacks, text: s.inputText().split('\\n').filter((l) => parseInt(l) < end).join('\\n') + '\\n' }));
}, 5);`;
  const { spawn } = await import('node:child_process'), { pathToFileURL } = await import('node:url');
  const kids = [[0, 1], [150, 2]].map(([cut, name]) => spawn(process.execPath, ['--input-type=module', '-e', page, pathToFileURL(root).href + '/', `ws://127.0.0.1:${server.port}/relay`, two, String(END), String(cut), String(name)], { stdio: ['ignore', 'pipe', 'pipe'] }));
  try {
    type Said = { hashes: Record<string, string>; desync: number | null; back: boolean; rollbacks: number; text: string };
    const [a, b] = await Promise.all(kids.map((k) => new Promise<Said>((ok, no) => {
      let out = '', err = '';
      k.stderr.on('data', (d) => { err += d; });
      k.stdout.on('data', (d) => { out += d; if (out.includes('\n')) ok(JSON.parse(out)); });
      k.on('exit', () => no(new Error(`a page ended: ${err}`)));
      setTimeout(() => no(new Error(`a page said nothing: ${err}`)), 30_000).unref();
    })));
    assert.deepEqual([a.desync, b.desync, a.back, b.back], [null, null, false, true]);
    assert.ok(a.rollbacks > 5, `only ${a.rollbacks} rollbacks: the network was not late`);
    assert.ok((a.text.match(/ [12]:\S+ tap$/gm) ?? []).length > 10, a.text);
    assert.equal(b.text, a.text);
    for (const t of [30, 150, 300, END]) assert.deepEqual([a.hashes[t], b.hashes[t]], [run(two, { input: a.text, ticks: t }).hash, a.hashes[t]], `tick ${t}`);
  } finally { for (const k of kids) { k.removeAllListeners('exit'); k.kill(); } server.close(); }
});

test('net: rolling back restores rigid bodies and joints exactly', { skip }, async () => {
  await loadBackend('rapier');
  let scene = `world players=3 gravity=0,30 physics=rapier\nentity floor\n  pos -20 5\n  box 40 1\n  solid\n`;
  for (let p = 1; p <= 3; p++) scene += `entity p${p}\n  pos ${p * 4 - 8} 4\n  box 1 1\n  vel\n  ctrl 5 player=${p}\n`;
  for (let i = 0; i < 8; i++) scene += `entity r${i}\n  pos ${(i % 4) * 3 - 6} ${-i}\n  box 1 1\n  rigid ${i % 2 ? 'ball' : 'box'}\n`;
  scene += 'entity swing\n  pos 2 0\n  box 1 1\n  rigid\n  joint hinge world -2 0\n';
  const sessions = play(scene, 150, 6);
  assert.deepEqual(sessions.map((s) => s.desync), [null, null, null]);
  assert.ok(sessions[0].resimulated > 0);
  assert.equal(hash(sessions[1].world), hash(sessions[0].world));
  assert.equal(run(scene, { input: sessions[2].inputText(), ticks: 150 }).hash, hash(sessions[0].world));
});

test('net: players in the world line, input names and mistakes', async () => {
  assert.match(serialize(parseScene(SCENE).world), /^world hz=60 gravity=0,0 seed=7 players=3\n/);
  assert.throws(() => parseScene('world players=65\n'), KilnFail);
  assert.throws(() => parseScene('entity a\n  ctrl 5 player=0\n'), KilnFail);
  assert.deepEqual([...parseInput('0 2:left down\n0 1:a down\n').get(0)!], [['2:left', true], ['a', true]]);
  assert.throws(() => parseInput('0 2:fly down\n'), KilnFail);
  const lint = (await command('check', { scene: 'entity a\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 5 player=2\n' })).text;
  assert.match(lint, /^W K324 /m);
  assert.match((await command('check', { scene: SCENE })).text, /network standard: players=3/);
  // Only a game for several players carries the network part.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-net-'));
  writeFileSync(join(dir, 'game.kiln'), SCENE);
  const built = build(join(dir, 'game.kiln'), mkdtempSync(join(tmpdir(), 'kiln-net-out-')));
  assert.ok(built.parts.includes('net') && built.written.includes('engine/web/netplay.js') && built.written.includes('engine/src/net.js'));
  const help = spawnSync(process.execPath, [join(root, 'src/cli.ts')], { encoding: 'utf8' }).stdout;
  assert.match(help, /relay /);
});

/** A WebSocket client of the relay that keeps every message it gets. */
function client(url: string) {
  const socket = new WebSocket(url), got: Record<string, unknown>[] = [], waiting: (() => void)[] = [];
  socket.onmessage = (e) => { got.push(JSON.parse(e.data as string)); waiting.splice(0).forEach((f) => f()); };
  socket.onclose = () => waiting.splice(0).forEach((f) => f());
  const next = async (n: number) => {
    for (let i = 0; i < 400 && got.length < n; i++) await new Promise<void>((ok) => { waiting.push(ok); setTimeout(ok, 10); });
    return got;
  };
  return { socket, got, next };
}
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
  for (let i = 0; i < 500; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  assert.fail(`waited in vain for ${what}`);
};

test('net: the relay numbers players, starts when full and passes messages on', async () => {
  const server = await relay(0, '127.0.0.1', { grace: 50 });
  const url = `ws://127.0.0.1:${server.port}/relay?room=a&players=2`;
  try {
    const one = client(url);
    assert.deepEqual({ ...(await one.next(1))[0], token: 'T' }, { you: 1, room: 'a', token: 'T', v: 2 });
    const two = client(url);
    assert.deepEqual((await two.next(2)).map((m) => Object.keys(m).join()), ['you,room,token,v', 'start']);
    await one.next(2);
    const third = client(url);
    assert.deepEqual(await third.next(1), [{ full: true }]);
    // The sender cannot say who it is, and cannot smuggle other fields through.
    two.socket.send(JSON.stringify({ p: 1, t: 4, k: 3, you: 9 }));
    assert.deepEqual((await one.next(3))[2], { p: 2, t: 4, k: 3 });
    // An input for a tick already passed on, or one peers would not take, goes nowhere.
    two.socket.send(JSON.stringify({ t: 4, k: 1 }));
    two.socket.send(JSON.stringify({ t: 5, k: 999 }));
    two.socket.send(JSON.stringify({ t: 5, h: 'abc' }));
    assert.deepEqual((await one.next(4))[3], { p: 2, t: 5, h: 'abc' });
    // A player whose connection drops is away for the grace time, then gone: the game is over.
    two.socket.close();
    assert.deepEqual((await one.next(6)).slice(4), [{ away: 2 }, { left: 2 }]);
    one.socket.close();
    third.socket.close();
  } finally { server.close(); }
});

test('net: the lobby lists rooms, a quick match takes an open room or makes one, and empty rooms go', async () => {
  const server = await relay(0, '127.0.0.1', { grace: 50 });
  const at = `ws://127.0.0.1:${server.port}/relay`, rooms = async () => (await fetch(`http://127.0.0.1:${server.port}/relay/rooms`)).json();
  try {
    assert.deepEqual(await rooms(), []);
    const a1 = client(`${at}?room=a&players=2`);
    assert.equal((await a1.next(1))[0].room, 'a');
    // No room, or room=*: the first open room for that many players.
    const q1 = client(`${at}?players=3`);
    assert.deepEqual([(await q1.next(1))[0].you, q1.got[0].room], [1, 'quick-1']);
    const q2 = client(`${at}?room=*&players=3`);
    assert.deepEqual([(await q2.next(1))[0].you, q2.got[0].room], [2, 'quick-1']);
    const q3 = client(`${at}?players=2`);
    assert.deepEqual((await q3.next(2)).map((m) => m.you ?? m.start), [2, true]);
    assert.equal(q3.got[0].room, 'a');
    assert.deepEqual(await rooms(), [{ room: 'a', players: 2, joined: 2, started: true }, { room: 'quick-1', players: 3, joined: 2, started: false }]);
    // A room that has not started gives up a seat at once, and goes when nobody is in it.
    q2.socket.close();
    await until(async () => (await rooms())[1]?.joined === 1, 'a seat given up');
    q1.socket.close();
    await until(async () => (await rooms()).length === 1, 'quick-1 to go');
    // One that has started waits for its players to come back, then goes.
    a1.socket.close();
    q3.socket.close();
    await until(async () => (await rooms()).length === 0, 'room a to go');
    // The page of the relay itself is still there for anything else.
    assert.equal((await fetch(`http://127.0.0.1:${server.port}/`)).status, 426);
  } finally { server.close(); }
});

test('net: a wrong token is refused, and after the grace time nobody comes back', async () => {
  const server = await relay(0, '127.0.0.1', { grace: 100 });
  const at = `ws://127.0.0.1:${server.port}/relay`;
  try {
    const one = client(`${at}?room=b&players=2`), two = client(`${at}?room=b&players=2`);
    await two.next(2);
    await one.next(2);
    const token = two.got[0].token as string;
    two.socket.close();
    assert.deepEqual((await one.next(3))[2], { away: 2 });
    const wrong = client(`${at}?room=b&token=nope`);
    assert.match(String((await wrong.next(1))[0].refused), /wrong token/);
    assert.deepEqual((await one.next(4))[3], { left: 2 });
    const late = client(`${at}?room=b&token=${token}`);
    assert.ok((await late.next(1))[0].refused);
    one.socket.close();
  } finally { server.close(); }
});

test('net: a peer that drops comes back with its token, replays the game and ends in step with the others', async () => {
  const server = await relay(0, '127.0.0.1', { grace: 10_000 });
  const at = `ws://127.0.0.1:${server.port}/relay`, END = 300, GAME = `${SCENE}entity bell\n  pin top\n  box 4 1\n  button rang\n`;
  interface Peer { c: ReturnType<typeof client>; read: number; me: number; session: Session | null; held: number; random: () => number }
  const peers: Peer[] = [];
  const connect = async (url: string, seed: number): Promise<Peer> => {
    const c = client(url);
    await c.next(1);
    return { c, read: 0, me: c.got[0].you as number, session: null, held: 0, random: dice(seed) };
  };
  // What a page does each frame (web/netplay.ts): take what came, then run ticks, catching up when behind.
  const frame = (x: Peer): void => {
    for (; x.read < x.c.got.length; x.read++) {
      const m = x.c.got[x.read];
      if (m.start) x.session = new Session(parseScene(GAME).world, { player: x.me, players: 3 });
      else if (m.p) x.session?.receive(m as unknown as Message);
    }
    const s = x.session, send = (m: Message | null) => { if (m) x.c.socket.send(JSON.stringify(m)); };
    if (!s) return;
    if (x.random() < 0.1) x.held = Math.floor(x.random() * 16);
    for (let n = 0, more = true; more && n < 120; n++) {
      if (s.world.tick >= END) { s.settle(); more = false; } else { send(s.local(x.held, x.random() < 0.05 ? ['bell'] : [])); more = s.advance() && s.catching; }
      send(s.check());
    }
  };
  const rounds = async (n: number, done = () => false): Promise<void> => {
    for (let i = 0; i < n && !done(); i++) {
      peers.forEach(frame);
      await new Promise((r) => setTimeout(r, 1));
    }
  };
  try {
    for (let i = 0; i < 3; i++) peers.push(await connect(`${at}?room=c&players=3`, 21 + i));
    await rounds(80);
    const [a, b, c] = peers;
    assert.ok(a.session && a.session.world.tick > 40, 'the game did not run');
    const token = c.c.got[0].token as string;
    c.c.socket.close();
    await until(() => a.c.got.some((m) => m.away === 3), 'player 3 to be away');
    const leftAt = a.session!.world.tick, from = a.c.got.length;
    peers.pop();
    // The others play on: the relay says player 3 holds nothing.
    await rounds(120);
    assert.ok(a.session!.world.tick > leftAt + 45, `player 1 waited at ${a.session!.world.tick} for one who is away`);
    peers.push(await connect(`${at}?room=c&token=${token}`, 99));
    const back = peers[2];
    assert.equal(back.me, 3);
    await rounds(3000, () => peers.every((x) => x.session && x.session.world.tick >= END && x.session.confirmed >= END));
    assert.ok(a.c.got.slice(from).some((m) => m.p === 3 && m.k === 0), 'nothing was said for player 3 while away');
    assert.ok(a.c.got.some((m) => m.back === 3));
    const sessions = peers.map((x) => x.session!);
    assert.deepEqual(sessions.map((s) => [s.world.tick, s.confirmed >= END, s.desync]), [[END, true, null], [END, true, null], [END, true, null]]);
    // Hashes the one that came back sent of the ticks it replayed were checked by the others.
    assert.equal(hash(b.session!.world), hash(a.session!.world));
    assert.equal(hash(back.session!.world), hash(a.session!.world));
    assert.equal(back.session!.inputText(), a.session!.inputText());
    assert.match(back.session!.inputText(), /^\d+ 3:bell tap$/m);
    assert.ok(a.session!.world.events.filter((e) => e.name === 'rang').length > 10, 'nobody rang');
    assert.equal(run(GAME, { input: a.session!.inputText(), ticks: END }).hash, hash(a.session!.world));
    for (const x of peers) x.c.socket.close();
  } finally { server.close(); }
});

test('net: a relay closed in the middle of a game lets its process end', () => {
  // The players' connections end with it; nobody can come back, so no grace time (30 s) is waited out.
  const code = `const { relay } = await import(${JSON.stringify(new URL('../src/relay.ts', import.meta.url).href)});
    const r = await relay(0), at = 'ws://127.0.0.1:' + r.port + '/relay?room=r&players=2';
    await Promise.all([1, 2].map(() => new Promise((ok) => { new WebSocket(at).onmessage = (e) => { if (JSON.parse(e.data).start) ok(); }; })));
    r.close();
    console.log('closed');`;
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000 });
  assert.equal(p.stdout, 'closed\n', p.stderr);
  assert.equal(p.signal, null, 'the process was still waiting 20 s after the relay closed');
  assert.equal(p.status, 0, p.stderr);
});

test('net: a key pressed while only another player is in their field is a key, not a letter in that field', async () => {
  const { pointer, type } = await import('../src/ui.ts'), { hides } = await import('../src/view2.ts');
  const text = `world players=2\n${[1, 2].map((p) => `entity line${p}\n  pin bottom\n  box 8 1\n  field event=said max=30\n  for ${p}\n`).join('')}`;
  const at = (input: string) => run(text, { input, ticks: 3 }).world, was = { ...pointer };
  const press = (w: ReturnType<typeof at>, me: number): { took: boolean; said: string[] } => {
    const said: string[] = [];
    Object.assign(pointer, { typed: [-9, '', 0], on: -1, lag: 2, sees: (id: number) => !hides(w, id, me) });
    return { took: type(w, { key: 'r', preventDefault() {} } as KeyboardEvent, (k) => { said.push(k); }), said };
  };
  try {
    const one = at('1 1:line1 tap\n'), both = at('1 1:line1 tap\n1 2:line2 tap\n');
    assert.deepEqual(press(one, 2), { took: false, said: [] });
    assert.deepEqual(press(one, 1), { took: true, said: ['tap:line1=r'] });
    assert.deepEqual([press(both, 1).said, press(both, 2).said], [['tap:line1=r'], ['tap:line2=r']]);
  } finally { Object.assign(pointer, was); }
});
