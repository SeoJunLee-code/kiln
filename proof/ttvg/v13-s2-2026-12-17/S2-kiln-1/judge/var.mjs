// usage: node var.mjs base.json out.json '[[t,key,ms],...]' [end] [every]
import fs from 'node:fs'
const [base, out, extra, end, every] = process.argv.slice(2)
const p = JSON.parse(fs.readFileSync(base, 'utf8'))
for (const [t, k, ms] of JSON.parse(extra)) {
  if (k.startsWith('+')) p.events.push({ t, down: k.slice(1) })
  else if (k.startsWith('-')) p.events.push({ t, up: k.slice(1) })
  else p.events.push({ t, press: k, ms })
}
p.events.sort((a, b) => a.t - b.t)
if (end) p.end = +end
if (every) p.every = +every
fs.writeFileSync(out, JSON.stringify(p))
