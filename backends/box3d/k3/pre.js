// The threaded build in Node: a worker that throws (a wasm trap in a task) never finishes the task it took, so the
// stepping thread waits on it for good and never reaches the event loop that would report the error. Say it at once.
if (ENVIRONMENT_IS_NODE && ENVIRONMENT_IS_PTHREAD) {
  process.on('uncaughtExceptionMonitor', (e) => process.getBuiltinModule('fs').writeSync(2, `kiln: a box3d worker stopped: ${e?.stack ?? e}\n`));
}
// A page that is not cross-origin isolated runs this build on one thread with a memory of its own (backends/box3d/index.ts
// `alone`). Emscripten's mail between threads then has nobody to write to, and waiting for it throws on such a memory.
var Atomics = Module['k3Alone'] ? Object.create(globalThis.Atomics, { waitAsync: { value: undefined } }) : globalThis.Atomics;
// How a page starts a worker of the pool (backends/box3d/index.ts `PageWorker`): one that cannot start must not stop the page.
var Worker = Module['k3Worker'] ?? globalThis.Worker;
