import fs from "fs";
const [on, period] = [Number(process.argv[2]), Number(process.argv[3])];
const ev=[{t:1000,press:"Enter",ms:100},{t:1100,down:"Space"},{t:5500,up:"Space"},{t:6000,press:"Enter",ms:100}];
for(let t=6100;t<20000;t+=period){ev.push({t,down:"Space"});ev.push({t:t+on,up:"Space"});}
const shots=[5900,6150];for(let t=6500;t<20000;t+=500)shots.push(t);
fs.writeFileSync(process.argv[4],JSON.stringify({end:20000,shots,events:ev}));
