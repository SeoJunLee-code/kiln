// usage: node gen.js out.json end "shots,comma" "t0-t1,t2-t3" [tapStart tapEnd period hold]
const [out, end, shots, holds, ts, te, per, hold] = process.argv.slice(2);
const ev = [{ t: 500, press: "Enter", ms: 100 }];
if (holds) for (const h of holds.split(",")) { const [a, b] = h.split("-").map(Number); ev.push({ t: a, down: "Space" }, { t: b, up: "Space" }); }
if (ts) for (let t = +ts; t < +te; t += +per) ev.push({ t, down: "Space" }, { t: t + +hold, up: "Space" });
ev.sort((a, b) => a.t - b.t);
require("fs").writeFileSync(out, JSON.stringify({ end: +end, shots: shots.split(",").map(Number), events: ev }));
