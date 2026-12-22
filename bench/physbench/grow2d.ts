// A worker of the threaded box2d build that missed a growth of the shared memory (backends/box2d/kb/libc.c `kbCatchUp`).
//
// V8 tells the threads that hold a shared memory when another thread grows it. A thread that is just being handed the
// memory can miss that, and then keeps the old size until the next growth: memory.size says the old one, and in
// baseline code (Liftoff, what every function runs as until it is hot) an atomic load on the new pages traps "memory
// access out of bounds". Box2D's step workers start during a world's first step, at the end of which Box2D puts its
// step memory in a bigger block: the next step's first atomic load of it on such a worker killed the worker, and the
// step waited for good (physgate, Windows, kiln-box2d-t4/pyramid stuck in tick 2, 2026-12-21).
//
// The moment is well under a microsecond wide, so this looks for it. Every round has a new memory. A world is made, stepped
// and freed in it, so that a second one finds a freed block of every size it asks for; then the blocks of one size are
// taken, so that one more allocation of it grows the memory, and a live worker thread is handed the memory at that moment. When it
// missed the growth, and only then, the second world is made (one of its blocks is in the new pages) and the worker joins
// its steps. Prints how many such workers there were and how their worlds ended.
//
//   node --liftoff-only bench/physbench/grow2d.ts [--dir DIR] [--hits 20] [--seconds 40] [--size 18]
//
// --dir: a folder with kbox2d.wasm (default backends/box2d; kb/build.sh with KB_OUT makes others). --size N: only blocks of 2^N bytes (default: 2^10 to 2^18 in turn;
// this world's step memory is 2^18, and that is where the trap was). Exit 1 when a world hung
// (its worker died) or ended in another state than with no worker; 2 when no worker missed a growth in that time.
import { readFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { MessageChannel, Worker, isMainThread, receiveMessageOnPort, workerData } from 'node:worker_threads';

const argv = process.argv.slice(2), opt = (k: string, def: string): string => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1]! : def; };
const PAGE = 65536, STACK = 1 << 20;
// What the two threads tell each other: the round begun; the worker's answer (1: size right, 2: size old); the pages the
// memory has; the round whose growth is done; the round whose second world waits for the worker (-round: another round).
// A round's memory (16 MB written to, more after its growths) is freed when neither thread holds it. Left to themselves the two let
// some 400 pile up, 6 to 7 GB, which a Windows runner refused ("could not allocate memory"): both collect every other round.
setFlagsFromString('--expose-gc');
const collect = runInNewContext('gc') as () => void, EVERY = 2;
const ROUND = 0, SAID = 1, PAGES = 2, GROWN = 3, JOIN = 4;

