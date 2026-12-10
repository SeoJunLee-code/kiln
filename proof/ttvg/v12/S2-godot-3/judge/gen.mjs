import fs from 'fs';
// usage: node gen.mjs out.json period ms startT end [key] [shotStart]
const a = process.argv.slice(2);
const out = a[0], period = +a[1], ms = +a[2], startT = +a[3], end = +a[4];
const key = a[5] || 'ArrowLeft';
const shotStart = +(a[6] || 9000);
const ev = [{t: 1000, press: 'Enter', ms: 100}, {t: 1500, down: 'ArrowUp'}];
for (let t = startT; t < end - 500; t += period) ev.push({t, press: key, ms});
const shots = [];
const step = Math.ceil((end - shotStart) / 39 / 100) * 100;
for (let t = shotStart; t < end && shots.length < 40; t += step) shots.push(t);
fs.writeFileSync(out, JSON.stringify({end, shots, events: ev}));
