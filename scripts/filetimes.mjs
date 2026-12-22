// A reporter for `node --test`: one JSON line a test file, how long it took ({"file","ms"}), beside the
// usual one. scripts/testparts.ts --times makes tests/times.json from them.
import { relative } from 'node:path';

export default async function* (events) {
  for await (const e of events) {
    if (e.type === 'test:summary' && e.data.file) yield JSON.stringify({ file: relative(process.cwd(), e.data.file).replaceAll('\\', '/'), ms: Math.round(e.data.duration_ms) }) + '\n';
  }
}
