// Many players on an authoritative server: the relay runs the game (`kiln relay --scene`) and
// every player is a page's own code (web/netplay.ts) over a WebSocket, in child processes.
//   node bench/net.ts [--players 16,64] [--lag 0,40] [--seconds 10]
// --lag: milliseconds added each way to every message of every player (so 40 is 80 ms there
// and back). Prints a table for bench/NET.md. Numbers are from whatever machine runs this: the
// server in this process, the players in three more.
import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Authority } from '../src/net.ts';
import { everyTick, relay } from '../src/relay.ts';
import type { Meter } from '../src/relay.ts';
import { parseScene } from '../src/scene.ts';
import { ACTIONS } from '../src/sim.ts';
import { join } from '../web/netplay.ts';

const args = process.argv.slice(2);
const flag = (name: string, other: string): string => (args.includes(name) ? args[args.indexOf(name) + 1] : other);
const dice = (seed: number): (() => number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;

/** An arena for `n` players: walls, a runner each, two coins a player. */
export function arena(n: number): string {
  const side = Math.ceil(Math.sqrt(n)) * 6 + 6, out = [`world players=${n} seed=1`];
  out.push(`entity top\n  pos -1 -1\n  box ${side + 2} 1\n  solid`, `entity bottom\n  pos -1 ${side}\n  box ${side + 2} 1\n  solid`);
  out.push(`entity west\n  pos -1 0\n  box 1 ${side}\n  solid`, `entity east\n  pos ${side} 0\n  box 1 ${side}\n  solid`);
  const per = Math.ceil(Math.sqrt(n));
  for (let p = 1; p <= n; p++) {
    const x = ((p - 1) % per) * 6 + 3, y = Math.floor((p - 1) / per) * 6 + 3;
    out.push(`entity p${p}\n  pos ${x} ${y}\n  box 1 1\n  vel\n  ctrl 6${p > 1 ? ` player=${p}` : ''}\n  tag runner`);
    out.push(`entity c${p}a\n  pos ${x + 2} ${y}\n  box 1 1\n  trigger #runner got despawn-self`, `entity c${p}b\n  pos ${x} ${y + 2}\n  box 1 1\n  trigger #runner got despawn-self`);
  }
  return `${out.join('\n')}\n`;
}

interface PeerReport { frames: number; ms: number; rollbacks: number; resimulated: number; resyncs: number; desync: number; ticks: number }

/** A child: `count` players that each change what they hold about three times a second. */
async function peers(): Promise<void> {
  const url = flag('--peer', ''), count = Number(flag('--count', '1')), n = Number(flag('--n', '2')), lag = Number(flag('--lag', '0'));
  const seconds = Number(flag('--seconds', '10')), random = dice(Number(flag('--seed', '1')));
  if (lag > 0) {
    const Real = globalThis.WebSocket;
    globalThis.WebSocket = class extends Real {
      override set onmessage(f: ((e: MessageEvent) => void) | null) { super.onmessage = f && ((e) => setTimeout(() => f.call(this, e), lag)); }
      override get onmessage() { return super.onmessage; }
      override send(data: string): void { setTimeout(() => { if (this.readyState === 1) super.send(data); }, lag); }
    } as typeof WebSocket;
  }
  const scene = arena(n);
  const pages = Array.from({ length: count }, () => {
    const world = parseScene(scene).world, held = new Set<string>();
    return { net: join(url, 'bench', n, () => world, held), held };
  });
  while (!pages.every((p) => p.net.session())) await new Promise((ok) => setTimeout(ok, 5));
  let frames = 0, ms = 0;
  // Frames at 60 a second by the wall clock, as a browser's.
  await new Promise<void>((done) => {
    const stop = everyTick(() => {
      frames++;
      for (const p of pages) {
        if (random() < 0.05) {
          p.held.clear();
          for (const a of ACTIONS.slice(0, 4)) if (random() < 0.4) p.held.add(a);
        }
        const t = performance.now();
        p.net.step();
        ms += performance.now() - t;
      }
      if (frames >= seconds * 60) { stop(); done(); }
    }, 60);
  });
  const sum = (f: (s: NonNullable<ReturnType<typeof pages[0]['net']['session']>>) => number) => pages.reduce((a, p) => a + f(p.net.session()!), 0);
  const report: PeerReport = {
    frames: frames * count, ms, rollbacks: sum((s) => s.rollbacks), resimulated: sum((s) => s.resimulated), resyncs: sum((s) => s.resyncs),
    desync: sum((s) => (s.desync === null ? 0 : 1)), ticks: sum((s) => s.world.tick),
  };
  process.send!(report);
}

const quantile = (list: number[], q: number): number => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(q * list.length))] ?? 0;

