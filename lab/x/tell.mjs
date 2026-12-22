// In every Node of the run (NODE_OPTIONS --import): what keeps it alive, every 20 s, into a file of its own. The timer keeps nothing alive.
import { writeFileSync } from 'node:fs';
const at = `${process.env.TELL_DIR}/${process.pid}.txt`, began = Date.now();
setInterval(() => {
  const h = process._getActiveHandles().map((x) => `${x.constructor.name}${x.pid ? ` pid=${x.pid} exit=${x.exitCode} ${String(x.spawnargs?.slice(0, 3)).slice(0, 160)}` : ''}${x.remotePort ? ` to ${x.remotePort}` : ''}${x.listening ? ' listening' : ''}`);
  try { writeFileSync(at, `${Math.round((Date.now() - began) / 1000)} s ${process.argv.slice(1).join(' ').slice(0, 200)}\n  resources: ${process.getActiveResourcesInfo().join(' ')}\n  handles: ${h.join(' | ')}\n`); } catch { /* no matter */ }
}, 20000).unref();
