import fs from 'fs';
const ev = [];
const shots = [7900, 13000, 15500];
ev.push({t: 1000, press: 'Enter', ms: 100});
ev.push({t: 9000, press: 'Enter', ms: 100});
ev.push({t: 12400, down: 'Space'}); ev.push({t: 12800, up: 'Space'});
ev.push({t: 16000, press: 'Enter', ms: 100});
ev.push({t: 16300, down: 'Space'}); ev.push({t: 16800, up: 'Space'});
for (let t = 16900; t < 30000; t += 200) { ev.push({t, down: 'Space'}); ev.push({t: t + 120, up: 'Space'}); }
for (let t = 16500; t <= 30000; t += 500) shots.push(t);
fs.writeFileSync(process.argv[2], JSON.stringify({end: 30500, shots, events: ev}));
