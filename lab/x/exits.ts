// How often a browser dies as it starts while others start and close beside it, with Chrome's copy of itself on macOS and without.
import { execSync } from 'node:child_process';
import { launch } from '../../src/chrome.ts';
import { GPU_SWITCHES } from '../../src/look.ts';
const minutes = +process.argv[2], par = +process.argv[3], sh = (c: string): string => { try { return execSync(c, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim(); } catch (e) { return `(${String(e).slice(0, 200)})`; } };
const X = '"$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null)/../X/"';
const got: Record<string, { n: number; bad: string[]; clones: number }> = { on: { n: 0, bad: [], clones: 0 }, off: { n: 0, bad: [], clones: 0 } };
const until = Date.now() + minutes * 60000;
for (let block = 0; Date.now() < until; block++) {
  const how = block % 2 ? 'off' : 'on', g = got[how], end = Math.min(until, Date.now() + 60000);
  process.env.X_CLONE = how;
  let looked = false;
  await Promise.all(Array.from({ length: par }, async (_, k) => {
    while (Date.now() < end) {
      try {
        g.n++;
        const b = await launch({ args: GPU_SWITCHES });
        if (!looked) { looked = true; g.clones = Math.max(g.clones, Number(sh(`ls -d ${X}*code_sign_clone/* 2>/dev/null | wc -l`))); }
        await new Promise((r) => setTimeout(r, (k * 137 + g.n * 53) % 400));
        await b.close();
      } catch (e) { g.bad.push(String((e as Error).message).slice(0, 700)); console.log(new Date().toISOString(), how, g.bad.at(-1)); }
    }
  }));
  await new Promise((r) => setTimeout(r, 1500)); // copies left are cleared before the other way
}
for (const [how, g] of Object.entries(got)) console.log(`copy ${how}: ${g.n} starts, ${g.bad.length} failed, copies seen ${g.clones}`);
console.log(sh(`ls -la ${X} ${X}*code_sign_clone 2>/dev/null | head -20`));
console.log(sh('ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | head -20'));
console.log(sh('for f in $(ls -t ~/Library/Logs/DiagnosticReports/*Chrome*.ips 2>/dev/null | head -4 | tr " " "?"); do echo "== $f"; head -c 200000 "$f" | grep -E "\\"(termination|exception|signal|namespace|indicator|reasons|procPath|procLaunch|captureTime)\\"" | head -12; done').slice(0, 6000));
console.log(sh(`log show --last ${minutes + 2}m --style compact --predicate 'process == "kernel" AND (eventMessage CONTAINS[c] "CODE SIGNING" OR eventMessage CONTAINS[c] "code signature")' 2>/dev/null | tail -20 | cut -c1-400`));
