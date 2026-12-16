import fs from "fs";
const ev=[];let t=200;
for(let i=0;i<=20;i++){ev.push({t:t,move:[100+i*10,100+i*5]});t+=30;}
for(let i=0;i<10;i++){ev.push({t:1500+i*30,move:[760+i,30+i]});}
ev.push({t:2500,mousedown:[100,200]});
for(let i=1;i<=34;i++){ev.push({t:2500+i*40,move:[100+i*5,200]});}
ev.push({t:4100,mouseup:[270,200]});
ev.push({t:4600,mousedown:[270,200]});
for(let i=1;i<=34;i++){ev.push({t:4600+i*40,move:[270-i*5,200]});}
ev.push({t:6200,mouseup:[100,200]});
fs.writeFileSync("p3.json",JSON.stringify({end:7000,shots:[1000,1400,2000,2600,3300,4400,5400,6800],events:ev}));