if (!isMainThread) {
  const { module, flags: f, port } = workerData as { module: WebAssembly.Module; flags: Int32Array; port: Parameters<typeof receiveMessageOnPort>[0] };
  Atomics.store(f, SAID, 1); Atomics.notify(f, SAID);
  for (let round = 1; ; round++) {
    if (round % EVERY === 0) collect();
    while (Atomics.load(f, ROUND) !== round);
    // Taking the message is what hands over the memory.
    const { memory, stack } = receiveMessageOnPort(port)!.message as { memory: WebAssembly.Memory; stack: number };
    const x = new WebAssembly.Instance(module, { env: { memory, now: () => performance.now() } }).exports as any;
    while (Atomics.load(f, GROWN) !== round);
    const old = (): boolean => memory.buffer.byteLength / PAGE < f[PAGES]!;
    const missed = old();
    Atomics.store(f, SAID, missed ? 2 : 1); Atomics.notify(f, SAID);
    if (!missed) continue;
    // The second world may have needed more memory: a later growth tells this thread the size after all.
    while (Atomics.load(f, JOIN) !== round);
    const still = old();
    Atomics.store(f, SAID, still ? 2 : 1); Atomics.notify(f, SAID);
    if (!still) continue;
    x.__stack_pointer.value = stack;
    try { x.kb_worker(); } catch (e) { writeSync(2, `the worker stopped: ${(e as Error).stack?.split('\n').slice(0, 2).join(' ')}\n`); }
    break;
  }
} else {
  const SELF = fileURLToPath(import.meta.url), dir = resolve(opt('--dir', join(SELF, '../../../backends/box2d')));
  const module = new WebAssembly.Module(readFileSync(join(dir, 'kbox2d.wasm')));
  const SIDE = 12, STEPS = 60, now = (): number => performance.now();
  type World = { world: number; block: number };
  /** A world of overlapping boxes, stepped twice. */
  const make = (x: any, memory: WebAssembly.Memory): World => {
    const world = x.kb_world_create(0, 10, 1), block = x.kb_block_create(64), S = x.kb_scratch() >> 3;
    const add = (type: number, px: number, py: number, hx: number): void => {
      x.kb_body_create(world, type, px, py, 1, 0, 0, 0, 0, 0, 0, 0, 0);
      const h = new Float64Array(memory.buffer), i = h[S]!, wg = (h[S + 1]! | (h[S + 2]! << 16)) >>> 0;
      x.kb_shape_box(i, wg, hx, 0.5, 1, 0.5, 0);
      if (type === 2) x.kb_block_add(block, i, wg);
    };
    add(0, 0, 0.5, 200);
    for (let i = 0; i < SIDE * SIDE; i++) add(2, (i % SIDE) * 0.9, -0.45 - Math.floor(i / SIDE) * 0.9, 0.5);
    for (let s = 0; s < 2; s++) x.kb_world_step(world, 1 / 60, 4);
    return { world, block };
  };
  const free = (x: any, w: World): void => { x.kb_block_destroy(w.block); x.kb_world_destroy(w.world); };
  const rest = (x: any, memory: WebAssembly.Memory, w: World): string => {
    for (let s = 2; s < STEPS; s++) x.kb_world_step(w.world, 1 / 60, 4);
    x.kb_block_update(w.block);
    let h = 0x811c9dc5;
    for (const b of new Uint8Array(memory.buffer, x.kb_block_data(w.block), x.kb_block_count(w.block) * 32)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    return h.toString(16);
  };
  const open = (): { x: any; memory: WebAssembly.Memory } => {
    const memory = new WebAssembly.Memory({ initial: 256, maximum: 32768, shared: true });
    const x = new WebAssembly.Instance(module, { env: { memory, now } }).exports as any;
    x.kb_set_threads(2);
    return { x, memory };
  };
  // The stepping thread cannot be told that it waits for a dead worker: another thread watches it and ends the process.
  const beat = new Int32Array(new SharedArrayBuffer(4)), tally = new Int32Array(new SharedArrayBuffer(16));
  new Worker(`const{workerData:{beat,tally}}=require('node:worker_threads');let had=0;setInterval(()=>{const b=Atomics.load(beat,0);if(b&&b===had){require('node:fs').writeSync(1,\`${dir}: HUNG after \${tally[0]} rounds: \${tally[1]} workers missed a growth and joined a world, \${tally[2]} of the worlds ended well (blocks of 2^\${tally[3]} bytes)\\n\`);process.kill(process.pid,'SIGKILL')}had=b},2000)`, { eval: true, workerData: { beat, tally } }).unref();

  const one = open(), want = rest(one.x, one.memory, make(one.x, one.memory));
  const only = Number(opt('--size', '0')), hits = Number(opt('--hits', '20')), until = now() + 1000 * Number(opt('--seconds', '40'));
  const start = (): { f: Int32Array; port: MessageChannel['port1']; w: Worker; round: number } => {
    const f = new Int32Array(new SharedArrayBuffer(32)), { port1, port2 } = new MessageChannel();
    const w = new Worker(SELF, { workerData: { module, flags: f, port: port2 }, transferList: [port2] });
    Atomics.wait(f, SAID, 0);
    f[SAID] = 0;
    return { f, port: port1, w, round: 0 };
  };
  const said = (f: Int32Array): boolean => { Atomics.wait(f, SAID, 0); return Atomics.exchange(f, SAID, 0) === 2; };
  let t = start(), rounds = 0, missed = 0, joined = 0, ok = 0, bad = 0;
  while (joined < hits && now() < until) {
    if (rounds % EVERY === 0) collect();
    const { x, memory } = open(), { f } = t, stack = x.kb_alloc(STACK) + STACK;
    // The start of the heap filled, then a world's worth of freed blocks.
    while (x.kb_alloc(PAGE - 32) < 254 * PAGE);
    free(x, make(x, memory));
    // The freed blocks of one size taken, until the next one of it is new pages.
    const size = only || 10 + (rounds % 9), bytes = 2 ** size - 32, freed: number[] = [];
    let top = memory.buffer.byteLength;
    for (let p = x.kb_alloc(bytes); memory.buffer.byteLength === top; p = x.kb_alloc(bytes)) freed.push(p);
    t.port.postMessage({ memory, stack });
    top = memory.buffer.byteLength;
    Atomics.store(f, ROUND, ++t.round);
    for (const end = now() + Math.random() * 0.06; now() < end;);
    let p = 0;
    // (Small sizes: a few allocations until one grows the memory.)
    for (let n = 0; n < 2 * PAGE / bytes + 2 && p + bytes < top; n++) p = x.kb_alloc(bytes);
    f[PAGES] = memory.buffer.byteLength / PAGE;
    // Given back with the new one somewhere among them: the second world gets it at that turn.
    const turn = Math.floor(Math.random() * Math.min(8, freed.length + 1));
    for (let i = freed.length - 1; i >= 0; i--) { if (i === turn - 1) x.kb_free(p); x.kb_free(freed[i]); }
    if (!turn || !freed.length) x.kb_free(p);
    Atomics.store(f, GROWN, t.round);
    tally[0] = ++rounds;
    if (!said(f)) continue;
    missed++;
    const w = make(x, memory);
    Atomics.store(f, JOIN, t.round);
    if (!said(f)) continue;
    tally[1] = ++joined; tally[3] = size;
    Atomics.store(beat, 0, rounds);
    const got = rest(x, memory, w);
    Atomics.store(beat, 0, 0);
    if (got === want) tally[2] = ++ok; else { bad++; writeSync(2, `state ${got}, with no worker ${want}\n`); }
    await t.w.terminate();
    t = start();
  }
  console.log(`${dir}: ${rounds} rounds: ${missed} workers missed a growth, ${joined} of them joined a world, ${ok} of the worlds ended well, state ${want}`);
  process.exit(bad ? 1 : joined ? 0 : 2);
}
