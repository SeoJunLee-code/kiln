// helper: build plans. usage: node gen.mjs N
const n = process.argv[2];
const ev = []; const shots = [];
const line = (t0, t1, a, b, steps) => { for (let i = 0; i <= steps; i++) { const f = i / steps; ev.push({ t: Math.round(t0 + (t1 - t0) * f), move: [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f)] }); } };
const cx = c => Math.round(8 + (c + 0.5) * 16.55), cy = r => Math.round(13 + (r + 0.5) * 16.57);
const B = { play: [744, 34], step: [744, 65], clear: [744, 97], random: [744, 128], slower: [714, 160], faster: [774, 160], undo: [744, 191], glider: [744, 224], blinker: [744, 256], block: [744, 287] };
const click = (t, p) => { ev.push({ t, click: p }); };
const key = (t, k) => ev.push({ t, press: k, ms: 80 });
let end;
if (n === '3') {
  line(200, 600, [600, 300], [16, 21], 20); shots.push(700);
  line(750, 1100, [16, 21], [662, 502], 20); shots.push(1200);
  line(1250, 1600, [662, 502], B.step, 20); shots.push(1700);
  ev.push({ t: 1800, mousedown: [cx(5), cy(25)] }); line(1850, 2500, [cx(5), cy(25)], [cx(14), cy(25)], 30); ev.push({ t: 2550, mouseup: [cx(14), cy(25)] }); shots.push(2700);
  click(2900, B.clear); click(3100, B.block); click(3300, [cx(20), cy(15)]); shots.push(3400);
  click(3600, B.play); shots.push(3800, 4500);
  click(4700, B.clear); click(4900, B.glider); click(5100, [cx(35), cy(25)]); shots.push(5200);
  click(5400, B.faster); click(5600, B.faster); shots.push(5700);
  click(5800, B.play); ev.push({ t: 5850, move: [900, 520] }); shots.push(6000, 6300, 6600, 7000, 7500, 8000);
  click(8200, B.step); shots.push(8400); click(8600, B.play); ev.push({ t: 8650, move: [900, 520] }); shots.push(8800, 9500);
  end = 9700;
}
if (n === '4') {
  // speeds: slower x3 -> 1, play, observe; faster steps
  click(300, B.slower); shots.push(450); click(600, B.slower); shots.push(750); click(900, B.slower); shots.push(1050);
  click(1200, B.random); shots.push(1400);
  click(1500, B.play); ev.push({ t: 1550, move: [900, 520] }); shots.push(1600, 3600); // speed 1: ~2 gens
  click(3700, B.faster); shots.push(3800, 5800); // speed 2: ~4 gens
  click(5900, B.faster); shots.push(6000, 8000); // 5 -> ~10
  click(8100, B.faster); shots.push(8200, 10200); // 10 -> ~20
  click(10300, B.faster); shots.push(10400, 11400); // 30 -> ~30
  click(11500, B.faster); shots.push(11600);
  click(11700, B.play); ev.push({ t: 11750, move: [900, 520] }); shots.push(11900);
  end = 12000;
}
if (n === '5') {
  click(300, B.random); shots.push(500);
  // undo test
  click(700, B.clear); click(900, [cx(2), cy(2)]); click(1100, [cx(4), cy(2)]); click(1300, [cx(6), cy(2)]); shots.push(1400);
  click(1500, B.clear); shots.push(1600);
  click(1700, B.undo); shots.push(1800); click(1900, B.undo); shots.push(2000); click(2100, B.undo); shots.push(2200); click(2300, B.undo); shots.push(2400);
  // escape test
  click(2600, B.glider); shots.push(2700); key(2800, 'Escape'); shots.push(2950); click(3100, [cx(20), cy(10)]); ev.push({ t: 3150, move: [900, 520] }); shots.push(3300);
  end = 3500;
}
if (n === '6') {
  // keyboard: random, blinker step via N, clear, block, space, undo via Z, speed via minus/plus
  key(300, 'R'); shots.push(500);
  key(700, 'C'); shots.push(850);
  click(1000, B.blinker); click(1200, [cx(20), cy(15)]); ev.push({ t: 1250, move: [900, 520] }); shots.push(1350);
  key(1500, 'N'); shots.push(1650); key(1800, 'N'); shots.push(1950);
  key(2100, 'C'); click(2300, B.block); click(2500, [cx(20), cy(15)]); ev.push({ t: 2550, move: [900, 520] }); shots.push(2650);
  key(2800, 'Space'); shots.push(2950, 3700);
  key(3900, 'C'); click(4100, [cx(2), cy(2)]); click(4300, [cx(4), cy(2)]); click(4500, [cx(6), cy(2)]); ev.push({ t: 4550, move: [900, 520] }); shots.push(4650);
  key(4800, 'C'); shots.push(4950);
  key(5100, 'Z'); shots.push(5250); key(5400, 'Z'); shots.push(5550); key(5700, 'Z'); shots.push(5850); key(6000, 'Z'); shots.push(6150);
  key(6300, 'Minus'); shots.push(6450); key(6600, 'Equal'); shots.push(6750); key(6900, 'Plus'); shots.push(7050);
  end = 7200;
}
console.log(JSON.stringify({ end, shots, events: ev.sort((a, b) => a.t - b.t) }));
