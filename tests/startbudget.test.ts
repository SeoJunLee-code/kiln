// What a proof game holds in memory once it is loaded, and what it asks for before its first frame, inside a
// limit per edition. The time to that frame is the machine's (proof/lite/START.md, reference PC) and is not
// held here. Measured as bench/start.ts measures it: the built game, a new browser with an empty profile.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { start } from '../bench/start.ts';
import { build } from '../src/build.ts';
import { findChrome } from '../src/chrome.ts';
import { GPU_SWITCHES } from '../src/look.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const noChrome = findChrome() ? false : 'no Chrome or Edge on this machine';
const noRapier = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

// Bytes after a forced collection: JavaScript objects, and beside them typed arrays and WebAssembly memories.
// Measured 2026-12-22 (Chromium on Linux), each start within 3% of the others: Lite level 3, the largest level,
// 1.38 to 1.42 MB and 0.09 MB, 13 files; Standard level 2, the one with rigid bodies, 7.4 to 8.2 MB and 5.3 to
// 5.8 MB (the higher ones with a GPU), 28 files; the same day, with its WebAssembly as a file and not as text, 3.4 and
// 1.6 MB (software GPU). The limits leave about a quarter for other browsers and systems.
const GAMES = [
  { edition: 'Lite', scene: 'proof/lite/game/level3.kiln', args: ['--disable-gpu'], memory: 1_900_000, files: 14, skip: noChrome },
  { edition: 'Standard', scene: 'proof/standard/game/level2.kiln', args: GPU_SWITCHES, memory: 17_500_000, files: 30, skip: noChrome || noRapier },
];

for (const g of GAMES) {
  test(`start budget (${g.edition}): memory after loading and files fetched for ${g.scene}`, { skip: g.skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-start-'));
    try {
      build(root(g.scene), dir);
      const s = await start(dir, [...g.args]);
      assert.ok(s.heap > 500_000, `a heap of ${s.heap} bytes: the page was not there to measure`);
      assert.ok(s.heap + s.buffers <= g.memory, `memory after loading: ${s.heap} + ${s.buffers} bytes, at most ${g.memory}`);
      assert.ok(s.requests <= g.files, `files fetched: ${s.requests}, at most ${g.files}`);
    } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  });
}
