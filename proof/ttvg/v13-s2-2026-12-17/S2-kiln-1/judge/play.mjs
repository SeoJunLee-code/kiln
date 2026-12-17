import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/user/kiln/scripts/ttvg/playbox.ts", '--engine', 'kiln', '--game', "/home/user/kiln/proof/ttvg/v13-s2-2026-12-17/S2-kiln-1/judged-game", '--kiln', "/home/user/kiln", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
