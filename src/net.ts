// Network play by rollback: every peer runs the whole game and only inputs travel.
//
// The simulation is deterministic, so peers that apply the same inputs have the same state.
// A peer does not wait for the others: it assumes they still hold what they held, and when
// an input turns out different it goes back to that tick and runs forward again. Messages
// are small JSON values; any ordered transport carries them (see relay.ts). Peers compare
// state hashes now and then, so a game that is not deterministic is reported, not lived with.
//
// With an authoritative server (Authority, at the end) the server runs the game too and decides
// every tick's inputs; peers predict the same way and take its word.
//
// The rule for scripts is the one for saved states: what matters is in the world, not in a
// module's variables, since rolling back restores the world only.
import { freeLink, restoreLink, saveLink } from './physics.ts';
import type { SavedLink } from './physics.ts';
import { parseScene, serialize } from './scene.ts';
import { ACTIONS, hash, step } from './sim.ts';
import type { Table } from './store.ts';
import type { World } from './world.ts';

/**
 * Input of player `p` for tick `t` (a bit per action, in the order of ACTIONS), or the hash of its
 * state at `t`. `ks` is a run of inputs from `t` on: the relay sends a room's history this way to a peer
 * that comes back. From an authoritative server: `d`, the decision for tick `t` (each player whose
 * input changed, then its mask), `run`, decisions from `t` on, or `snap`, its state at `t` as scene
 * text, with `held`, what each player held, and `at`, the tick whose hash was found wrong.
 */
export interface Message {
  p?: number; t: number; k?: number; h?: string; ks?: number[];
  d?: number[]; run?: number[][]; snap?: string | null; held?: number[]; at?: number;
}

/** Ticks between hash comparisons. */
const CHECK = 30;

/** A world as rollback keeps it: `restore` puts it back exactly. kiln synctest tests this pair. */
export interface Snapshot {
  tick: number; hz: number; seed: number; g: number[]; names: (string | null)[]; ids: Map<string, number>;
  comps: Map<string, Table>; pressed: Set<string>; pointer: { x: number; y: number } | null; overlaps: Set<string>; events: number; link: SavedLink | null;
  /** The scene as the run began (`reset:`): undefined before the first step decides it. */
  origin: string | undefined;
  paused?: number;
}

const copyComps = (from: Map<string, Table>): Map<string, Table> => {
  const to = new Map<string, Table>();
  for (const [name, m] of from) to.set(name, m.clone());
  return to;
};

export const save = (w: World): Snapshot => ({
  tick: w.tick, hz: w.hz, seed: w.seed, g: [w.gx, w.gy, w.gz], names: [...w.names], ids: new Map(w.ids), comps: copyComps(w.comps),
  pressed: new Set(w.pressed), pointer: w.pointer && { ...w.pointer }, overlaps: new Set(w.overlaps), events: w.events.length, link: saveLink(w), origin: w.origin,/*pause*/ paused: w.paused,/*/pause*/
});

export function restore(w: World, s: Snapshot): void {
  freeLink(w);
  w.tick = s.tick; w.hz = s.hz; w.seed = s.seed; [w.gx, w.gy, w.gz] = s.g;
  w.names = [...s.names]; w.ids = new Map(s.ids); w.comps = copyComps(s.comps); w.version++;
  w.pressed = new Set(s.pressed); w.pointer = s.pointer && { ...s.pointer }; w.overlaps = new Set(s.overlaps);
  w.events.length = s.events; w.origin = s.origin;/*pause*/ w.paused = s.paused!;/*/pause*/
  restoreLink(w, s.link);
}

/** The name of a player's action in the world: player 1's are the plain ones. */
const named = (p: number, action: string): string => (p === 1 ? action : `${p}:${action}`);

const goodKeys = (k: unknown): k is number => Number.isInteger(k) && (k as number) >= 0 && (k as number) < 1 << ACTIONS.length;

