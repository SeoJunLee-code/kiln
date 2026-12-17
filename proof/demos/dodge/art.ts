// Makes every picture and sound of this game. Nothing is copied: run
//   node proof/demos/dodge/art.ts
// and it writes the same files again (no randomness).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const put = (name: string, data: string | Uint8Array): void => writeFileSync(join(here, name), data);

// The player, seen from above: a round critter with two feet, two frames side by side.
const feet = (dy: number): string =>
  `<ellipse cx="11" cy="${9 + dy}" rx="4" ry="3" fill="#1d3557"/><ellipse cx="11" cy="${23 - dy}" rx="4" ry="3" fill="#1d3557"/>`;
const critter = (x: number, dy: number): string =>
  `<g transform="translate(${x} 0)">${feet(dy)}<circle cx="16" cy="16" r="11" fill="#f1c453"/>` +
  `<circle cx="22" cy="12" r="2.5" fill="#1d3557"/><circle cx="22" cy="20" r="2.5" fill="#1d3557"/></g>`;
put('player.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32">${critter(0, 0)}${critter(32, 2)}</svg>\n`);
// The trail: one frame of the player, drawn by the particles as fading, shrinking copies of it.
put('trail.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${critter(0, 0)}</svg>\n`);

// Three creeps, each facing right (the way it flies) and the same above and below its middle,
// so turning it to its heading draws it right.
const creeps: [string, string][] = [
  // a flyer: body and two wings
  ['creep1.svg', `<path d="M10 2 L18 13 L10 13 Z M10 30 L18 19 L10 19 Z" fill="#8ecae6"/><ellipse cx="17" cy="16" rx="12" ry="6" fill="#e63946"/>`],
  // a swimmer: a fish with a tail
  ['creep2.svg', `<path d="M2 6 L10 16 L2 26 Z" fill="#2a9d8f"/><ellipse cx="18" cy="16" rx="12" ry="9" fill="#52b788"/>`],
  // a walker: a beetle with six legs
  ['creep3.svg', `<path d="M8 6 L12 10 M16 4 L16 9 M24 6 L20 10 M8 26 L12 22 M16 28 L16 23 M24 26 L20 22" stroke="#3d2c2e" stroke-width="2"/><ellipse cx="16" cy="16" rx="12" ry="8" fill="#9b5de5"/>`],
];
for (const [name, body] of creeps) {
  put(name, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}<circle cx="25" cy="13" r="1.8" fill="#fff"/><circle cx="25" cy="19" r="1.8" fill="#fff"/></svg>\n`);
}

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
