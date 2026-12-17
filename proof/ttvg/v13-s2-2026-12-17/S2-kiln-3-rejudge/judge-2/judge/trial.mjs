import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/user/kiln/src/cli.ts", 'trial', "/home/user/kiln/proof/ttvg/v13-s2-2026-12-17/S2-kiln-3-rejudge/judge-2/judged-game", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
