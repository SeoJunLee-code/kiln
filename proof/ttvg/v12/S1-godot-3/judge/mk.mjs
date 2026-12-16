// usage: node mk.mjs out.json end tapMs period shotStart shotStep [pauseAt]
import fs from 'fs';
const [out, end, tap, period, s0, ds, pauseAt] = process.argv.slice(2);
const E = +end, T = +tap, P = +period;
const ev = [{t: 1000, press: 'Enter', ms: 100}, {t: 1100, down: 'Space'}, {t: 9800, up: 'Space'}];
for (let t = 10400; t < E - 200; t += P) ev.push({t, press: 'Space', ms: T});
const shots = [];
for (let t = +s0; t < E && shots.length < 40; t += +ds) shots.push(t);
fs.writeFileSync(out, JSON.stringify({end: E, shots, events: ev}));
