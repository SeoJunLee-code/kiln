import fs from 'fs';
const ev = [{t: 300, press: 'Enter', ms: 100}];
for (let t = 3400; t < 20000; t += 700) ev.push({t, press: 'ArrowUp', ms: 250});
const shots = [];
for (let t = 6000; t <= 24000; t += 1000) shots.push(t);
for (let t = 26000; t <= 90000; t += 4000) shots.push(t);
fs.writeFileSync(process.argv[2], JSON.stringify({end: 90500, shots, events: ev}));
console.log(shots.length);
