// Memory growth stress of the threaded box3d build (backends/box3d/k3/mem.c, the 3D twin of #326): worlds of
// overlapping boxes stepped on 4 threads with no free memory left in the heap and the module's JS glue patched (in a
// temporary folder; the wasm bytes are the build's own) to grow by exactly what is asked, so that a run grows the
// shared memory thousands of times, some from the worker threads in the middle of a step, until it is 1.9 GB.
//
//   node bench/physbench/grow3d.ts [--dir DIR] [--runs 24] [--par 3] [--threads 4] [--stall 15] [--flags --liftoff-only]
//
// A run is hung when it says nothing (no growth, no world finished) for --stall seconds, however slow the machine is.
// --dir: a folder with kbox3d.mjs and kbox3d.wasm (default backends/box3d; k3/build.sh with K3_OUT makes others).
// Prints how the runs ended and how often the memory grew; exit 1 unless every run ended well, all with one hash.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url), argv = process.argv.slice(2);
const opt = (k: string, def: string): string => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1]! : def; };

/** The glue with growth by exactly the bytes asked for, a line on stderr for each growth, and a worker's error on stderr at once. */
function patched(src: string): string {
  const edits: [string, string][] = [
    ['oldSize*(1+.2/cutDown)', 'oldSize'],
    ['_emscripten_resize_heap=requestedSize=>{', '_emscripten_resize_heap=requestedSize=>{const ok=growBy(requestedSize);process.getBuiltinModule("fs").writeSync(2,`grow ${ENVIRONMENT_IS_PTHREAD?"worker":"main"} ${ok}\\n`);return ok};var growBy=requestedSize=>{'],
    ['__emscripten_thread_crashed()', '(process.getBuiltinModule("fs").writeSync(2,`worker: ${ex.stack}\n`),__emscripten_thread_crashed())'],
  ];
  for (const [a, b] of edits) { if (!src.includes(a)) throw new Error(`grow3d: the glue has no "${a}" (another Emscripten version?)`); src = src.replace(a, b); }
  return src;
}

async function child(dir: string, threads: number): Promise<void> {
  const M: any = await (await import(pathToFileURL(join(dir, 'kbox3d.mjs')).href)).default({ k3Threads: threads - 1 });
  M._k3_threads(threads);
  const SIDE = 8, STEPS = 3, LIMIT = 1.9 * 2 ** 30;
  /** Takes the free memory, big blocks first, until a block of each size had to come from new memory. */
  const drain = (): void => {
    let top = M.HEAPU8.length;
    for (let n = 1 << 22; n >= 64; n >>= 2) for (;;) {
      const p = M._malloc(n);
      if (!p || p + n + 65536 > top || M.HEAPU8.length > top) { top = M.HEAPU8.length; break; }
    }
  };
  let worlds = 0, first = -1;
  while (M.HEAPU8.length < LIMIT) {
    const w = M._k3_world_create(0, -10, 0, 1), boxes: number[] = [];
    M._k3_world_workers(w, threads);
    M._k3_shape_box(M._k3_body_create(w, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0), 50, 1, 50, 1, 0.5, 0);
    for (let i = 0; i < SIDE ** 3; i++) {
      const b = M._k3_body_create(w, 2, (i % SIDE) * 0.9, 0.45 + (Math.floor(i / SIDE) % SIDE) * 0.9, Math.floor(i / SIDE / SIDE) * 0.9, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      M._k3_shape_box(b, 0.5, 0.5, 0.5, 1, 0.5, 0);
      boxes.push(b);
    }
    drain();
    for (let s = 0; s < STEPS; s++) M._k3_world_step(w, 1 / 60, 4);
    const at = M._k3_scratch() >> 3, bits = new Uint32Array(new Float64Array(13).buffer);
    let h = 0x811c9dc5;
    for (const b of boxes) {
      M._k3_body_state(b);
      new Float64Array(bits.buffer).set(M.HEAPF64.subarray(at, at + 13));
      for (const x of bits) h = Math.imul(h ^ x, 0x01000193) >>> 0;
    }
    if (first < 0) first = h;
    if (h !== first) { writeSync(2, `world ${worlds}: hash ${h.toString(16)}, the first world's is ${first.toString(16)}\n`); process.exit(3); }
    M._k3_world_destroy(w);
    writeSync(2, `world ${++worlds}\n`);
  }
  process.stdout.write(`${first.toString(16)} ${worlds}\n`);
  process.exit(0);
}

async function parent(): Promise<void> {
  const from = resolve(opt('--dir', join(SELF, '../../../backends/box3d'))), dir = mkdtempSync(join(tmpdir(), 'kiln-grow3d-'));
  const runs = Number(opt('--runs', '24')), stall = Number(opt('--stall', '15')) * 1000, flags = opt('--flags', '').split(' ').filter(Boolean);
  writeFileSync(join(dir, 'kbox3d.mjs'), patched(readFileSync(join(from, 'kbox3d.mjs'), 'utf8')));
  copyFileSync(join(from, 'kbox3d.wasm'), join(dir, 'kbox3d.wasm'));
  const ends = new Map<string, number>(), hashes = new Set<string>();
  let left = runs, worlds = 0, main = 0, worker = 0, bad = 0, sample = '';
  const one = (): Promise<void> => new Promise((done) => {
    const c = spawn(process.execPath, [...flags, SELF, '--child', dir, opt('--threads', '4')], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', hung = false;
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; timer.refresh(); });
    const timer = setTimeout(() => { hung = true; c.kill('SIGKILL'); }, stall);
    c.on('close', (code) => {
      clearTimeout(timer);
      const why = /RuntimeError: .*/.exec(err)?.[0] ?? '';
      const end = hung ? `hung${why && ` (a worker died: ${why})`}` : code === 0 ? 'ok' : `exit ${code} ${why}`;
      ends.set(end, (ends.get(end) ?? 0) + 1);
      main += err.match(/^grow main true$/gm)?.length ?? 0;
      worker += err.match(/^grow worker true$/gm)?.length ?? 0;
      if (end === 'ok') { const [h, n] = out.trim().split(' '); hashes.add(h!); worlds += Number(n); }
      else { bad++; sample ||= err.replace(/^(grow|world \d+$).*\n/gm, '').slice(-1500); }
      done();
    });
  });
  await Promise.all(Array.from({ length: Number(opt('--par', '3')) }, async () => { while (left-- > 0) await one(); }));
  rmSync(dir, { recursive: true, force: true });
  process.stdout.write(`${from}: runs=${runs} ${[...ends].map(([k, n]) => `${k}: ${n}`).join(', ')}\nworlds=${worlds} hashes=${[...hashes].join(',')} memory grown by the stepping thread ${main} times, by a worker ${worker} times\n`);
  if (sample) process.stdout.write(`the first failure's stderr:\n${sample}\n`);
  process.exit(bad || hashes.size !== 1 ? 1 : 0);
}

if (argv[0] === '--child') await child(argv[1]!, Number(argv[2])); else await parent();
