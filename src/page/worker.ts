// One thread of src/page/go.ts: it judges a game, or tries a share of the slips in it.
import { parentPort, workerData } from 'node:worker_threads';
import type { Backend } from '../physics.ts';
import { judge, missed, stateAfter } from './judge.ts';
import type { Judged } from './judge.ts';

const { backend: name } = workerData as { backend: string };
const backend = name ? ((await import(`../../backends/${name}/index${import.meta.url.slice(import.meta.url.lastIndexOf('.'))}`)) as { default: Backend }).default : undefined;
export type Ask = { kind: 'judge'; src: string; ms: number } | { kind: 'missed'; src: string; judged: Judged; part: number; parts: number; ms: number } | { kind: 'state'; src: string; seed: number; steps: number; keys: [string, number, number][] };
parentPort!.on('message', (a: Ask) => {
  try {
    if (a.kind === 'judge') parentPort!.postMessage(judge(a.src, backend, a.ms));
    else if (a.kind === 'missed') parentPort!.postMessage(missed(a.src, backend, a.judged, a.part, a.parts, a.ms));
    else parentPort!.postMessage(stateAfter(a.src, backend, a.seed, a.steps, a.keys));
  } catch (e) { parentPort!.postMessage({ error: `${(e as Error).message}` }); }
});
parentPort!.postMessage('ready');
