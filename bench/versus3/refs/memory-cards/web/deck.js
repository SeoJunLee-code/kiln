export const COLOURS = ['#FF2020', '#FF9020', '#FFE020', '#20D040', '#3050FF', '#FF30D0'];
export function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function deal(large, random) {
  const some = shuffled(COLOURS, random).slice(0, large ? 6 : 3);
  return shuffled([...some, ...some], random).map((colour) => ({ colour, up: false }));
}
/** 'one' a first card, 'pair', 'miss', 'done', or undefined: the click does nothing. */
export function click(cards, open, i) {
  if (cards[i].up || open.length === 2) return undefined;
  cards[i].up = true; open.push(i);
  if (open.length === 1) return 'one';
  if (cards[open[0]].colour !== cards[i].colour) return 'miss';
  open.length = 0;
  return cards.every((c) => c.up) ? 'done' : 'pair';
}
