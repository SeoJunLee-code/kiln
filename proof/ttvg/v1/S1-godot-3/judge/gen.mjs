// usage: node gen.mjs out.json  ; edit segments below
import fs from 'fs';
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// cfg: {end, shots, events, taps:[{from,to,on,period}]}
const ev = [...(cfg.events || [])];
for (const s of cfg.taps || []) {
  for (let t = s.from; t + s.on <= s.to; t += s.period) {
    ev.push({ t, down: 'Space' });
    ev.push({ t: t + s.on, up: 'Space' });
  }
}
ev.sort((a, b) => a.t - b.t);
fs.writeFileSync(process.argv[3], JSON.stringify({ end: cfg.end, shots: cfg.shots, events: ev }));