/** The server's own work: Authority.step alone, every player changing three times a second. */
function alone(n: number, ticks: number): number {
  const server = new Authority(parseScene(arena(n)).world), random = dice(9), held = new Array<number>(n).fill(0);
  const start = performance.now();
  for (let t = 0; t < ticks; t++) {
    for (let p = 1; p <= n; p++) {
      if (random() < 0.05) held[p - 1] = Math.floor(random() * 16);
      server.receive(p, { t, k: held[p - 1] });
    }
    server.step();
  }
  return ((performance.now() - start) * 1000) / ticks;
}

async function serve(n: number, lag: number, seconds: number) {
  const meter: Meter = { in: 0, inBytes: 0, out: 0, outBytes: 0 };
  let server: Authority | undefined, timing = false;
  const times: number[] = [];
  const clock = (go: () => void, hz: number) => everyTick(() => {
    const t = performance.now();
    go();
    if (timing) times.push(performance.now() - t);
  }, hz);
  const at = await relay(0, '127.0.0.1', { authority: { scene: arena(n) }, meter, clock, started: (_, s) => { server = s; } });
  const procs = Math.min(3, n), self = fileURLToPath(import.meta.url), reports: PeerReport[] = [];
  const children = Array.from({ length: procs }, (_, i) => {
    const count = Math.floor(n / procs) + (i < n % procs ? 1 : 0);
    const child = fork(self, ['--peer', `ws://127.0.0.1:${at.port}/relay`, '--count', String(count), '--n', String(n), '--lag', String(lag), '--seconds', String(seconds + 1), '--seed', String(i + 1)], { stdio: 'ignore' });
    return new Promise<void>((ok) => child.on('message', (m) => { reports.push(m as PeerReport); ok(); }));
  });
  while (!server) await new Promise((ok) => setTimeout(ok, 5));
  // A second to warm up, then measure.
  await new Promise((ok) => setTimeout(ok, 1000));
  const from = { ...meter, tick: server.world.tick, late: server.late, at: performance.now() };
  timing = true;
  await new Promise((ok) => setTimeout(ok, seconds * 1000));
  timing = false;
  const ticks = server.world.tick - from.tick, wall = (performance.now() - from.at) / 1000;
  const result = {
    n, lag, ticks, hz: ticks / wall,
    mean: times.reduce((a, b) => a + b, 0) / times.length, p99: quantile(times, 0.99), max: Math.max(...times),
    outPerTick: (meter.outBytes - from.outBytes) / ticks, inPerTick: (meter.inBytes - from.inBytes) / ticks,
    downPerPeer: (meter.outBytes - from.outBytes) / n / wall, upPerPeer: (meter.inBytes - from.inBytes) / n / wall,
    late: (server.late - from.late) / (ticks * n),
  };
  await Promise.all(children);
  at.close();
  const total = (f: (r: PeerReport) => number) => reports.reduce((a, r) => a + f(r), 0);
  const peerSeconds = total((r) => r.frames) / 60;
  return {
    ...result, checked: server.checked, wrong: server.wrong, resyncs: total((r) => r.resyncs), desync: total((r) => r.desync),
    frameMs: total((r) => r.ms) / total((r) => r.frames), rollbacksPerSecond: total((r) => r.rollbacks) / peerSeconds, resimPerSecond: total((r) => r.resimulated) / peerSeconds,
    alone: alone(n, 3000),
  };
}

if (flag('--peer', '')) await peers();
else {
  const seconds = Number(flag('--seconds', '10'));
  console.log(`Node ${process.version}, ${cpus()[0].model}, ${cpus().length} threads; ${seconds} s measured after 1 s warm-up`);
  console.log('| players | lag each way | server ticks a second | server tick ms (mean / p99 / max) | Authority.step alone, µs | bytes out a tick (all players) | bytes in a tick | down / up a player, bytes/s | late inputs | hashes checked, differed | page ms a frame | rollbacks / ticks run again a second, a page |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const n of flag('--players', '16,64').split(',').map(Number)) {
    for (const lag of flag('--lag', '0,40').split(',').map(Number)) {
      const r = await serve(n, lag, seconds);
      const f = (x: number, d = 2) => x.toFixed(d);
      console.log(`| ${n} | ${lag} ms | ${f(r.hz, 1)} | ${f(r.mean, 3)} / ${f(r.p99, 3)} / ${f(r.max, 2)} | ${f(r.alone, 1)} | ${f(r.outPerTick, 0)} | ${f(r.inPerTick, 0)} | ${f(r.downPerPeer, 0)} / ${f(r.upPerPeer, 0)} | ${f(r.late * 100, 2)}% | ${r.checked}, ${r.wrong} | ${f(r.frameMs, 3)} | ${f(r.rollbacksPerSecond, 1)} / ${f(r.resimPerSecond, 0)} |`);
      if (r.resyncs || r.desync) console.log(`  (resyncs ${r.resyncs}, peers out of step ${r.desync})`);
    }
  }
}
