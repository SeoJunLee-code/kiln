// Makes every picture and sound of this game. Nothing is copied: run
//   node proof/demos/dodge/art.ts
// and it writes the same files again (no randomness).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const put = (name: string, data: string | Uint8Array): void => writeFileSync(join(here, name), data);

// The player, seen from above: a round critter with two feet, in a frame of 32 x 32 (its box is
// 1.2 x 1.2 units). Six frames side by side, three clips of two:
// `run` (facing right; mirrored when it goes left), `up` and `down` (Godot's `walk` and `up`, with
// `up` turned over when the player goes down).
const W = 32, H = 32;
const feet = (dy: number): string =>
  `<ellipse cx="${W / 2 - 5}" cy="${H / 2 - 7 + dy}" rx="4" ry="3" fill="#1d3557"/><ellipse cx="${W / 2 - 5}" cy="${H / 2 + 7 - dy}" rx="4" ry="3" fill="#1d3557"/>`;
const body = (dy: number): string =>
  `${feet(dy)}<circle cx="${W / 2}" cy="${H / 2}" r="11" fill="#f1c453"/>` +
  `<circle cx="${W / 2 + 6}" cy="${H / 2 - 4}" r="2.5" fill="#1d3557"/><circle cx="${W / 2 + 6}" cy="${H / 2 + 4}" r="2.5" fill="#1d3557"/>`;
// Frame `i` of the sheet, the critter turned `deg` degrees (0 faces right, -90 up, 90 down).
const critter = (i: number, deg: number, dy: number): string =>
  `<g transform="translate(${i * W} 0) rotate(${deg} ${W / 2} ${H / 2})">${body(dy)}</g>`;
const frames = [critter(0, 0, 0), critter(1, 0, 2), critter(2, -90, 0), critter(3, -90, 2), critter(4, 90, 0), critter(5, 90, 2)];
put('player.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${6 * W} ${H}">${frames.join('')}</svg>\n`);
// The trail: one frame of the player (facing up), drawn by the particles as fading, shrinking copies.
put('trail.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${critter(0, -90, 0)}</svg>\n`);

// The creeps, three sheets of two frames: `fly.svg`, `swim.svg` and `walk.svg` (Godot's three clips). A creep's
// box is 1.4 x 1.4 units (a circle), so a frame is 36 x 36, the body 36 x 26 across its middle.
// Each faces right (the way it flies) and is the same above and below its middle, so turning it to
// its heading draws it right.
const CW = 36, CH = 36, eyes = '<circle cx="29" cy="10" r="1.8" fill="#fff"/><circle cx="29" cy="16" r="1.8" fill="#fff"/>';
const creep = (i: number, body: string): string => `<g transform="translate(${(i % 2) * CW} 5)">${body}${eyes}</g>`;
const wing = (up: number): string => `<path d="M12 ${1 + up} L20 10 L12 10 Z M12 ${25 - up} L20 16 L12 16 Z" fill="#8ecae6"/>`;
const fish = (dy: number): string => `<path d="M2 ${4 + dy} L11 13 L2 ${22 - dy} Z" fill="#2a9d8f"/>`;
const legs = (d: number): string => `<path d="M${9 + d} 3 L13 8 M18 2 L18 7 M${27 - d} 3 L23 8 M${9 + d} 23 L13 18 M18 24 L18 19 M${27 - d} 23 L23 18" stroke="#3d2c2e" stroke-width="2"/>`;
const creeps = [
  creep(0, `${wing(0)}<ellipse cx="20" cy="13" rx="13" ry="6" fill="#e63946"/>`),
  creep(1, `${wing(5)}<ellipse cx="20" cy="13" rx="13" ry="6" fill="#e63946"/>`),
  creep(2, `${fish(0)}<ellipse cx="21" cy="13" rx="12" ry="9" fill="#52b788"/>`),
  creep(3, `${fish(4)}<ellipse cx="21" cy="13" rx="12" ry="9" fill="#52b788"/>`),
  creep(4, `${legs(0)}<ellipse cx="18" cy="13" rx="13" ry="8" fill="#9b5de5"/>`),
  creep(5, `${legs(3)}<ellipse cx="18" cy="13" rx="13" ry="8" fill="#9b5de5"/>`),
];
['fly', 'swim', 'walk'].forEach((name, i) => put(`${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${2 * CW} ${CH}">${creeps[2 * i]}${creeps[2 * i + 1]}</svg>\n`));

// Sounds: 8 kHz, 8-bit mono PCM .wav, a few kilobytes each.
const RATE = 8000;
const wav = (samples: number[]): Uint8Array => {
  const n = samples.length, out = new Uint8Array(44 + n), v = new DataView(out.buffer);
  const text = (at: number, s: string): void => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + n, true); text(8, 'WAVE');
  text(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  text(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) out[44 + i] = Math.max(0, Math.min(255, Math.round(128 + 127 * samples[i])));
  return out;
};
// A square-ish tone of `sec` seconds whose pitch slides from f0 to f1, fading out at the end.
const tone = (f0: number, f1: number, sec: number, vol: number): number[] => {
  const n = Math.round(sec * RATE), s: number[] = [];
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const f = f0 + ((f1 - f0) * i) / n;
    phase += f / RATE;
    const fade = Math.min(1, (n - i) / (RATE * 0.03), i / (RATE * 0.005));
    s.push((phase % 1 < 0.5 ? 1 : -1) * vol * fade);
  }
  return s;
};
// Game over: a falling slide.
put('gameover.wav', wav([...tone(440, 330, 0.18, 0.5), ...tone(330, 165, 0.4, 0.5)]));
// Music: a two-second loop of eight notes (A minor arpeggio).
const notes = [220, 262, 330, 440, 392, 330, 262, 247];
put('music.wav', wav(notes.flatMap((f) => tone(f, f, 0.25, 0.25))));
