// A relay for network games: it gives each peer that joins a room a player number and
// passes every message on to the others. It never runs the game: peers simulate it.
//
// Lobby: GET /relay/rooms lists the rooms, and joining with no room (or room=*) takes the
// first open room for that many players, or makes one.
// Coming back: each peer gets a token when it joins. A peer whose connection drops may come
// back with it (/relay?room=R&token=T) within the grace time and keep its player number. The
// relay keeps every input of the room, and the peer that comes back replays them all from the
// start. While a player is away the others play on: the relay, not each peer, says that the
// absent player holds nothing, tick by tick, as ordinary input messages, so every peer applies
// the same inputs. When the grace time passes the player has left and the game is over.
//
// Authoritative server: given a scene (`kiln relay --scene FILE`), the relay runs each room's
// game itself (Authority in net.ts) at the world's rate and is the source of truth: it decides
// every tick's inputs, a late one counting as nothing held, and peers only predict. A peer that
// comes back, or whose hash differs, gets the server's state instead of the room's history.
//
// WebSocket (RFC 6455) is written out here, as much of it as a browser needs for short
// text messages, so that the engine has no dependency for it.
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Authority, NET, goodTaps } from './net.ts';
import type { Message } from './net.ts';
import { loadBackend, physicsOf } from './physics.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { ACTIONS, hash } from './sim.ts';

/** The longest message taken from a peer: inputs and hashes are far shorter. */
const MOST = 4096;
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
/** Inputs in one message of the history sent to a peer that comes back. */
const CHUNK = 1000;
/** How far past its last input a player's next one may be: Session sends them one tick apart. */
const GAP = 256;

interface Seat { player: number; token: string; socket: Duplex | null; timer?: ReturnType<typeof setTimeout> }
interface Room {
  name: string; players: number; seats: Seat[]; started: boolean;
  /** A player left for good: nobody can come back, and the room goes when the last peer leaves. */
  over: boolean;
  /** Every input passed on, by player and tick: what a peer that comes back replays. */
  /** What its first page speaks (net.ts `NET`): only its like may join. */
  speaks: number;
  inputs: number[][];
  /** What each player tapped, by tick. */
  taps: Map<number, string[]>[];
  /** For each player, the first tick whose input has not been passed on. */
  next: number[];
  /** With a scene: the server that runs the game, and what stops its clock. */
  server?: Authority;
  stop?: () => void;
}

export interface RelayOptions {
  /** How long, in milliseconds, a player whose connection dropped may take to come back. */
  grace?: number;
  /** Run every room's game here, as an authoritative server: the scene and its scripts. */
  authority?: { scene: string; mods?: Mods };
  /** Calls `run` once a tick at `hz` until the function it returns is called. Tests bring their own. */
  clock?: (run: () => void, hz: number) => () => void;
  /** Counts what goes through, for measuring. */
  meter?: Meter;
  /** Told when a room's server starts, for measuring. */
  started?: (room: string, server: Authority) => void;
}

/** WebSocket frames and their bytes (headers included) taken from peers and sent to them. */
export interface Meter { in: number; inBytes: number; out: number; outBytes: number }

/**
 * Calls `run` `hz` times a second by the wall clock, not by timer counts (a timer of 1000/60 ms
 * fires 62.5 times a second): a late timer runs the ticks that are due, up to half a second's.
 */
export const everyTick = (run: () => void, hz: number): (() => void) => {
  const start = performance.now();
  let done = 0;
  const timer = setInterval(() => {
    const due = Math.floor(((performance.now() - start) * hz) / 1000);
    if (due - done > hz / 2) done = due - Math.ceil(hz / 2);
    while (done < due) { done++; run(); }
  }, Math.max(1, Math.floor(500 / hz)));
  return () => clearInterval(timer);
};

/** One room as GET /relay/rooms lists it; with a server, also its tick and state hash. */
export interface RoomInfo { room: string; players: number; joined: number; started: boolean; tick?: number; hash?: string }

function frame(socket: Duplex, opcode: number, data: Buffer, meter?: Meter): void {
  if (socket.destroyed) return;
  let head: Buffer;
  if (data.length < 126) head = Buffer.from([0x80 | opcode, data.length]);
  else if (data.length < 65536) head = Buffer.from([0x80 | opcode, 126, data.length >> 8, data.length & 255]);
  else {
    // A server's state can be longer.
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(data.length), 2);
  }
  if (meter) { meter.out++; meter.outBytes += head.length + data.length; }
  socket.write(Buffer.concat([head, data]));
}
const tell = (socket: Duplex, message: object, meter?: Meter): void => frame(socket, 1, Buffer.from(JSON.stringify(message)), meter);

