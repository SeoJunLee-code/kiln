// The two proving inputs, away from the page's own thread.
import { prove } from './make.ts';
import type { Table } from './table.ts';
self.onmessage = (e: MessageEvent<{ table: Table }>) => { const r = prove(e.data.table); (self as unknown as Worker).postMessage({ text: e.data.table.text, game: r.game, proof: r.proof }); };
