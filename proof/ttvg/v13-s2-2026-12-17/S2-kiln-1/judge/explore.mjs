// usage: node explore.mjs spec.json
// spec: {"base": [[t,key,ms],...], "variants": {"name": [[t,key,ms],...]}, "end": N, "every": N, "from": N, "shots": [..]}
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
function build(extra) {
  const p = { end: spec.end, every: spec.every || 500, shots: spec.shots || [], events: [{ t: 1000, press: 'Enter', ms: 100 }] }
  for (const [t, k, ms] of [...spec.base, ...extra]) {
    if (k.startsWith('+')) p.events.push({ t, down: k.slice(1) })
    else if (k.startsWith('-')) p.events.push({ t, up: k.slice(1) })
    else p.events.push({ t, press: k, ms })
  }
  p.events.sort((a, b) => a.t - b.t)
  return p
}
for (const [name, extra] of Object.entries(spec.variants)) {
  const f = `x_${name}.json`
  fs.writeFileSync(f, JSON.stringify(build(extra)))
  const r = spawnSync(process.execPath, ['trial.mjs', '--plan', f, '--out', `x_${name}`], { encoding: 'utf8' })
  console.log('== ' + name)
  for (const l of r.stdout.split('\n')) {
    const m = l.match(/^(line|shot) t=(\d+) .*?hash=\w+ (.*)$/)
    if (m && +m[2] >= (spec.from || 0)) console.log(m[2], m[3].replace(/ \| \d+ shapes/, '').slice(0, 90))
    else if (/error|warn|seek/i.test(l)) console.log(l)
  }
}