/** Run tick `w.tick` with what each player holds (a mask per player, player 1 first). */
function play(w: World, keys: number[]): void {
  const changes: [string, boolean][] = [];
  keys.forEach((mask, i) => ACTIONS.forEach((action, bit) => {
    const name = named(i + 1, action), down = (mask & (1 << bit)) !== 0;
    if (w.pressed.has(name) !== down) changes.push([name, down]);
  }));
  step(w, new Map([[w.tick, changes]]));
}

/** Ticks `from` to `to` (not included) as an input script; `row(t)` is every player's mask at `t`. */
function script(players: number, from: number, to: number, row: (t: number) => number[], before: number[]): string {
  const lines: string[] = [], was = [...before];
  for (let t = from; t < to; t++) {
    const now = row(t);
    for (let p = 1; p <= players; p++) {
      ACTIONS.forEach((action, bit) => {
        if ((now[p - 1] ^ was[p - 1]) & (1 << bit)) lines.push(`${t} ${named(p, action)} ${now[p - 1] & (1 << bit) ? 'down' : 'up'}`);
      });
      was[p - 1] = now[p - 1];
    }
  }
  return lines.map((l) => `${l}\n`).join('');
}

export interface SessionOptions {
  /** Which player this peer is, from 1. */
  player: number;
  players: number;
  /** Ticks between pressing and acting. A little delay saves most rollbacks. */
  delay?: number;
  /** How many ticks this peer may run ahead of what it knows for certain. */
  window?: number;
  /**
   * The inputs come from an authoritative server (Authority, below) that decides every tick,
   * this peer's own input included; the peer predicts and takes the server's word.
   */
  server?: boolean;
  /** With a server: ticks to keep ahead of the last tick it decided, so this peer's inputs reach it in time. */
  lead?: number;
}

export class Session {
  readonly world: World;
  readonly player: number;
  readonly players: number;
  readonly delay: number;
  readonly window: number;
  readonly server: boolean;
  readonly lead: number;
  /** The tick at which this peer's state was found to differ from another's, or null. */
  desync: number | null = null;
  /** How many times the world was taken back, and how many ticks were run again. */
  rollbacks = 0;
  resimulated = 0;
  /** With a server: how many times it found this peer's state wrong and sent its own. */
  resyncs = 0;
  private inputs: number[][];
  /** For each player, the ticks from `from` on whose input is known. */
  private readonly known: number[];
  /** The first tick this peer's inputs start at: 0, or where the server's state was taken. */
  private from = 0;
  /** With a server: what this player said, until the server decides those ticks. */
  private mine = new Map<number, number>();
  private used: number[][] = [];
  private readonly snapshots = new Map<number, Snapshot>();
  private readonly hashes = new Map<number, string>();
  private readonly theirs = new Map<number, string[]>();
  private readonly start: Snapshot | null;
  private dirty = Infinity;
  private nextCheck = CHECK;

  /** The world must be freshly loaded, the same on every peer. */
  constructor(world: World, options: SessionOptions) {
    this.world = world;
    this.player = options.player;
    this.players = options.players;
    this.delay = options.delay ?? 2;
    this.window = options.window ?? 30;
    this.server = options.server ?? false;
    this.lead = options.lead ?? 8;
    // Nothing was pressed before the delay could pass: every peer knows that without a message.
    // A server says so itself.
    const before = this.server ? 0 : this.delay;
    this.inputs = Array.from({ length: this.players }, () => new Array<number>(before).fill(0));
    this.known = new Array<number>(this.players).fill(before);
    this.start = this.server ? save(world) : null;
  }

  /** Ticks below this ran, or will run, with every player's real input. */
  get confirmed(): number {
    return Math.min(...this.known);
  }

  /** True while this peer should run more ticks at once: it came back and replays, or is behind the server. */
  get catching(): boolean {
    if (this.server) return this.world.tick < this.confirmed + this.lead;
    return this.inputs[this.player - 1][this.world.tick + this.delay] !== undefined;
  }

