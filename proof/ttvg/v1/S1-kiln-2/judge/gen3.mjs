import fs from 'fs';
const ev=[{t:1000,press:"Enter",ms:100},{t:23000,press:"Enter",ms:100},{t:46000,press:"Enter",ms:100}];
let shots=[21500,44000,45500];
for(let t=46300;t<66000;t+=400){ev.push({t,down:"Space"});ev.push({t:t+150,up:"Space"});}
for(let s=47000;s<66000;s+=1000)shots.push(s);
ev.push({t:67000,press:"Enter",ms:100});
for(let t=67300;t<85000;t+=400){ev.push({t,down:"Space"});ev.push({t:t+200,up:"Space"});}
for(let s=68000;s<86000;s+=1500)shots.push(s);
fs.writeFileSync(process.argv[2],JSON.stringify({end:86000,shots:shots.slice(0,40),events:ev}));
console.log(shots.length);
