// usage: node gen.mjs out.json end shotStart shotEnd shotStep "seg;seg"
// seg: key,start,end,period,ms   (period 0 = hold)
import fs from 'fs';
const [out, end, s0, s1, ss, segs] = process.argv.slice(2);
const ev = [{ t: 1000, press: 'Enter', ms: 100 }];
for (const seg of (segs || '').split(';').filter(Boolean)) {
  const [k, a, b, p, ms] = seg.split(',');
  if (+p === 0) { ev.push({ t: +a, down: k }); ev.push({ t: +b, up: k }); }
  else for (let t = +a; t < +b; t += +p) ev.push({ t, press: k, ms: +ms });
}
ev.sort((x, y) => x.t - y.t);
const shots = []; for (let t = +s0; t <= +s1; t += +ss) shots.push(t);
fs.writeFileSync(out, JSON.stringify({ end: +end, shots: shots.slice(0, 40), events: ev }));