  /** Say what this player holds now. Returns what to send, or null when this tick was already said (stalled). */
  local(keys: number): Message | null {
    const t = this.world.tick + this.delay;
    if (this.server) {
      // Too late for the server to take it, or already said.
      if (t < this.confirmed || this.mine.has(t)) return null;
      this.mine.set(t, keys);
      return { p: this.player, t, k: keys };
    }
    if (this.inputs[this.player - 1][t] !== undefined) return null;
    this.record(this.player, t, keys);
    return { p: this.player, t, k: keys };
  }

  /**
   * Take a message from the relay or the server. One that makes no sense is dropped. Inputs of
   * this peer's own player come only in the history of a room it comes back to.
   */
  receive(m: Message): void {
    if (this.server) return this.told(m);
    const { p, t, k, h, ks } = m;
    if (!Number.isInteger(p) || p! < 1 || p! > this.players || !Number.isInteger(t) || t < 0) return;
    // A history may reach far past this world's tick; only the relay makes one.
    if (Array.isArray(ks)) return ks.forEach((x, i) => this.input(p!, t + i, x));
    if (t > this.world.tick + 8 * this.window + this.delay) return;
    if (typeof h === 'string') {
      if (p === this.player) return;
      if (!this.theirs.has(t)) this.theirs.set(t, []);
      this.theirs.get(t)!.push(h);
      this.compare(t);
    } else this.input(p!, t, k);
  }

  private input(p: number, t: number, k: unknown): void {
    if (!goodKeys(k) || this.inputs[p - 1][t] !== undefined) return;
    this.record(p, t, k);
    if (t < this.world.tick && this.used[t][p - 1] !== k) this.dirty = Math.min(this.dirty, t);
  }

  private record(p: number, t: number, keys: number): void {
    const list = this.inputs[p - 1];
    list[t] = keys;
    while (list[this.known[p - 1]] !== undefined) this.known[p - 1]++;
  }

  /** From the server: a tick decided (`d`, a run of them), or its state. */
  private told(m: Message): void {
    const { t } = m;
    if (!Number.isInteger(t) || t < 0) return;
    if (m.snap !== undefined) return this.resync(m.snap, t, m.held, m.at);
    if (Array.isArray(m.run)) return m.run.forEach((d, i) => this.decided(t + i, d));
    this.decided(t, m.d ?? []);
  }

  /** The server's inputs for tick `t`: `d` lists the players whose input changed, and to what. */
  private decided(t: number, d: unknown): void {
    if (t !== this.confirmed || !Array.isArray(d) || d.length % 2) return;
    const row = this.inputs.map((list) => list[t - 1] ?? 0);
    for (let i = 0; i < d.length; i += 2) {
      const p = d[i], k = d[i + 1];
      if (!Number.isInteger(p) || p < 1 || p > this.players || !goodKeys(k)) return;
      row[p - 1] = k;
    }
    row.forEach((k, i) => { this.inputs[i][t] = k; this.known[i] = t + 1; });
    this.mine.delete(t);
    if (t < this.world.tick && this.used[t].some((k, i) => k !== row[i])) this.dirty = Math.min(this.dirty, t);
  }

  /**
   * Take the server's state at tick `t` (scene text, with what each player held), or with null
   * go back to the start, from where the server's decisions follow. `at`: the tick whose hash
   * the server found wrong; absent when this peer joins or comes back.
   */
  private resync(text: unknown, t: number, held: unknown, at: unknown): void {
    let fresh: Snapshot;
    if (text === null) fresh = this.start!;
    else {
      if (typeof text !== 'string' || !Array.isArray(held) || held.length !== this.players || !held.every(goodKeys)) return;
      try { fresh = save(parseScene(text).world); } catch { return; }
      if (fresh.tick !== t) return;
    }
    restore(this.world, fresh);
    const from = this.world.tick;
    this.inputs = Array.from({ length: this.players }, (_, i) => {
      const list: number[] = [];
      if (from > 0) list[from - 1] = (held as number[])[i];
      return list;
    });
    this.known.fill(from);
    this.from = from;
    this.mine.clear();
    this.used = [];
    this.snapshots.clear();
    this.hashes.clear();
    this.theirs.clear();
    this.dirty = Infinity;
    this.nextCheck = Math.max(CHECK, Math.ceil(from / CHECK) * CHECK);
    this.desync = null;
    if (at !== undefined) this.resyncs++;
  }

