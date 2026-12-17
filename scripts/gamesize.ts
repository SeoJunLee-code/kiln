// What each Standard game ships: its engine parts and bytes, built alone (only the files it names), so a part one
// game uses is not counted against another. The examples folder built whole (tests/edition.test.ts, the Standard
// budget) carries every part any example uses; a real game carries only its own.
//
//   node scripts/gamesize.ts          a table: game, parts, engine bytes, gzip
//   node scripts/gamesize.ts --json   the same as JSON (tests/gamesize.test.ts reads it through `sizes`)
import { copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, sidecars } from '../src/build.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** The Standard examples (tests/edition.test.ts `STANDARD`) and the Standard proof game. */
export const GAMES = ['avenue3d', 'boulders3d', 'crane3d', 'depot3d', 'diamond3d', 'fence3d', 'gallery3d', 'glow3d', 'lamps3d', 'lanterns3d', 'mill3d', 'nook3d', 'orchard3d', 'orrery3d', 'quarry3d', 'reach3d', 'rig3d', 'roll3d', 'tumble3d'];

/** The example files a scene needs: those it names, and what the scenes and scripts it names name in turn. */
export function needs(scene: string): string[] {
  const files = readdirSync(join(ROOT, 'examples')).filter((f) => !f.startsWith('.'));
  const seen = new Set([scene]), todo = [scene];
  while (todo.length) {
    const text = readFileSync(join(ROOT, 'examples', todo.pop()!), 'utf8');
    for (const f of files) {
      if (seen.has(f) || !new RegExp(`(^|[\\s='"/(,])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s'"),])`, 'm').test(text)) continue;
      seen.add(f);
      if (/\.(kiln|ts)$/.test(f)) todo.push(f);
      // A .gltf's buffers and images beside it.
      if (/\.(gltf|glb)$/i.test(f)) for (const s of sidecars(readFileSync(join(ROOT, 'examples', f))).files) if (!s.includes('/') && existsSync(join(ROOT, 'examples', s))) seen.add(s);
    }
  }
  return [...seen];
}

export interface Size { game: string; parts: string[]; bytes: number; gzip: number }

const measure = (game: string, dir: string, scene: string): Size => {
  const out = mkdtempSync(join(tmpdir(), 'kiln-size-out-'));
  try {
    const b = build(join(dir, scene), out);
    return { game, parts: b.parts, bytes: b.engineBytes, gzip: b.engineGzip };
  } finally { rmSync(out, { recursive: true, force: true }); }
};

/** Every Standard game built alone, the Standard proof game (proof/standard/game), and the test game of each optional part (tests/parts/NAME, as `parts/NAME`). */
export function sizes(): Size[] {
  const rows = GAMES.map((g) => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-size-'));
    try {
      for (const f of needs(`${g}.kiln`)) copyFileSync(join(ROOT, 'examples', f), join(dir, f));
      return measure(g, dir, `${g}.kiln`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  const proof = join(ROOT, 'proof/standard/game');
  if (existsSync(proof)) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-size-'));
    try {
      cpSync(proof, dir, { recursive: true });
      const scene = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort()[0];
      if (scene) rows.push(measure('proof/standard', dir, scene));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const parts = join(ROOT, 'tests/parts');
  for (const name of existsSync(parts) ? readdirSync(parts).sort() : []) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-size-'));
    try {
      cpSync(join(parts, name), dir, { recursive: true });
      rows.push(measure(`parts/${name}`, dir, `${name}.kiln`));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return rows;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rows = sizes();
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else {
    console.log('| Game | Parts | Engine bytes | gzip |\n|---|---|---:|---:|');
    for (const r of rows) console.log(`| ${r.game} | ${r.parts.join(', ') || '(none)'} | ${r.bytes.toLocaleString('en')} | ${r.gzip.toLocaleString('en')} |`);
  }
}
