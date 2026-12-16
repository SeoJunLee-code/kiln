// usage: node gen.mjs out.json end shotStart shotStep tapStart tapPeriod tapMs [extraEventsJSON]
import fs from 'fs';
const [out, end, s0, ss, t0, tp, tm, extra] = process.argv.slice(2);
const E = +end, ev = [{ t: 500, press: 'Enter', ms: 100 }], shots = [];
for (let t = +t0; t < E - 200; t += +tp) ev.push({ t, press: 'Space', ms: +tm });
for (let t = +s0; t < E && shots.length < 40; t += +ss) shots.push(t);
if (extra) ev.push(...JSON.parse(extra));
ev.sort((a, b) => a.t - b.t);
fs.writeFileSync(out, JSON.stringify({ end: E, shots, events: ev }));