  /** What player `p` holds at tick `t`: what they said, or what they last said. */
  private guess(p: number, t: number): number {
    const said = this.inputs[p - 1][t];
    if (said !== undefined) return said;
    if (this.server && p === this.player && this.mine.has(t)) return this.mine.get(t)!;
    return this.inputs[p - 1][this.known[p - 1] - 1] ?? 0;
  }

  /** Bring the past up to date with what has arrived, without running a new tick. */
  settle(): void {
    if (this.dirty === Infinity) return;
    const target = this.world.tick, from = this.dirty;
    this.dirty = Infinity;
    restore(this.world, this.snapshots.get(from)!);
    this.rollbacks++;
    this.resimulated += target - from;
    while (this.world.tick < target) this.simulate();
  }

  /**
   * Run one tick. False when this peer is already as far ahead of the others as it may be:
   * call again after more has arrived.
   */
  advance(): boolean {
    this.settle();
    if (this.world.tick - this.confirmed >= this.window) return false;
    this.simulate();
    for (const t of this.snapshots.keys()) if (t < Math.min(this.confirmed, this.world.tick - 1)) this.snapshots.delete(t);
    return true;
  }

  private simulate(): void {
    const w = this.world, t = w.tick;
    this.snapshots.set(t, save(w));
    if (t % CHECK === 0) this.hashes.set(t, hash(w));
    play(w, this.used[t] = Array.from({ length: this.players }, (_, i) => this.guess(i + 1, t)));
  }

  /** A hash to send, once the state it is of can no longer change; null when there is none yet. */
  check(): Message | null {
    const t = this.nextCheck, h = this.hashes.get(t);
    if (h === undefined || t > this.confirmed || this.dirty !== Infinity) return null;
    this.nextCheck += CHECK;
    this.compare(t);
    return { p: this.player, t, h };
  }

  private compare(t: number): void {
    // Only what both sides are sure of: our own is final once it has been sent.
    if (t >= this.nextCheck) return;
    const mine = this.hashes.get(t);
    if (mine !== undefined && this.theirs.get(t)?.some((h) => h !== mine)) this.desync ??= t;
  }

  /**
   * The confirmed part of the session as an input script: replaying it alone gives the same
   * states. After the server's state was taken, it starts there.
   */
  inputText(): string {
    const before = this.inputs.map((list) => list[this.from - 1] ?? 0);
    return script(this.players, this.from, Math.min(this.confirmed, this.world.tick), (t) => this.inputs.map((list) => list[t]), before);
  }
}

export interface AuthorityOptions {
  /** How many players; the world's own count when left out. */
  players?: number;
  /** How far ahead of the server's tick an input may be for; one further is dropped. */
  ahead?: number;
}

/** Hash checks a server keeps for comparing: a peer's hash older than this is not checked. */
const KEPT = 64;
/** Ticks in one message of the decisions sent to a peer that replays from the start. */
const RUN = 1000;

/**
 * An authoritative server: it runs the game itself and decides what every player holds at
 * every tick. An input that has not come in when the server runs its tick is too late: that
 * player holds nothing then. So a slow peer, or one that stops, stalls nobody, and nobody can
 * change a tick once it is decided. Peers (Session with `server`) predict and roll back to the
 * decisions. A peer whose hash differs from the server's gets the server's state.
 * `receive` and `step` are the whole of it: the transport says which player a message is from,
 * and calls `step` at the world's rate (relay.ts) or when a test says.
 */
