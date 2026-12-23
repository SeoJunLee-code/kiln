// Controllers played over the recorded step times of worlds kept on 1, 2 and 3 threads.
import { readFileSync } from 'node:fs';
const T = { }; const actual = [];
for (const file of process.argv.slice(2)) for (const l of readFileSync(file, 'utf8').split('\n')) {
  const m = l.match(/raw (\S+) (\d+) (\[.*\])/); if (!m) continue;
  const [b, , f] = m[1].split(':'); const ms = JSON.parse(m[3]), key = file + ' ' + m[2];
  if (b !== 'plain') continue;
  if (f) (T[key] ??= {})[f] = ms; else actual.push(ms);
}
const MAXT = 3, LOOK = 4, LATEST = 3600, BUSY = 1;
const old = (opt = {}) => { let th = Math.min(2, MAXT), n = { other: 0, at: 0, now: 0, then: 0, wait: LOOK, gap: LOOK, fewer: false, mean: BUSY }, run = th;
  return { n: () => run, feed(ms) { n.mean += (ms - n.mean) / 16;
    if (!n.other) { if (--n.wait === 0) { n.wait = n.gap; n.now = n.then = n.at = 0;
        const down = th === MAXT || n.fewer;
        n.other = th === 1 ? 2 : down ? th - 1 : th + 1; if (n.other < (opt.floor ?? 1)) n.other = th + 1;
        if (opt.nodown && down && th > 1 && !(opt.light && n.mean < opt.light)) { n.other = 0; n.fewer = false; if (th < MAXT) n.wait = 1; } } }
    else { if (n.at >= 4 && n.at < 12) n.then += ms; else n.now += ms; n.at++;
      const slower = n.at === 8 && n.then > 1.1 * n.now || n.at > 4 && n.at < 8 && ms > n.now / 2;
      if (n.at === 4) run = n.other; else if (n.at === 12 || slower) run = th;
      if (n.at === 16 || slower) { const better = n.then < 0.9 * n.now; n.fewer = better === (n.other < th); if (better) { th = n.other; run = th; }
        n.gap = better ? LOOK : Math.min(LATEST, 4 * n.gap); n.wait = n.gap; n.now = n.other = 0; } } } }; };
const fresh = (opt = {}) => { const LONG = opt.long ?? 600, F = opt.floor ?? 2; let th = 2, run = 2, cool = 0, m = 0, n = { other: 0, at: 0, now: 0, then: 0, wait: LOOK, gap: LOOK, fewer: false };
  return { n: () => cool > 0 ? 1 : run, feed(ms) { if (cool > 0) { cool--; return; } if (opt.stall && m && ms > 30 && ms > 2.5 * m) { cool = opt.stall; n.other = 0; run = th; n.wait = LOOK; return; } m = m ? m + (ms - m) / 8 : ms;
    if (!n.other) { if (--n.wait === 0) { n.wait = n.gap; n.now = n.then = n.at = 0; const o = th === MAXT || n.fewer && n.gap >= LONG ? th - 1 : th + 1; n.other = o < F ? 0 : o; } }
    else { if (n.at >= 4 && n.at < 12) n.then += ms; else n.now += ms; n.at++;
      const slower = n.at === 8 && n.then > 1.1 * n.now || n.at > 4 && n.at < 8 && ms > n.now / 2;
      if (n.at === 4) run = n.other; else if (n.at === 12 || slower) run = th;
      if (n.at === 16 || slower) { const better = n.then < 0.9 * n.now; n.fewer = better === (n.other < th); if (better) { th = n.other; run = th; }
        n.gap = better ? LOOK : Math.min(LATEST, 4 * n.gap); n.wait = th === MAXT ? Math.max(LONG, n.gap) : n.gap; n.now = n.other = 0; } } } }; };
const fixed = (k) => () => ({ n: () => k, feed() {} });
const P = { 'fixed 1': fixed(1), 'fixed 2': fixed(2), 'fixed 3': fixed(3), 'as it is': () => old(), ...Object.fromEntries([4, 30, 60, 120, 240, 600].map((long) => [`down after ${long}`, () => fresh({ long })])), 'as is, never 1': () => old({ floor: 2 }) };
const q = (s, x) => s[Math.min(s.length - 1, Math.floor(x * s.length))];
const mid = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
const keys = Object.keys(T).filter((k) => T[k][1] && T[k][2] && T[k][3]);
const row = (name, runs) => { const st = runs.map((ms) => { const s = ms.slice(1).sort((a, b) => a - b); return [q(s, .5), q(s, .95), q(s, .99), q(s, 1)]; });
  console.log(name.padEnd(14), 'p50', mid(st.map((x) => x[0])).toFixed(1), 'p95', mid(st.map((x) => x[1])).toFixed(1), 'p99', mid(st.map((x) => x[2])).toFixed(1), 'max', mid(st.map((x) => x[3])).toFixed(1), '| maxes', st.map((x) => x[3].toFixed(0)).join(' ')); return st; };
console.log(keys.length, 'rounds'); const one = row('fixed 1', keys.map((k) => T[k][1]));
for (const [name, make] of Object.entries(P).slice(1)) {
  const st = row(name, keys.map((k) => { const c = make(), out = []; for (let i = 0; i < 300; i++) { const ms = T[k][i ? c.n() : 1][i]; out.push(ms); if (i) c.feed(ms); } return out; }));
  console.log('   worse than one thread: max', st.filter((x, i) => x[3] > one[i][3]).length, 'p95', st.filter((x, i) => x[1] > one[i][1]).length);
}
if (actual.length) row('real, as it is', actual);
