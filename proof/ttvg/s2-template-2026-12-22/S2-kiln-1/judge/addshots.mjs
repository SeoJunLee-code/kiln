import fs from 'fs';
// usage: node addshots.mjs in.json out.json end every shot1,shot2,...
const [,, inp, out, end, every, shots] = process.argv;
const p = JSON.parse(fs.readFileSync(inp));
p.end = Number(end);
if (Number(every) > 0) p.every = Number(every); else delete p.every;
p.shots = shots.split(',').map(Number);
p.events = p.events.filter(e => e.t <= p.end);
fs.writeFileSync(out, JSON.stringify(p));