export class Authority {
  readonly world: World;
  readonly players: number;
  readonly ahead: number;
  /** Inputs that came in after their tick ran, and so counted for nothing. */
  late = 0;
  /** Peers' hashes compared with the server's, and how many of them differed. */
  checked = 0;
  wrong = 0;
  /** For each player, the inputs that came in for ticks not yet run. */
  private readonly pending: Map<number, number>[];
  /** What each player held at the last tick run. */
  private last: number[];
  /** Every tick's decision as sent: the changes, a player and a mask each. */
  private readonly decisions: number[][] = [];
  private readonly hashes = new Map<number, string>();
  /** For each player, the tick of the state it was last sent: its hashes up to there are not checked. */
  private readonly since: number[];

  /** The world must be freshly loaded, the same as the peers'. */
  constructor(world: World, options: AuthorityOptions = {}) {
    this.world = world;
    this.players = options.players ?? world.players;
    this.ahead = options.ahead ?? 120;
    this.pending = Array.from({ length: this.players }, () => new Map());
    this.last = new Array<number>(this.players).fill(0);
    this.since = new Array<number>(this.players).fill(0);
  }

  /**
   * Take a message from player `p`, whoever the message says it is from. Returns what to send
   * back to that player alone: its state was found wrong, and here is the server's.
   */
  receive(p: number, m: Message): Message[] {
    if (!Number.isInteger(p) || p < 1 || p > this.players || typeof m !== 'object' || m === null) return [];
    const { t, k, h } = m;
    if (!Number.isInteger(t)) return [];
    if (typeof h === 'string') {
      const mine = this.hashes.get(t);
      if (mine === undefined || t <= this.since[p - 1]) return [];
      this.checked++;
      if (h === mine) return [];
      this.wrong++;
      this.since[p - 1] = this.world.tick;
      return this.state(t);
    }
    // Only ticks still to run, not too far ahead, and only the first word on each.
    if (t < this.world.tick && goodKeys(k)) this.late++;
    if (t < this.world.tick || t >= this.world.tick + this.ahead || !goodKeys(k) || this.pending[p - 1].has(t)) return [];
    this.pending[p - 1].set(t, k);
    return [];
  }

  /** Run one tick and return the decision, to be sent to every peer. */
  step(): Message {
    const t = this.world.tick, keys = this.pending.map((m) => {
      const k = m.get(t) ?? 0;
      m.delete(t);
      return k;
    });
    const d: number[] = [];
    keys.forEach((k, i) => { if (k !== this.last[i]) d.push(i + 1, k); });
    this.last = keys;
    this.decisions.push(d);
    play(this.world, keys);
    const now = this.world.tick;
    if (now % CHECK === 0) {
      this.hashes.set(now, hash(this.world));
      this.hashes.delete(now - KEPT * CHECK);
    }
    return d.length ? { t, d } : { t };
  }

  /**
   * What a peer needs to be where the server is, sent before the next decision: the state as
   * scene text, or, with a physics backend (whose exact state the text does not hold), a word
   * to go back to the start and every decision so far. `at`: the tick whose hash was wrong.
   */
  state(at?: number): Message[] {
    const why = at === undefined ? {} : { at };
    if (!this.world.physics) return [{ t: this.world.tick, snap: serialize(this.world), held: [...this.last], ...why }];
    const out: Message[] = [{ t: 0, snap: null, ...why }];
    for (let t = 0; t < this.decisions.length; t += RUN) out.push({ t, run: this.decisions.slice(t, t + RUN) });
    return out;
  }

  /** Every tick run, as an input script: replaying it alone gives the server's state. */
  inputText(): string {
    const row = new Array<number>(this.players).fill(0);
    return script(this.players, 0, this.decisions.length, (t) => {
      const d = this.decisions[t];
      for (let i = 0; i < d.length; i += 2) row[d[i] - 1] = d[i + 1];
      return [...row];
    }, new Array<number>(this.players).fill(0));
  }
}

/** The bit mask of a set of held actions, as `Session.local` wants it. */
export const maskOf = (held: { has(action: string): boolean }): number => ACTIONS.reduce((m, action, bit) => (held.has(action) ? m | (1 << bit) : m), 0);
