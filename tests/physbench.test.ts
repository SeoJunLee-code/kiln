// bench/physbench/kiln.ts, the physics benchmark's Kiln side: its own check that a scene ends alike each time.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// It starts itself again: by a URL's path (/D:/a/...) until 2026-12-22, which Windows does not find.
test('physbench: --check-det plays a scene in two new processes and twice in its own, to one hash', { timeout: 60000 }, () => {
  const bench = fileURLToPath(new URL('../bench/physbench/kiln.ts', import.meta.url));
  const r = spawnSync(process.execPath, [bench, '--scene', 'small', '--steps', '20', '--warm', '1', '--check-det'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { determinism: d, hash, kilnHash } = JSON.parse(r.stdout.trim().split('\n').at(-1)!);
  assert.equal(d.identical, true);
  assert.deepEqual([d.sameProcessFresh, d.childProcesses], Array(2).fill({ hash: [hash, hash], kilnHash: [kilnHash, kilnHash] }));
});
