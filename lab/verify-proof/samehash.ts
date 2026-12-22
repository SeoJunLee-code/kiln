// Is a game read again after a save the same game, whichever way it is read again? Every example (examples/HASHES) in
// the page of two engines: played to a tick, then its scene saved twice, with a comment (nothing changes) and with
// another seed and gravity a little stronger (much does). The hash and tick it goes on from, and the first tick that
// differs, are to be the same from both, and the hash the one the headless run of the first engine gives.
//   node lab/verify-proof/samehash.ts --before DIR --after DIR [--ticks 300] [--part 1/3]
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2), opt = (k: string): string | undefined => { const i = args.indexOf(k); return i < 0 ? undefined : args[i + 1]; };
const dirs = [resolve(opt('--before')!), resolve(opt('--after')!)], most = Number(opt('--ticks') ?? 300), [part, of] = (opt('--part') ?? '1/1').split('/').map(Number);
const { chromium } = createRequire(import.meta.url)('playwright');
const engines = await Promise.all(dirs.map(async (d) => ({ d, mount: (await import(join(d, 'src/serve.ts'))).mount, run: (await import(join(d, 'src/run.ts'))).run, loadMods: (await import(join(d, 'src/load.ts'))).loadMods, physics: await import(join(d, 'src/physics.ts')) })));
const list = readFileSync(join(dirs[0], 'examples/HASHES'), 'utf8').split('\n').map((l) => l.split(' ')[0]).filter((f) => f.endsWith('.kiln')).filter((_, i) => i % of === part - 1);
let wrong = 0;
const b = await chromium.launch();
for (const name of list) {
  const got: string[] = [];
  let head = '';
  for (const e of engines) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-same-')); cpSync(join(e.d, 'examples'), dir, { recursive: true });
    const scene = join(dir, name), text = readFileSync(scene, 'utf8'), at = join(dir, name.replace('.kiln', '.input'));
    let input: string | undefined; try { input = readFileSync(at, 'utf8'); } catch { /* it plays by itself */ }
    const site = await e.mount(scene, input === undefined ? undefined : at, { watch: true }), p = await b.newPage();
    await p.goto(`http://127.0.0.1:${site.port}${site.base}?paused`);
    await p.waitForFunction('window.kiln?.watching?.()', undefined, { timeout: 15000 });
    // Not further than the scene goes: one that loads the next leaves the page.
    const t = await p.evaluate((n: number) => { const K = (window as any).kiln; for (let i = 0; i < n; i++) { K.runTo(i + 1); if (K.world.events.some((x: any) => x.name === 'load')) return i; } return n; }, most);
    if (t < most) { await p.close(); site.close(); got.push(`leaves at ${t}`); continue; }
    const was = await p.evaluate('kiln.hash()'), again: string[] = [];
    const save = async (put: string, n: number): Promise<void> => {
      writeFileSync(scene, put);
      await p.waitForFunction(`kiln.reloads().length >= ${n}`, undefined, { timeout: 60000 }).catch(() => again.push('NO RELOAD'));
      const [r, hash, tick] = await p.evaluate(`[kiln.reloads()[${n - 1}], kiln.hash(), kiln.world.tick]`) as [{ at: number | null; reached: number; error?: string }, string, number];
      again.push(`${hash} tick ${tick} at ${r.at} reached ${r.reached}${r.error ? ` ${r.error}` : ''}`);
    };
    await save(`# saved again\n${text}`, 1);
    await save(text.replace(/^world .*$/m, (l) => `${l.replace(/ seed=\S+/, '')} seed=77`).replace(/gravity=0,(\d+)/, (_, g) => `gravity=0,${+g + 1}`), 2);
    if (!again[0].startsWith(`${was} tick ${t} at null`)) { again.push(`NOT AS IT WAS (${was})`); wrong++; }
    got.push(again.join(' | '));
    if (!head) { await e.physics.loadBackend(e.physics.physicsOf(text), scene, text); head = e.run(text, { input, ticks: t, file: scene, mods: await e.loadMods(text, scene) }).hash; if (head !== was) { head += ` NOT THE PAGE'S ${was}`; wrong++; } }
    await p.close(); site.close();
  }
  const same = got[0] === got[1]; if (!same) wrong++;
  console.log(`${same ? 'same' : 'DIFFERENT'} ${name}: ${same ? got[0] : `\n  before ${got[0]}\n  after  ${got[1]}`}${head.includes(' ') ? `; headless ${head}` : ''}`);
}
await b.close();
console.log(`${list.length} examples, ${wrong} wrong`);
process.exitCode = wrong ? 1 : 0;
