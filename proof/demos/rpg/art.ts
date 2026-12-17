// Makes the pawns' pictures of the role playing game. Nothing is copied: run
//   node proof/demos/rpg/art.ts
// and it writes the same files again (no randomness).
//
// Each is a sheet of six frames, 32 x 32 each, side by side: the clips idle (0-1, a slow bob), bump
// (2-3, squashed against what it walked into) and hit (4-5, flashing as it takes damage). The same
// sheet draws the pawn on the map and the fighter in the arena.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const put = (name: string, data: string): void => writeFileSync(join(here, name), data);

/** A round pawn with a hat, in frame `i`: lifted `up` pixels, squashed to `sx` x `sy`, its body `fill`. */
const pawn = (i: number, body: string, hat: string, up: number, sx: number, sy: number, fill = body): string =>
  `<g transform="translate(${i * 32 + 16} ${30 - up}) scale(${sx} ${sy}) translate(-16 -30)">` +
  `<ellipse cx="16" cy="29" rx="10" ry="2" fill="#00000040"/>` +
  `<path d="M6 28 Q6 12 16 12 Q26 12 26 28 Z" fill="${fill}"/>` +
  `<circle cx="16" cy="11" r="7" fill="#f2d3b0"/>` +
  `<path d="M8 9 L16 1 L24 9 Z" fill="${hat}"/>` +
  `<circle cx="13" cy="12" r="1.3" fill="#222"/><circle cx="19" cy="12" r="1.3" fill="#222"/></g>`;
const sheet = (body: string, hat: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 32">${[
    pawn(0, body, hat, 0, 1, 1), pawn(1, body, hat, 1, 1, 1),
    pawn(2, body, hat, 0, 1.15, 0.85), pawn(3, body, hat, 0, 1.05, 0.95),
    pawn(4, body, hat, 0, 1, 1, '#ffffff'), pawn(5, body, hat, 0, 0.95, 1.05, '#ff5a3c'),
  ].join('')}</svg>\n`;

put('hero.svg', sheet('#3c78d8', '#f2c94c'));
put('rival.svg', sheet('#c0392b', '#2d2d2d'));
