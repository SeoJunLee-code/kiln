// The asset report (docs/FORGE-PLAN-2026-12-20.ko.md, "12월 흡수"): `kiln check` of every 3D part
// committed under examples/, as one JSON for the evidence record (`scripts/evidence.ts --assets`).
//   node scripts/assetreport.ts [DIR ...]   (default: examples)
// Each part: its K codes, triangles, bytes once drawn, the collider check proposes, and a digest of
// what check printed of it. The digest is the same on every OS, and CI compares it across them.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMesh } from '../src/meshcheck.ts';
import { assetEntry } from '../src/evidence.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['examples'];
const found: string[] = [];
const walk = (d: string): void => {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== 'node_modules') walk(p); }
    else if (/\.(glb|gltf)$/i.test(n)) found.push(p);
  }
};
for (const d of dirs) walk(join(root, d));
const files: Record<string, ReturnType<typeof assetEntry>> = {};
let validator: string | null = null;
for (const p of found.sort()) {
  const name = relative(root, p).split('\\').join('/');
  const m = await checkMesh(new Uint8Array(readFileSync(p)), name.split('/').pop()!, async (uri) => new Uint8Array(readFileSync(join(dirname(p), uri))));
  validator = m.validator ?? null;
  files[name] = assetEntry(m);
}
process.stdout.write(JSON.stringify({ kilnAssets: 1, validator, files }, null, 1) + '\n');
