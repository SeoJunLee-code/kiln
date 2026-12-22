// A judge's control game kept sealed: people who build judges and provers must not see what is
// wrong with it, and this repository is public. One encrypted file of a fixed size, and the
// SHA-256 of what is in it, so anyone can check later that the game judged is the one sealed.
//
//   KILN_SEAL_KEY=HEX node bench/sealgame.ts open SEALED OUT_DIR    the game's files into OUT_DIR, checked against SEALED.sha256
//   node bench/sealgame.ts seal GAME_DIR SEALED                     SEALED and SEALED.sha256; with KILN_SEAL_KEY by that key, else by a new one (printed once, kept nowhere)
//   node bench/sealgame.ts keys PRIVATE.pem PUBLIC.pem              a key pair for results: PUBLIC is committed, PRIVATE is not
//   node bench/sealgame.ts unlock PRIVATE.pem FILE OUT_DIR           a locked result (the artifact, or a job log that holds it) opened
//
// Results are locked too (lock, used by judgeab.ts publish): a public repository's job logs and
// artifacts are public, and a judge's answers say which checks are broken. RSA-OAEP holds the AES key.
// AES-256-GCM. The plain text is JSON {salt, files} padded to SIZE: the padding hides how long the
// files are, and the random salt keeps the hash from confirming a guess at what they say.
import { constants, createCipheriv, createDecipheriv, createHash, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'

export const SIZE = 65536
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

export function seal(files: Record<string, string>, key: Buffer = randomBytes(32)): { sealed: Buffer, sha256: string, key: Buffer } {
  const text = Buffer.from(JSON.stringify({ salt: randomBytes(32).toString('hex'), files }))
  if (text.length > SIZE) throw new Error(`E K002 the game is ${text.length} bytes as JSON, more than ${SIZE}`)
  const plain = Buffer.concat([text, Buffer.alloc(SIZE - text.length, ' ')]), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([c.update(plain), c.final()])
  return { sealed: Buffer.concat([iv, c.getAuthTag(), body]), sha256: sha(plain), key }
}

export function open(sealed: Buffer, key: Buffer, sha256?: string): Record<string, string> {
  if (key.length !== 32) throw new Error('E K002 the key is 64 hex digits (KILN_SEAL_KEY)')
  const d = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
  d.setAuthTag(sealed.subarray(12, 28))
  let plain: Buffer
  try { plain = Buffer.concat([d.update(sealed.subarray(28)), d.final()]) } catch { throw new Error('E K005 the key does not open this file') }
  if (sha256 !== undefined && sha(plain) !== sha256) throw new Error('E K005 what is inside is not what was sealed: the SHA-256 differs')
  return JSON.parse(plain.toString('utf8')).files
}

const oaep = (key: string): { key: string, padding: number, oaepHash: string } => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' })

/** Files (by relative path) as one blob only the private key opens. */
export function lock(files: Record<string, Buffer>, publicKey: string): Buffer {
  const plain = gzipSync(JSON.stringify(Object.fromEntries(Object.entries(files).map(([f, b]) => [f, b.toString('base64')]))))
  const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(plain), c.final()])
  const wrapped = publicEncrypt(oaep(publicKey), key), length = Buffer.alloc(2)
  length.writeUInt16BE(wrapped.length)
  return Buffer.concat([length, wrapped, iv, c.getAuthTag(), body])
}

export function unlock(blob: Buffer, privateKey: string): Record<string, Buffer> {
  const n = blob.readUInt16BE(0), at = 2 + n, d = createDecipheriv('aes-256-gcm', privateDecrypt(oaep(privateKey), blob.subarray(2, at)), blob.subarray(at, at + 12))
  d.setAuthTag(blob.subarray(at + 12, at + 28))
  const files = JSON.parse(gunzipSync(Buffer.concat([d.update(blob.subarray(at + 28)), d.final()])).toString('utf8')) as Record<string, string>
  return Object.fromEntries(Object.entries(files).map(([f, b]) => [f, Buffer.from(b, 'base64')]))
}

/** A locked blob as log lines, and back out of a log (a job log puts a time before each line). */
const MARK = 'LOCKED-RESULT '
export const toLines = (blob: Buffer): string => blob.toString('base64').match(/.{1,4000}/g)!.map((l) => MARK + l).join('\n')
export const fromLines = (log: string): Buffer => Buffer.from([...log.matchAll(/LOCKED-RESULT ([A-Za-z0-9+/=]+)/g)].map((m) => m[1]).join(''), 'base64')

function main(argv: string[]): number {
  const [cmd, from, to] = argv
  if (cmd === 'open' && from && to) {
    const files = open(readFileSync(from), Buffer.from(process.env.KILN_SEAL_KEY ?? '', 'hex'), readFileSync(`${from}.sha256`, 'utf8').trim().split(/\s+/)[0])
    mkdirSync(to, { recursive: true })
    for (const [f, text] of Object.entries(files)) writeFileSync(join(to, basename(f)), text)
    console.log(`ok opened ${Object.keys(files).length} files into ${to}`)
    return 0
  }
  if (cmd === 'seal' && from && to) {
    const files = Object.fromEntries(readdirSync(from).sort().map((f) => [f, readFileSync(join(from, f), 'utf8')])), old = process.env.KILN_SEAL_KEY
    const s = old ? seal(files, Buffer.from(old, 'hex')) : seal(files)
    writeFileSync(to, s.sealed); writeFileSync(`${to}.sha256`, `${s.sha256}  the plain text of ${basename(to)}\n`)
    if (!old) console.log(`key ${s.key.toString('hex')}`)
    return 0
  }
  if (cmd === 'keys' && from && to) {
    const k = generateKeyPairSync('rsa', { modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
    writeFileSync(from, k.privateKey, { mode: 0o600 }); writeFileSync(to, k.publicKey)
    return 0
  }
  if (cmd === 'unlock' && from && to && argv[3]) {
    const raw = readFileSync(to), text = raw.includes(MARK), files = unlock(text ? fromLines(raw.toString('utf8')) : raw, readFileSync(from, 'utf8')), out = resolve(argv[3])
    for (const [f, b] of Object.entries(files)) {
      const at = resolve(out, f)
      if (!at.startsWith(out + sep)) throw new Error(`E K002 a path outside the folder: ${f}`)
      mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, b)
    }
    console.log(`ok ${Object.keys(files).length} files into ${out}`)
    return 0
  }
  console.log('KILN_SEAL_KEY=HEX node bench/sealgame.ts open SEALED OUT_DIR | seal GAME_DIR SEALED | keys PRIVATE.pem PUBLIC.pem | unlock PRIVATE.pem FILE OUT_DIR')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try { process.exitCode = main(process.argv.slice(2)) } catch (e) { console.log((e as Error).message); process.exitCode = 1 }
