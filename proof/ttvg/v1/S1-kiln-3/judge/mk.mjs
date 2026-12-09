import fs from 'fs';
// usage: node mk.mjs out.json spec.json
// spec: {end, shotEvery, shotFrom, holds:[[start,end],...], taps:{from,to,period,tap}, extra:[events], shots:[...]}
const spec = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const ev = [{t: 500, press: 'Enter', ms: 100}];
for (const [a, b] of spec.holds || []) { ev.push({t: a, down: 'Space'}); ev.push({t: b, up: 'Space'}); }
for (const tp of spec.taps || []) {
  for (let t = tp.from; t < tp.to; t += tp.period) { ev.push({t, down: 'Space'}); ev.push({t: t + tp.tap, up: 'Space'}); }
}
for (const e of spec.extra || []) ev.push(e);
ev.sort((a, b) => a.t - b.t);
let shots = spec.shots || [];
if (spec.shotEvery) for (let t = spec.shotFrom || 0; t < spec.end; t += spec.shotEvery) shots.push(t);
shots = [...new Set(shots)].sort((a, b) => a - b).slice(0, 40);
fs.writeFileSync(process.argv[2], JSON.stringify({end: spec.end, shots, events: ev}));
console.log(shots.length, 'shots', ev.length, 'events');
