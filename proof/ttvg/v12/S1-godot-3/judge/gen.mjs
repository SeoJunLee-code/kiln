import fs from "fs";
const cfg = JSON.parse(fs.readFileSync(process.argv[2]));
const ev = cfg.noenter ? [] : [{ t: 1000, press: "Enter", ms: 100 }];
for (const s of cfg.segs) {
  const [t0, t1] = s;
  if (s[2] === "H") { ev.push({ t: t0, down: "Space" }, { t: t1, up: "Space" }); continue; }
  const [, , h, r] = s;
  for (let t = t0; t + h <= t1; t += h + r) ev.push({ t, down: "Space" }, { t: t + h, up: "Space" });
}
for (const e of cfg.extra || []) ev.push(e);
ev.sort((a, b) => a.t - b.t);
fs.writeFileSync(process.argv[3], JSON.stringify({ end: cfg.end, shots: cfg.shots, events: ev }));
