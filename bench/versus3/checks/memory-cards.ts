import { colourAt, type Patch } from '../look.ts';
import { Unreached, type Check, type Stage } from '../stage.ts';

const button = (s: Stage, c: 'green' | 'blue' | 'orange' | 'yellow', w = 195, h = 47): Patch | undefined => s.of(c).find((p) => p.w >= w && p.h >= h);
const inMenu = (s: Stage): boolean => !!button(s, 'green') && !!button(s, 'blue') && !!button(s, 'orange');
const cards = (s: Stage): Patch[] => s.of('cyan').filter((p) => p.w >= 57 && p.h >= 57).sort((a, b) => Math.round((a.cy - b.cy) / 30) || a.cx - b.cx);
const mid = (p: Patch): [number, number] => [p.x + p.w / 2, p.y + p.h / 2];
const face = (s: Stage, p: Patch): string => colourAt(s.picture, ...mid(p), 40) ?? 'no colour';

/** To the menu. A person does not press Enter at the same moment twice: `after` more frames on the title. */
async function menu(s: Stage, after = 0): Promise<void> {
  await s.open();
  if (after) { await s.wait(after); await s.look(); }
  await s.start();
  if (!await s.until(() => inMenu(s), 60)) throw new Unreached('no menu with a green, a blue and an orange button');
}
async function push(s: Stage, c: 'green' | 'blue' | 'orange' | 'yellow'): Promise<void> {
  const b = button(s, c, c === 'yellow' ? 97 : 195, c === 'yellow' ? 37 : 47);
  if (!b) throw new Unreached(`no ${c} button`);
  await s.click(...mid(b)); await s.look();
}
async function deal(s: Stage): Promise<Patch[]> {
  await push(s, 'green');
  if (!await s.until(() => !inMenu(s) && cards(s).length > 0, 90)) throw new Unreached('Play deals no cyan cards');
  await s.step(30);
  return cards(s);
}
async function turn(s: Stage, p: Patch): Promise<string> { await s.click(...mid(p)); await s.until(() => face(s, p) !== 'cyan' && face(s, p) !== 'no colour', 24, 4); return face(s, p); }
const settled = (s: Stage): Promise<Patch[]> => s.step(75);

/** Turn cards two by two until each one's colour is known; pairs met on the way stay up. */
async function learn(s: Stage, all: Patch[]): Promise<string[]> {
  const known: string[] = [];
  for (let i = 0; i < all.length; i += 2) for (const j of [i, i + 1]) {
    if (j >= all.length) break;
    if (i && j === i) await settled(s);
    known[j] = await turn(s, all[j]);
  }
  await settled(s);
  return known;
}
async function solve(s: Stage, all: Patch[], known: string[]): Promise<void> {
  for (const c of new Set(known)) for (const i of known.keys()) if (known[i] === c && face(s, all[i]) === 'cyan') await turn(s, all[i]);
}

