// One worker thread of the box2d backend: another instance of kbox2d.wasm on the same shared memory, with
// its own stack, running Box2D's tasks (backends/box2d/kb/tasks.c `kb_worker`, which never returns).
// Node starts it with worker_threads (workerData); a page with a module Worker and one message.
interface Start { module: WebAssembly.Module; memory: WebAssembly.Memory; stack: number }

async function start({ module, memory, stack }: Start): Promise<void> {
  const inst = await WebAssembly.instantiate(module, { env: { memory, now: () => performance.now() } });
  const x = inst.exports as unknown as { __stack_pointer: WebAssembly.Global; kb_worker(): void };
  x.__stack_pointer.value = stack;
  // A page counts its workers that are up (backends/box2d/index.ts `READY`).
  if (!isNode) (globalThis as unknown as { postMessage(m: unknown): void }).postMessage('ready');
  x.kb_worker();
}

const isNode = typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';
if (isNode) {
  const { workerData } = await import('node:worker_threads');
  // A worker that throws (a wasm trap in a task) never finishes the task it took, so the stepping thread waits on
  // it for good and never reaches the event loop that would report the error: write it to stderr at once.
  await start(workerData as Start).catch(async (e: Error) => {
    (await import('node:fs')).writeSync(2, `kiln: a box2d worker stopped: ${e?.stack ?? e}\n`);
    throw e;
  });
} else {
  (globalThis as unknown as { onmessage: (e: MessageEvent<Start>) => void }).onmessage = (e) => void start(e.data);
}
