import fs from 'fs';
const [,, inp, out, from, to, step] = process.argv;
const p = JSON.parse(fs.readFileSync(inp, 'utf8'));
const s = [];
for (let t = +from; t <= +to && s.length < 40; t += +step) s.push(t);
p.shots = s;
delete p.every;
fs.writeFileSync(out, JSON.stringify(p));
console.log(p.end, s.length);
