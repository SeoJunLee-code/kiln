// The threaded build in Node: a worker that throws (a wasm trap in a task) never finishes the task it took, so the
// stepping thread waits on it for good and never reaches the event loop that would report the error. Say it at once.
if (ENVIRONMENT_IS_NODE && ENVIRONMENT_IS_PTHREAD) {
  process.on('uncaughtExceptionMonitor', (e) => process.getBuiltinModule('fs').writeSync(2, `kiln: a box3d worker stopped: ${e?.stack ?? e}\n`));
}
