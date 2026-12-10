import fs from "fs";
const ev=[{t:500,press:"Enter",ms:100},{t:3500,press:"P",ms:100},{t:8600,press:"P",ms:100},{t:16000,press:"Enter",ms:100}];
for(let t=16100;t<24000;t+=250) ev.push({t,press:"Space",ms:110});
const shots=[3400,3700,6000,8500,8800,9300,16200];
for(let t=16600;t<24000;t+=500) shots.push(t);
fs.writeFileSync(process.argv[2],JSON.stringify({end:24000,shots,events:ev}));
