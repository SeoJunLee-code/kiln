// Every value the solve report (reports/report-7.txt) asks the tests to pin, printed as plain
// lines for one solve module, so that two modules can be compared with diff.
// usage: node pins.ts SOLVE_MODULE
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { loadMods } from '/home/user/kiln/src/load.ts';
import { loadBackend, physicsOf } from '/home/user/kiln/src/physics.ts';
import { parseScene } from '/home/user/kiln/src/scene.ts';

const m = await import(process.argv[2]);
const here = new URL('.', import.meta.url).pathname, repo = '/home/user/kiln/';
const sha = (s: string): string => createHash('sha1').update(s).digest('hex').slice(0, 10);
const ready = async (file: string): Promise<{ text: string; opts: Record<string, unknown> }> => {
  const text = readFileSync(file, 'utf8'), mods = await loadMods(text, file);
  await loadBackend(physicsOf(text), file);
  const scripts = parseScene(text, file).uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
  return { text, opts: { file, mods, scripts } };
};

for (const f of ['tap-door', 'tap-title', 'tap-idle', 'notch', 'island3d', 'slant3d']) {
  const { text, opts } = await ready(`${here}${f}.kiln`);
  const r = m.solve(text, opts);
  console.log(`${f}: ok=${r.ok} states=${r.states} tick=${r.tick} first=${JSON.stringify(r.input.split('\n')[0])} taps=${r.input.split('\n').filter((l: string) => l.endsWith(' tap')).length} answer=${sha(r.input)}`);
}
for (const f of ['proof/standard/game/level3.kiln', 'proof/standard/game/level1.kiln', 'examples/crypt3d.kiln', 'examples/arena3d.kiln']) {
  const { text, opts } = await ready(repo + f);
  const o = { ...opts, rounds: 2000, maxStates: 32000 };
  const r = m.solve(text, o), again = m.solve(text, o);
  console.log(`${f} rounds 2000: ok=${r.ok} states=${r.states} tick=${r.tick} answer=${sha(r.input)} twice=${JSON.stringify(r) === JSON.stringify(again)}`);
  const plan = m.solvePlan(text, o);
  const ways = plan.tries.slice(0, 3).map((_: unknown, i: number) => { const t = m.solveTry(text, o, i, plan); return `${plan.tries[i].stepTicks}:${t.ok ? 'ok' : t.end}:${t.states}`; });
  console.log(`   first round alone: ${ways.join(' ')}`);
}
// The pick is the whole: every order the ways can finish in gives what solve gives.
for (const f of ['proof/standard/game/level1.kiln', 'examples/arena3d.kiln', 'examples/crypt3d.kiln', `${here}island3d.kiln`]) {
  const { text, opts } = await ready(f.startsWith('/') ? f : repo + f);
  const o = { ...opts, maxStates: 30000 };
  const whole = m.solve(text, o), plan = m.solvePlan(text, o);
  const alone = plan.tries.map((_: unknown, i: number) => m.solveTry(text, o, i, plan));
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const same = orders.every((order) => {
    const got: unknown[] = plan.tries.map(() => null);
    for (const i of order) { got[i] = alone[i]; const p = m.solvePick(plan, got, o); if (p.done) return JSON.stringify(p.result) === JSON.stringify(whole); }
    return false;
  });
  console.log(`${f.split('/').pop()} pick=whole in six orders: ${same} states=${whole.states} answer=${sha(whole.input)}`);
}
{
  const text = readFileSync(`${here}island3d.kiln`, 'utf8').replace(/entity ramp[\s\S]*?solid\n/, '');
  const s = m.solve(text, { rounds: 500, maxStates: 4000 }), again = m.solve(text, { rounds: 500, maxStates: 4000 });
  console.log(`island without ramp, rounds 500 maxStates 4000: states=${s.states} end=${s.end} twice=${JSON.stringify(s) === JSON.stringify(again)}\n   ${s.note}`);
  const t0 = performance.now(), b = m.solve(text, { budgetMs: 2000 }), ms = performance.now() - t0;
  console.log(`   budget 2000: within 2000..2100 ms: ${ms >= 2000 && ms <= 2100} note starts: ${b.note.replace(/\(\d+ states/, '(N states').slice(0, 96)}`);
}
// tune: the values and every failure sentence.
const tuned = (title: string, file: string, o: Record<string, unknown>): void => {
  const text = readFileSync(here + file, 'utf8');
  const r = m.tune(text, { file: here + file, ...o }), again = m.tune(text, { file: here + file, ...o });
  console.log(`tune ${title}: ${r.ok ? `${r.set} from ${r.from} to ${r.to} was=${r.was} wasIn=${r.wasIn} runs=${r.runs}` : `fail ${r.note.replaceAll(here, 'DIR/')} runs=${r.runs}`}${r.input !== undefined ? ` input=${sha(r.input)}` : ''} twice=${JSON.stringify(r) === JSON.stringify(again)}`);
};
tuned('arc', 'tune-arc.kiln', { what: 'ball.vel.x', min: 0, max: 20 });
tuned('arc 0.25', 'tune-arc.kiln', { what: 'ball vel x', min: 0, max: 20, step: 0.25 });
tuned('arc none', 'tune-arc.kiln', { what: 'ball.vel.x', min: 0, max: 5 });
tuned('arc wide', 'tune-arc.kiln', { what: 'ball.vel.x', min: -100, max: 100 });
tuned('cup', 'tune-arc.kiln', { what: 'cup.pos.x', min: 0, max: 20, step: 0.1 });
tuned('jump by solve', 'tune-jump.kiln', { what: 'hero.ctrl.jump', min: 10, max: 20, step: 0.5, solve: true, maxStates: 3000 });
tuned('whole', 'tune-map.kiln', { what: 'clock.timer.on', min: 0, max: 1 });
for (const [title, o] of [
  ['tile map', { what: 'hero.vel.x', min: 0, max: 5 }], ['nobody', { what: 'nobody.vel.x', min: 0, max: 5 }], ['no field', { what: 'clock.timer.speed', min: 0, max: 5 }],
  ['text', { what: 'clock.timer.event', min: 0, max: 5 }], ['two parts', { what: 'clock.timer', min: 0, max: 5 }], ['min above max', { what: 'clock.timer.seconds', min: 5, max: 0 }],
  ['fraction', { what: 'clock.timer.on', min: 0, max: 1, step: 0.5 }], ['not a number', { what: 'clock.timer.seconds', min: 'a', max: 1 }], ['too fine', { what: 'clock.timer.seconds', min: 0, max: 1, step: 0.00001 }],
] as const) tuned(title, 'tune-map.kiln', o);