export const checks: Check[] = [
  { says: 'title screen, Enter goes on', run: (s) => s.titled() },
  { says: 'the menu: green over blue over orange', async run(s) {
    await menu(s); const [g, b, o] = (['green', 'blue', 'orange'] as const).map((c) => button(s, c)!);
    if (!(g.y + g.h <= b.y && b.y + b.h <= o.y)) return 'the buttons are not one above the other in that order';
    const more = s.all.filter((p) => ['red', 'magenta', 'cyan', 'yellow'].includes(p.colour));
    if (more.length) return `${more[0].colour} in the menu`;
  } },
  { says: 'Help opens a page without them, its yellow button goes back', async run(s) {
    await menu(s); await push(s, 'orange');
    if (!await s.until(() => !button(s, 'green') && !button(s, 'orange') && !!button(s, 'yellow', 97, 37), 60)) return 'no page with a yellow button and without the three';
    await push(s, 'yellow');
    if (!await s.until(() => inMenu(s), 60)) return 'the yellow button does not go back to the menu';
  } },
  { says: 'a new installation deals six cards face down', async run(s) {
    await menu(s); const all = await deal(s);
    if (all.length !== 6) return `${all.length} cyan cards`;
    for (const a of all) for (const b of all) if (a !== b && a.x < b.x + b.w + 8 && b.x < a.x + a.w + 8 && a.y < b.y + b.h + 8 && b.y < a.y + a.h + 8) return 'cards closer than 10 pixels';
    if (all.some((p) => p.x < 0 || p.y < 0 || p.x + p.w > 960 || p.y + p.h > 540)) return 'a card is out of view';
    if (s.all.some((p) => p.colour !== 'cyan')) return 'a colour that is on no card yet is on the screen';
  } },
  { says: 'two that differ turn back after a second, and clicks wait until then', async run(s) {
    await menu(s); let all = await deal(s), first = await turn(s, all[0]);
    if (first === 'cyan') return 'a click does not turn the card over';
    await s.step(90);
    if (face(s, all[0]) !== first) return 'a single card that is turned over does not stay';
    let other = -1, deals = 0;
    for (let i = 1; i < 3 && other < 0; i++) {
      const c = await turn(s, all[i]);
      if (c === first) { await settled(s); const again = await turn(s, all[3]); if (again === first) return 'more than two cards of a colour'; const d = await turn(s, all[4]); if (d === again) {
        // Two pairs in the first four clicks, one deal in fifteen: only a third is left, and nothing that differs. Another deal.
        if (++deals > 5) throw new Unreached('five deals and no two that differ');
        await s.press('Escape'); if (!await s.until(() => inMenu(s), 60)) throw new Unreached('Escape does not go back to the menu');
        all = await deal(s); first = await turn(s, all[0]); i = 0; continue;
      } all[0] = all[3]; first = again; other = 4; } else other = i;
    }
    const spare = all.findIndex((p) => face(s, p) === 'cyan');
    await s.click(...mid(all[spare])); await s.look();
    if (face(s, all[spare]) !== 'cyan') return 'a third card can be turned over while two are shown';
    await s.step(20);
    if (face(s, all[other]) === 'cyan') return 'the two turn back too early';
    await s.step(50);
    if (face(s, all[0]) !== 'cyan' || face(s, all[other]) !== 'cyan') return 'the two do not turn back after a second';
    if (face(s, all[spare]) !== 'cyan') return 'the click during the second was kept';
    if (await turn(s, all[spare]) === 'cyan') return 'after the second a click does nothing';
  } },
  { says: 'three colours on two cards each; a pair stays up', async run(s) {
    await menu(s); const all = await deal(s), known = await learn(s, all), n = new Map<string, number>();
    for (const c of known) n.set(c, (n.get(c) ?? 0) + 1);
    if (n.size !== 3 || [...n.values()].some((v) => v !== 2)) return `the cards are ${known.join(', ')}`;
    const c = known.find((k, i) => face(s, all[i]) === 'cyan' && k);
    if (!c) return;
    const two = all.filter((_, i) => known[i] === c);
    for (const p of two) await turn(s, p);
    await s.step(90);
    if (!s.bar('magenta') && two.some((p) => face(s, p) !== c)) return 'a pair does not stay face up';
    if (!s.bar('magenta')) { await s.click(...mid(two[0])); await s.step(6); if (face(s, two[0]) !== c) return 'a click on a card that is face up does something'; }
  } },
  { says: 'the last pair stays a second, then the end; Enter deals the same size again', async run(s) {
    await menu(s); let all = await deal(s), known = await learn(s, all);
    // One deal in fifteen is three pairs side by side: looking at the cards has ended the game. Another deal.
    for (let n = 0; s.bar('magenta') && n < 5; n++) { await s.press('Enter'); if (!await s.until(() => !s.bar('magenta') && cards(s).length === 6, 90)) return `Enter does not deal six cards again (${cards(s).length})`; await s.step(30); all = cards(s); known = await learn(s, all); }
    if (s.bar('magenta')) throw new Unreached('six deals, and each was three pairs side by side');
    await solve(s, all, known); await s.look();
    if (s.bar('magenta')) return 'the end screen comes at once';
    if (all.some((p) => face(s, p) === 'cyan')) throw new Unreached('the pairs do not stay up');
    if (!await s.until(() => s.bar('magenta'), 100)) return 'no end screen when all cards are face up';
    await s.press('Enter');
    if (!await s.until(() => !s.bar('magenta') && cards(s).length === 6, 90)) return `Enter does not deal six cards again (${cards(s).length})`;
  } },
  { says: 'the large deal has twelve cards of six colours', async run(s) {
    await menu(s); await push(s, 'blue'); await s.step(20); const all = await deal(s);
    if (all.length !== 12) return `${all.length} cyan cards`;
    const known = await learn(s, all), n = new Map<string, number>();
    for (const c of known) n.set(c, (n.get(c) ?? 0) + 1);
    if (n.size !== 6 || [...n.values()].some((v) => v !== 2) || n.has('cyan')) return `the cards are ${known.join(', ')}`;
  } },
  { says: 'the size is kept when the game is opened again', async run(s) {
    await menu(s); await push(s, 'blue'); await s.step(30); await menu(s);
    if ((await deal(s)).length !== 12) return `the large size was chosen, and after opening again ${cards(s).length} cards are dealt`;
    await menu(s); await push(s, 'blue'); await s.step(30); await menu(s);
    if ((await deal(s)).length !== 6) return 'the small size was chosen again and is not kept';
  } },
  { says: 'another order in every game, and each time the game is opened', async run(s) {
    const seen: string[] = [], opened: string[] = [];
    for (let i = 0; i < 3; i++) {
      await menu(s, [0, 37, 71][i]); if (!i) { await push(s, 'blue'); await s.step(30); }
      const all = await deal(s), known = await learn(s, all); opened.push(known.join());
      if (i) continue;
      await s.press('Escape');
      if (!await s.until(() => inMenu(s), 60)) throw new Unreached('Escape does not go back to the menu');
      const again = await deal(s); seen.push(known.join(), (await learn(s, again)).join());
    }
    if (seen[0] === seen[1]) return 'the second game has the order of the first';
    if (new Set(opened).size === 1) return 'the same order each time the game is opened';
  } },
  { says: 'Escape goes back to the menu, from a game and from the end', async run(s) {
    await menu(s); let all = await deal(s); await turn(s, all[0]); await s.press('Escape');
    if (!await s.until(() => inMenu(s) && !cards(s).length, 60)) return 'not from a game';
    all = await deal(s); if (all.length !== 6) return `the next game has ${all.length} cards face down`;
    await solve(s, all, await learn(s, all));
    if (!await s.until(() => s.bar('magenta'), 100)) throw new Unreached('no end screen');
    await s.press('Escape');
    if (!await s.until(() => inMenu(s) && !s.bar('magenta'), 60)) return 'not from the end screen';
  } },
];
/** Steps of 1/60 s for one thing the game does by itself: measured on a screen of 60 and of 120 pictures a second (score.ts sameSpeed). */
export async function pace(s: Stage): Promise<number> {
  await menu(s); const all = await deal(s);
  for (let i = 0; i < 6; i += 2) { if (await turn(s, all[i]) === await turn(s, all[i + 1])) { await s.step(90); continue; } const began = s.frames; await s.until(() => face(s, all[i]) === 'cyan', 200, 2); return s.frames - began + 12; }
  throw new Unreached('no two that differ');
}
