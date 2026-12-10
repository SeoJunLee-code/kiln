// usage: node gen.mjs spec.json out.json
import fs from 'fs';
const s = JSON.parse(fs.readFileSync(process.argv[2]));
const ev = [];
for (const t of s.enter||[]) ev.push({t, press:"Enter", ms:100});
for (const t of s.p||[]) ev.push({t, press:"P", ms:100});
for (const [a,b] of s.hold||[]) { ev.push({t:a, down:"Space"}); ev.push({t:b, up:"Space"}); }
for (const [a,b,on,off] of s.hover||[]) { for (let t=a; t+on<=b; t+=on+off) { ev.push({t, down:"Space"}); ev.push({t:t+on, up:"Space"}); } }
ev.sort((x,y)=>x.t-y.t);
fs.writeFileSync(process.argv[3], JSON.stringify({end:s.end, shots:s.shots, events:ev}));
console.log(ev.length, 'events');