/** Call `text` for each message and `gone` once, when the connection ends or misbehaves. */
function listen(socket: Duplex, first: Buffer, text: (s: string) => void, gone: () => void, meter?: Meter): void {
  let buffered = first, over = false;
  const end = (): void => {
    if (over) return;
    over = true;
    socket.destroy();
    gone();
  };
  const read = (): void => {
    while (!over && buffered.length >= 2) {
      const opcode = buffered[0] & 15, masked = buffered[1] & 128;
      let length = buffered[1] & 127, at = 2;
      if (length === 126) {
        if (buffered.length < 4) return;
        length = buffered.readUInt16BE(2);
        at = 4;
      }
      // A browser's frames are whole, masked and short; anything else ends the connection.
      if (!(buffered[0] & 128) || !masked || length === 127 || length > MOST) return end();
      if (buffered.length < at + 4 + length) return;
      const mask = buffered.subarray(at, at + 4), data = Buffer.from(buffered.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buffered = buffered.subarray(at + 4 + length);
      if (meter) { meter.in++; meter.inBytes += at + 4 + length; }
      if (opcode === 1) text(data.toString('utf8'));
      else if (opcode === 9) frame(socket, 10, data);
      else if (opcode !== 10) return end();
    }
  };
  socket.on('data', (d: Buffer) => { buffered = Buffer.concat([buffered, d]); read(); });
  socket.on('error', end);
  socket.on('close', end);
  socket.on('end', end);
  read();
}

/**
 * Serve rooms on `server`: WebSocket at /relay?room=NAME&players=N (or &token=T to come back),
 * the list at GET /relay/rooms. Returns a function that drops every peer.
 */
export function attachRelay(server: Server, options: RelayOptions = {}): () => void {
  const { grace = 30_000, authority, clock = everyTick, meter, started } = options;
  // The scene is read once here, so that a bad one fails at the start.
  const game = authority && parseScene(authority.scene).world;
  const say = (socket: Duplex, message: object): void => tell(socket, message, meter);
  const rooms = new Map<string, Room>(), sockets = new Set<Duplex>();
  let made = 0, dropped = false;
  const open = (r: Room): boolean => !r.started && r.seats.length < r.players;
  const send = (r: Room, message: object, but?: Seat): void => { for (const s of r.seats) if (s !== but && s.socket) say(s.socket, message); };
  const pass = (r: Room, p: number, t: number, k: number, from?: Seat, e?: string[]): void => {
    r.inputs[p - 1][t] = k;
    if (e) r.taps[p - 1].set(t, e);
    r.next[p - 1] = t + 1;
    send(r, { p, t, k, e }, from);
  };
  // A room that nobody is in, and nobody can come back to, is gone.
  const tidy = (r: Room): void => {
    if (r.seats.some((s) => s.socket) || (r.started && !r.over && r.seats.length)) return;
    r.stop?.();
    for (const s of r.seats) clearTimeout(s.timer);
    if (rooms.get(r.name) === r) rooms.delete(r.name);
  };
  const end = (r: Room, seat: Seat): void => {
    r.over = true;
    r.stop?.();
    for (const s of r.seats) clearTimeout(s.timer);
    send(r, { left: seat.player });
    tidy(r);
  };

  // The list is answered before whatever else the server serves.
  const others = server.listeners('request') as RequestListener[];
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    if (req.method === 'GET' && new URL(req.url ?? '/', 'http://x').pathname === '/relay/rooms') {
      const list: RoomInfo[] = [...rooms.values()].map((r) => ({
        room: r.name, players: r.players, joined: r.seats.length, started: r.started, ...(r.server ? { tick: r.server.world.tick, hash: hash(r.server.world) } : {}),
      }));
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      return void res.end(JSON.stringify(list));
    }
    for (const f of others) f.call(server, req, res);
  });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://x'), key = req.headers['sec-websocket-key'];
    // A server's game says how many play.
    const speaks = Number(url.searchParams.get('v') ?? 1), players = game ? game.players : Number(url.searchParams.get('players') ?? 2), asked = url.searchParams.get('room'), token = url.searchParams.get('token');
    if (url.pathname !== '/relay' || !key || (token === null && (!Number.isInteger(players) || players < 2 || players > 64))) return void socket.destroy();
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
    sockets.add(socket);
    let room: Room | undefined, seat: Seat | undefined;
    if (token !== null) {
      room = rooms.get(asked ?? '');
      seat = room && !room.over ? room.seats.find((s) => s.token === token) : undefined;
    } else {
      const quick = asked === null || asked === '*';
      room = quick ? [...rooms.values()].find((r) => open(r) && r.players === players && r.speaks === speaks) : rooms.get(asked);
      if (!room && !(authority && speaks !== NET)) {
        let name = asked!;
        if (quick) do name = `quick-${++made}`; while (rooms.has(name));
        rooms.set(name, room = { name, players, seats: [], started: false, over: false, speaks, inputs: Array.from({ length: players }, () => []), taps: Array.from({ length: players }, () => new Map()), next: new Array<number>(players).fill(0) });
      }
      if (room && open(room) && room.players === players && room.speaks === speaks) {
        let player = 1;
        while (room.seats.some((s) => s.player === player)) player++;
        room.seats.push(seat = { player, token: randomBytes(12).toString('base64url'), socket });
      }
    }
    // Coming back: the old connection, if the relay has not seen it end yet, is dropped.
    const old = token !== null && seat ? seat.socket : null;
    if (token !== null && seat) {
      clearTimeout(seat.timer);
      seat.socket = socket;
      old?.destroy();
    }
    const mine = room, me = seat;
    listen(socket, head, (s) => {
      if (!mine || !me || me.socket !== socket || !mine.started) return;
      let m: unknown;
      try { m = JSON.parse(s); } catch { return; }
      if (typeof m !== 'object' || m === null) return;
      // The relay says who a message is from, not the sender.
      const { t, k, h, e } = m as { t?: unknown; k?: unknown; h?: unknown; e?: unknown };
      if (mine.server) {
        for (const back of mine.server.receive(me.player, m as Message)) say(socket, back);
        return;
      }
      if (!Number.isInteger(t) || (t as number) < 0) return;
      const tick = t as number;
      if (typeof h === 'string' && h.length <= 64) return send(mine, { p: me.player, t: tick, h }, me);
      // An input goes on only if peers will take it: one per player and tick, in order.
      if (!Number.isInteger(k) || (k as number) < 0 || (k as number) >= 1 << ACTIONS.length || tick < mine.next[me.player - 1] || tick > mine.next[me.player - 1] + GAP) return;
      for (const away of mine.seats) if (!away.socket && !mine.over) for (let u = mine.next[away.player - 1]; u <= tick; u++) pass(mine, away.player, u, 0);
      pass(mine, me.player, tick, k as number, me, goodTaps(e) ? e : undefined);
    }, () => {
      sockets.delete(socket);
      // A relay that was closed waits for nobody to come back: the grace timer would keep the process alive.
      if (dropped || !mine || !me || me.socket !== socket) return;
      me.socket = null;
      if (!mine.started) mine.seats = mine.seats.filter((x) => x !== me);
      else if (mine.over) send(mine, { left: me.player });
      else {
        send(mine, { away: me.player });
        me.timer = setTimeout(() => end(mine, me), grace);
      }
      tidy(mine);
    }, meter);
    if (token !== null && (!room || !seat)) {
      say(socket, { refused: 'no seat to come back to: wrong token, or the game is over' });
      return void socket.end();
    }
    if (!room || !seat) {
      // An older page knows only `full`; a newer one shows why.
      const other = room ? room.speaks : NET;
      return say(socket, { full: true, ...(other !== speaks ? { why: `this page speaks version ${speaks} of the network game and ${room ? 'the room' : 'this server'} version ${other}: build or load the older one again with the newer Kiln` } : {}) });
    }
    say(socket, { you: seat.player, room: room.name, token: seat.token, v: NET });
    if (token !== null) {
      if (!room.started) return;
      if (room.server) {
        say(socket, { start: true, server: true });
        for (const m of room.server.state()) say(socket, m);
        return send(room, { back: seat.player }, seat);
      }
      say(socket, { start: true, said: room.next[seat.player - 1] });
      room.inputs.forEach((list, i) => {
        for (let t = 0; t < list.length;) {
          if (list[t] === undefined) { t++; continue; }
          const from = t, ks: number[] = [];
          while (list[t] !== undefined && ks.length < CHUNK) ks.push(list[t++]);
          const es = [...room.taps[i]].flatMap(([at, e]) => (at >= from && at < t ? [[at - from, e]] : []));
          say(socket, { p: i + 1, t: from, ks, ...(es.length ? { es } : {}) });
        }
      });
      return send(room, { back: seat.player }, seat);
    }
    if (room.seats.length === room.players) {
      room.started = true;
      if (!authority) return send(room, { start: true });
      const world = parseScene(authority.scene).world, r = room;
      if (authority.mods) { world.pre = authority.mods.pre; world.post = authority.mods.post; }
      r.server = new Authority(world, { players: r.players });
      started?.(r.name, r.server);
      send(r, { start: true, server: true });
      r.stop = clock(() => send(r, r.server!.step()), world.hz);
    }
  });
  return () => {
    dropped = true;
    for (const r of rooms.values()) {
      r.stop?.();
      for (const s of r.seats) clearTimeout(s.timer);
    }
    for (const s of sockets) s.destroy();
  };
}

/** A relay on its own server. With `authority`, the physics backend its scene asks for is loaded first. */
export async function relay(port: number, host = '127.0.0.1', options: RelayOptions = {}): Promise<{ port: number; close: () => void }> {
  if (options.authority) await loadBackend(physicsOf(options.authority.scene));
  const server = createServer((_, res) => { res.writeHead(426); res.end('this is a Kiln relay: connect by WebSocket at /relay, list rooms at /relay/rooms'); });
  const drop = attachRelay(server, options);
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => ok({ port: (server.address() as import('node:net').AddressInfo).port, close: () => { drop(); server.close(); server.closeAllConnections(); } }));
  });
}
