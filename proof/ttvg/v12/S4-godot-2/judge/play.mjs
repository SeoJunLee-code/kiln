import { spawnSync } from 'node:child_process'
const r = spawnSync(process.execPath, ["/home/user/kiln/scripts/ttvg/playbox.ts", '--engine', 'godot', '--game', "/tmp/claude-0/s/284237183121/scratchpad/ttvg/out12/S4-godot-2/judged-game", '--godot', "/tmp/claude-0/s/284237183121/scratchpad/bin/godot", ...process.argv.slice(2)], { stdio: 'inherit' })
process.exitCode = r.status ?? 2
