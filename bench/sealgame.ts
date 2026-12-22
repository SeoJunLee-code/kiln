// A judge's control game kept sealed: people who build judges and provers must not see what is
// wrong with it, and this repository is public. One encrypted file of a fixed size, and the
// SHA-256 of what is in it, so anyone can check later that the game judged is the one sealed.
//
//   KILN_SEAL_KEY=HEX node bench/sealgame.ts open SEALED OUT_DIR    the game's files into OUT_DIR, checked against SEALED.sha256
//   node bench/sealgame.ts seal GAME_DIR SEALED                     a new key (printed once, kept nowhere), SEALED and SEALED.sha256
//
// AES-256-GCM. The plain text is JSON {salt, files} padded to SIZE: the padding hides how long the
// files are, and the random salt keeps the hash from confirming a guess at what they say.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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
    const s = seal(Object.fromEntries(readdirSync(from).sort().map((f) => [f, readFileSync(join(from, f), 'utf8')])))
    writeFileSync(to, s.sealed); writeFileSync(`${to}.sha256`, `${s.sha256}  the plain text of ${basename(to)}\n`)
    console.log(`key ${s.key.toString('hex')}`)
    return 0
  }
  console.log('KILN_SEAL_KEY=HEX node bench/sealgame.ts open SEALED OUT_DIR | seal GAME_DIR SEALED')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try { process.exitCode = main(process.argv.slice(2)) } catch (e) { console.log((e as Error).message); process.exitCode = 1 }
