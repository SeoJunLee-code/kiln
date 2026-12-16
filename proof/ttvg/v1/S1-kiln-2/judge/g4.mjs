import fs from 'fs';
const ev=[{t:1000,press:"Enter",ms:100},{t:2000,down:"Space"},{t:2300,up:"Space"},{t:4000,down:"Space"},{t:5000,up:"Space"},
{t:8000,press:"P",ms:100},{t:13000,press:"P",ms:100}];
const shots=[];
for(let s=2000;s<=3600;s+=100)shots.push(s);
for(let s=4000;s<=5600;s+=200)shots.push(s);
shots.push(7900,8150,8400,9000,10500,12000,12900,13300);
fs.writeFileSync(process.argv[2],JSON.stringify({end:14000,shots,events:ev}));
console.log(shots.length);
