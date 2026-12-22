import { parentPort } from 'node:worker_threads';
import { folder } from './folder.ts';
parentPort!.on('message', async (j: { dir: string }) => {
  try { parentPort!.postMessage(await folder(j.dir)); } catch (e) { parentPort!.postMessage({ signals: [`threw ${(e as Error).message.split('\n')[0]}`], ms: {} }); }
});
