const ev=[], shots=[];
const E=[1000,15000,29000];
ev.push({t:E[0],press:"Enter",ms:100});
ev.push({t:E[0]+6450,down:"Space"});ev.push({t:E[0]+12500,up:"Space"});
shots.push(E[0]+6550,E[0]+6700,E[0]+6900,E[0]+13500);
ev.push({t:E[1],press:"Enter",ms:100});
ev.push({t:E[1]+6300,down:"Space"});ev.push({t:E[1]+12500,up:"Space"});
shots.push(E[1]+6450,E[1]+6600,E[1]+6800,E[1]+13500);
ev.push({t:E[2],press:"Enter",ms:100});
ev.push({t:E[2]+200,down:"Space"});ev.push({t:E[2]+450,up:"Space"});
for(let t=E[2]+600;t<E[2]+30000;t+=100){ev.push({t,down:"Space"});ev.push({t:t+70,up:"Space"});}
for(let s=E[2]+500;s<E[2]+30000;s+=1000)shots.push(s);
shots.push(E[2]+30500);
require('fs').writeFileSync('p4.json',JSON.stringify({end:E[2]+31000,shots,events:ev}));
console.log(shots.length);
