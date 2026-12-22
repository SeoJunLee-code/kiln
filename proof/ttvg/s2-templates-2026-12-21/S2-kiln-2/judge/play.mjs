import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/runner/work/kiln/kiln/scripts/ttvg/playbox.ts", '--engine', 'kiln', '--game', "/home/runner/work/kiln/kiln/out/ttvg/S2-kiln-2/judged-game", '--kiln', "/home/runner/work/kiln/kiln", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
