import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/user/kiln/scripts/ttvg/playbox.ts", '--engine', 'kiln', '--game', "/tmp/claude-0/s/284237183121/scratchpad/ttvg/out12/S4-kiln-1/judged-game", '--kiln', "/tmp/claude-0/s/284237183121/scratchpad/ttvg/engine12", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
