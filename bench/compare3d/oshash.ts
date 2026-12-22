// The state hashes of a pack (score.ts wrote it) on this OS, for item 6 of the 3D comparison:
//   node bench/compare3d/oshash.ts PACK OUT.json
import { spawnSync } from 'node:child_process'
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Hashes } from './score.ts'

const [pack, to] = process.argv.slice(2), out: Hashes = { os: process.platform, words: {} }
for (const id of readdirSync(pack).sort()) {
  if (!statSync(join(pack, id)).isDirectory()) continue
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('play.ts', import.meta.url)), join(pack, id), 'hash', join(pack, id, 'answer.input')], { encoding: 'utf8', timeout: 180_000 })
  const line = r.stdout?.split('\n').find((l) => l.startsWith('RESULT '))
  out.words[id] = line ? JSON.parse(line.slice(7)) : { why: `the scene does not run (exit ${r.status})` }
  console.log(`${id} ${JSON.stringify(out.words[id])}`)
}
writeFileSync(to, JSON.stringify(out))
// The same in the job's log, which score.ts --merge also reads.
console.log(`HASHES ${basename(pack)} ${JSON.stringify(out)}`)
