// A file's path is made from its URL by fileURLToPath. The URL's own `pathname` is not a path: it is /D:/a/... on Windows,
// and a folder named with a space or in Korean comes out percent-encoded, so nothing is found there.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('no script or test takes the pathname of its own URL for a path', () => {
  // Left as they are: a comparison being measured now, and a review kept as it was run.
  const left = /^bench\/physversus\/|^lab\/review-phys\//;
  const found = ['src', 'scripts', 'bench', 'lab', 'tests', 'backends'].flatMap((d) => readdirSync(join(ROOT, d), { recursive: true, encoding: 'utf8' })
    .map((f) => `${d}/${f.replaceAll('\\', '/')}`))
    .filter((f) => /\.(ts|mjs|cjs|js)$/.test(f) && !f.includes('node_modules/') && !left.test(f) && /import\.meta\.url\)\.pathname/.test(readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(found, []);
});
