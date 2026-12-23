// The games of the finish exam, locked: this repository is public, and who builds Kiln must not see what the exam asks (docs/FINISH-2026-12-23.ko.md, 5).
// One encrypted file, and the SHA-256 of what is in it, written before a run: anyone can check afterwards that the games were these.
// What the runs leave is locked the same way before it becomes an artifact, for those are public too.
//   node bench/finish/pack.ts key FILE                          a new key into FILE, for its owner alone; it is not printed
//   KILN_FINISH_KEY=HEX node bench/finish/pack.ts lock DIR FILE    FILE and FILE.sha256
//   KILN_FINISH_KEY=HEX node bench/finish/pack.ts open FILE DIR [--only requests]   checked against FILE.sha256 when that is there
// AES-256-GCM over gzip. A random salt keeps the hash from confirming a guess, and the padding hides the size to 256 KiB.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const BLOCK = 256 * 1024;
export type Files = Record<string, { text: Buffer; /** A program: its executable bit is kept. */ runs: boolean }>;
export const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const keyOf = (hex: string | undefined): Buffer => { const k = Buffer.from(hex?.trim() ?? '', 'hex'); if (k.length !== 32) throw new Error('E K002 the key is 64 hex digits (KILN_FINISH_KEY)'); return k; };

export function lock(files: Files, key: Buffer): { locked: Buffer; sha256: string } {
  const plain = Buffer.from(JSON.stringify({ salt: randomBytes(32).toString('hex'), files: Object.fromEntries(Object.keys(files).sort().map((f) => [f, [files[f].text.toString('base64'), files[f].runs ? 1 : 0]])) }));
  const zip = gzipSync(plain), size = Buffer.alloc(4); size.writeUInt32BE(zip.length);
  const body = Buffer.concat([size, zip, randomBytes((BLOCK - (zip.length + 4) % BLOCK) % BLOCK)]), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), out = Buffer.concat([c.update(body), c.final()]);
  return { locked: Buffer.concat([iv, c.getAuthTag(), out]), sha256: sha(plain) };
}
export function open(locked: Buffer, key: Buffer, sha256?: string): Files {
  const d = createDecipheriv('aes-256-gcm', key, locked.subarray(0, 12)); d.setAuthTag(locked.subarray(12, 28));
  let body: Buffer;
  try { body = Buffer.concat([d.update(locked.subarray(28)), d.final()]); } catch { throw new Error('E K005 the key does not open this file'); }
  const plain = gunzipSync(body.subarray(4, 4 + body.readUInt32BE(0)));
  if (sha256 !== undefined && sha(plain) !== sha256) throw new Error('E K005 what is inside is not what was locked: the SHA-256 differs');
  return Object.fromEntries(Object.entries((JSON.parse(plain.toString('utf8')) as { files: Record<string, [string, number]> }).files).map(([f, [b, x]]) => [f, { text: Buffer.from(b, 'base64'), runs: !!x }]));
}
export function readAll(dir: string): Files {
  const out: Files = {}, walk = (d: string): void => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.name === '.godot') continue; if (f.isDirectory()) walk(p); else if (f.isFile()) out[relative(dir, p).split(sep).join('/')] = { text: readFileSync(p), runs: !!(statSync(p).mode & 0o100) }; } };
  walk(dir);
  return out;
}
export function writeAll(files: Files, dir: string): void {
  const root = resolve(dir);
  for (const [f, { text, runs }] of Object.entries(files)) {
    const at = resolve(root, f);
    if (!at.startsWith(root + sep)) throw new Error(`E K002 a path outside the folder: ${f}`);
    mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); if (runs) chmodSync(at, 0o755);
  }
}
/** What a checker imports, wherever the games were opened. */
export function shims(dir: string): void { for (const f of ['stage.ts', 'look.ts']) writeFileSync(join(dir, f), `export * from ${JSON.stringify(new URL(`../versus3/${f}`, import.meta.url).href)};\n`); }

function main(argv: string[]): number {
  const i = argv.indexOf('--only'), only = i < 0 ? undefined : argv.splice(i, 2)[1], [cmd, from, to] = argv;
  if (cmd === 'key' && from) { writeFileSync(from, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600, flag: 'wx' }); console.log(`ok a new key in ${from}`); return 0; }
  if (cmd === 'lock' && from && to) {
    const files = readAll(from), l = lock(files, keyOf(process.env.KILN_FINISH_KEY));
    writeFileSync(to, l.locked); writeFileSync(`${to}.sha256`, `${l.sha256}  what is in ${basename(to)}\n`);
    console.log(`ok ${Object.keys(files).length} files, ${l.sha256}`); return 0;
  }
  if (cmd === 'open' && from && to) {
    const said = `${from}.sha256`, all = open(readFileSync(from), keyOf(process.env.KILN_FINISH_KEY), existsSync(said) ? readFileSync(said, 'utf8').split(/\s/)[0] : undefined);
    // The machine that builds gets the requests and nothing of the checks.
    const files = Object.fromEntries(Object.entries(all).filter(([f]) => !only || f.startsWith(`${only}/`) || f === 'games.json'));
    mkdirSync(to, { recursive: true }); writeAll(files, to); if (!only) shims(to);
    console.log(`ok ${Object.keys(files).length} files`); return 0;
  }
  console.log('node bench/finish/pack.ts key FILE | lock DIR FILE | open FILE DIR [--only requests]');
  return 2;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.log((e as Error).message); process.exitCode = 1; }
