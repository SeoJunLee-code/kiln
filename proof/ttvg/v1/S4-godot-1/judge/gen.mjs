import fs from 'fs';
const X = c => Math.round(40.45 + 16.9 * c), Y = r => Math.round(24.45 + 16.9 * r);
const B = {play:[834,140], step:[834,170], clear:[834,200], random:[834,231], slower:[758,261], faster:[828,261], undo:[834,292], glider:[758,322], blinker:[828,322], block:[899,322]};
const plans = {};
let ev = [];
// Plan A: checks 1-6, 13
ev.push({t:1000,move:[X(0),Y(0)]},{t:1500,move:[X(39),Y(29)]},{t:2000,move:B.play},{t:2500,click:[X(10),Y(5)]},{t:3000,click:[X(10),Y(5)]});
ev.push({t:3500,mousedown:[X(5),Y(8)]});for(let c=6;c<=14;c++)ev.push({t:3500+(c-5)*50,move:[X(c),Y(8)]});ev.push({t:4100,mouseup:[X(14),Y(8)]});
ev.push({t:4500,mousedown:[X(14),Y(8)]});for(let c=13;c>=5;c--)ev.push({t:4500+(14-c)*50,move:[X(c),Y(8)]});ev.push({t:5100,mouseup:[X(5),Y(8)]});
ev.push({t:5500,click:B.blinker},{t:6000,click:[X(20),Y(15)]},{t:6500,click:[X(5),Y(20)]},{t:7000,click:B.step},{t:7500,click:B.step},{t:8000,click:B.glider},{t:8400,press:"Escape",ms:100},{t:8800,click:[X(30),Y(5)]});
plans.A = {end:9500,shots:[1300,1800,2300,2800,3300,3800,4300,4800,5300,5700,6300,6800,7300,7800,8200,8600,9100],events:ev};

// Plan B: check 7, 8, 9, 10 (faster)
ev = [];
ev.push({t:800,click:B.clear},{t:1000,click:B.block},{t:1300,click:[X(10),Y(10)]},{t:1600,click:B.play});
// after block stable, check 8: clear, glider near bottom right, speed 30
ev.push({t:3500,click:B.clear},{t:3800,click:B.glider},{t:4100,click:[X(35),Y(25)]},{t:4400,click:B.faster},{t:4600,click:B.faster},{t:4800,click:B.faster},{t:5000,click:B.play});
ev.push({t:6000,click:B.step},{t:6500,click:B.play},{t:7500,click:B.faster});
const shotsB=[1250,1500,1700,2000,2600,3300,3700,4000,4300,4900,5100,5300,5500,5700,5900,6100,6300,6600,7000,7700];
plans.B = {end:8000,shots:shotsB,events:ev};

// Plan C: slower to lowest, rates, check 12 by mouse
ev = [];
ev.push({t:800,click:B.slower},{t:1000,click:B.slower},{t:1200,click:B.slower});
// put a blinker? use glider for rate
ev.push({t:1500,click:B.glider},{t:1700,click:[X(5),Y(5)]},{t:2000,click:B.play});
// at speed 1: shots 2500, 4500 (2s => ~2 gens)
ev.push({t:4600,click:B.faster}); // 2
ev.push({t:6700,click:B.faster}); // 5
ev.push({t:8800,click:B.faster}); // 10
ev.push({t:10900,click:B.play});
// check 12
ev.push({t:11200,click:B.clear},{t:11500,click:[X(30),Y(20)]},{t:11800,click:[X(32),Y(20)]},{t:12100,click:[X(34),Y(20)]},{t:12400,click:B.clear});
ev.push({t:12800,click:B.undo},{t:13200,click:B.undo},{t:13600,click:B.undo},{t:14000,click:B.undo});
plans.C = {end:14500,shots:[1100,1300,1450,2100,2500,4500,4700,6700,6800,8800,8900,10900,11100,12300,12600,13000,13400,13800,14300],events:ev};

// Plan D: random (check 11 part)
plans.D = {end:2000,shots:[1500],events:[{t:800,click:B.random},{t:1200,move:[600,530]}]};

// Plan E: keys only: 6,7,12 with keys, plus speed via keys
ev = [];
const k=(t,key)=>ev.push({t,press:key,ms:80});
// 12 via keys: flips need mouse? check says keys only for 6,7,12 -- flips by hand need mouse; use R and C instead for changes.
ev.push({t:800,click:[X(20),Y(15)]},{t:900,click:[X(21),Y(15)]},{t:1000,click:[X(22),Y(15)]}); // horizontal blinker by hand
k(1500,"N"); k(2000,"N"); // check 6 via N
k(2500,"C");
ev.push({t:2800,click:B.block},{t:3000,click:[X(10),Y(10)]});
k(3300,"Space");
// speed keys
plans.E = {end:5500,shots:[1300,1800,2300,2700,3200,3500,4500,5300],events:ev};
for (const [n,p] of Object.entries(plans)) fs.writeFileSync(`p${n}.json`, JSON.stringify(p));
