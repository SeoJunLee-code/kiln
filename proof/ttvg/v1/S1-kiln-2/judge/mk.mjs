// usage: node mk.mjs spec.json out.json
// spec: {end, shots:[...], segs:[[start,end,downMs,upMs], ...]}  downMs=-1 => hold, 0 => release
import fs from 'fs';
const s = JSON.parse(fs.readFileSync(process.argv[2]));
const ev = [{t: 1000, press: 'Enter', ms: 100}, ...(s.extra || [])];
for (const [a, b, d, u] of s.segs) {
  if (d === 0) { ev.push({t: a, up: 'Space'}); continue; }
  if (d < 0) { ev.push({t: a, down: 'Space'}); ev.push({t: b, up: 'Space'}); continue; }
  for (let t = a; t + d <= b; t += d + u) { ev.push({t, down: 'Space'}); ev.push({t: t + d, up: 'Space'}); }
}
ev.sort((x, y) => x.t - y.t);
let shots = s.shots;
if (s.every) { shots = []; for (let t = s.every[0]; t <= s.every[1]; t += s.every[2]) shots.push(t); }
fs.writeFileSync(process.argv[3], JSON.stringify({end: s.end, shots: shots.slice(0, 40), events: ev}));
