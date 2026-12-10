// usage: node gen.mjs spec.json out.json
// spec: {end, shots, enter:[t...], pauses:[[t0,t1]...], segs:[[t0,t1,period,down]...], holds:[[t0,t1]...]}
import fs from "fs";
const s = JSON.parse(fs.readFileSync(process.argv[2]));
const ev = [];
for (const t of s.enter || []) ev.push({ t, press: "Enter", ms: 100 });
for (const [a, b] of s.pauses || []) { ev.push({ t: a, press: "P", ms: 80 }); ev.push({ t: b, press: "P", ms: 80 }); }
for (const [a, b] of s.holds || []) { ev.push({ t: a, down: "Space" }); ev.push({ t: b, up: "Space" }); }
for (const [a, b, p, d] of s.segs || []) for (let t = a; t + d < b; t += p) ev.push({ t, press: "Space", ms: d });
ev.sort((x, y) => x.t - y.t);
fs.writeFileSync(process.argv[3], JSON.stringify({ end: s.end, shots: s.shots, events: ev }));
