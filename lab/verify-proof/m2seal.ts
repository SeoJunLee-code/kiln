// What of an M2 run may be seen by anybody (a public branch, an Actions log or artifact), and what may not until the
// games have been counted: which arm a game is from. The finished games go out under names that say nothing, with one
// time on every file; all that names an arm, or lets it be worked out, is sealed to a key whose other half only the one
// who runs it has.
//   node lab/verify-proof/m2seal.ts keys DIR             makes public.txt (one line, for --seal-to) and private.pem (keep it, never commit it)
//   node lab/verify-proof/m2seal.ts open sealed.json private.pem DIR
import { constants, createCipheriv, createDecipheriv, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };
const walk = (dir: string): string[] => readdirSync(dir).sort().flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
const publicKey = (line: string): ReturnType<typeof createPublicKey> => createPublicKey({ key: Buffer.from(line.trim(), 'base64'), format: 'der', type: 'spki' });

export function keys(): { pub: string; pem: string } {
  const k = generateKeyPairSync('rsa', { modulusLength: 3072 });
  return { pub: k.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), pem: k.privateKey.export({ format: 'pem', type: 'pkcs8' }) as string };
}
/** Throws when the line is no key: asked before any money is spent. */
export const usable = (line: string): void => void publicEncrypt({ key: publicKey(line), ...OAEP }, randomBytes(32));

/** `work`: all a run wrote. `out` gets finished/ID, the totals and sealed.json. */
export function publish(work: string, out: string, pub: string, totals: string): void {
  mkdirSync(join(out, 'finished'), { recursive: true });
  if (existsSync(join(work, 'finished'))) cpSync(join(work, 'finished'), join(out, 'finished'), { recursive: true });
  writeFileSync(join(out, 'totals.md'), `${totals}\n`);
  const rest: Record<string, string> = {};
  for (const at of walk(work)) { const f = relative(work, at).split(sep).join('/'); if (!f.startsWith('finished/')) rest[f] = readFileSync(at, 'utf8'); }
  const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(JSON.stringify(rest), 'utf8'), c.final()]);
  writeFileSync(join(out, 'sealed.json'), `${JSON.stringify({ key: publicEncrypt({ key: publicKey(pub), ...OAEP }, key).toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), body: body.toString('base64') })}\n`);
  // The order they were written in would tell the arm.
  for (const f of walk(out)) utimesSync(f, 1, 1);
}
export function open(sealed: string, pem: string): Record<string, string> {
  const s = JSON.parse(sealed) as Record<'key' | 'iv' | 'tag' | 'body', string>, of = (k: 'key' | 'iv' | 'tag' | 'body'): Buffer => Buffer.from(s[k], 'base64');
  const d = createDecipheriv('aes-256-gcm', privateDecrypt({ key: pem, ...OAEP }, of('key')), of('iv'));
  d.setAuthTag(of('tag'));
  return JSON.parse(Buffer.concat([d.update(of('body')), d.final()]).toString('utf8')) as Record<string, string>;
}

if (import.meta.main) {
  const [what, a, b, dir] = process.argv.slice(2);
  if (what === 'keys' && a) {
    const k = keys();
    mkdirSync(a, { recursive: true });
    writeFileSync(join(a, 'public.txt'), `${k.pub}\n`);
    writeFileSync(join(a, 'private.pem'), k.pem, { mode: 0o600 });
    console.log(k.pub);
  } else if (what === 'open' && a && b && dir) {
    for (const [f, text] of Object.entries(open(readFileSync(a, 'utf8'), readFileSync(b, 'utf8')))) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
    console.log(`opened into ${dir}: summary.md, arms.json, rows.jsonl`);
  } else { console.log('say keys DIR, or open sealed.json private.pem DIR'); process.exitCode = 2; }
}
