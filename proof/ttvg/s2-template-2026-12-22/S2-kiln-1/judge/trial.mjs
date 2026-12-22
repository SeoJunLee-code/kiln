import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/runner/work/kiln/kiln/src/cli.ts", 'trial', "/home/runner/work/kiln/kiln/out/ttvg/S2-kiln-1/judged-game", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
