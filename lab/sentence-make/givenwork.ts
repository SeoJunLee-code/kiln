// Proves a game with given rules in a thread of its own: a script that never ends is ended with it.
// The thread is locked (lock.ts) before the script is even loaded: a name put together from pieces
// finds nothing there. What given.ts refuses by its words is only the first look.
import { stripTypeScriptTypes } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { lock } from './lock.ts';
import { parts, prove } from './make.ts';
import type { Table } from './table.ts';

const d = workerData as { table: Table; code?: string; win?: string; lose?: string }, port = parentPort!;
try {
  const url = d.code === undefined ? undefined : `data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(d.code))}`;
  if (url) lock();
  const more = url ? [(await import(url)) as { default: unknown }] : [];
  port.postMessage(prove(d.table, 1, url ? 2 : 6, [parts, ...more], { win: d.win, lose: d.lose }));
} catch (e) { port.postMessage({ error: String((e as Error)?.message ?? e).split('\n').slice(0, 3).join(' ') }); }
