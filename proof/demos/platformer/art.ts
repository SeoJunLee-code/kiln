// Makes every picture and sound of the platformer. Nothing is copied: run
//   node proof/demos/platformer/art.ts
// and it writes the same files again (no randomness: the noise is a fixed sequence).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const put = (name: string, data: string | Uint8Array): void => writeFileSync(join(here, name), data);
const svg = (w: number, h: number, body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

// The robot: a box 0.75 x 0.9 units, so a frame is 30 x 36. Eight frames side by side, facing right
// (the engine mirrors the sheet when it goes left). Clips: idle 0-1 (the eye blinks), run 2-5 (the
// legs swing), jump 6 (arms up), fall 7 (arms out).
const RW = 30, RH = 36;
const robot = (i: number, legs: [number, number], arms: number, eye: number): string => {
  const [a, b] = legs;
  return `<g transform="translate(${i * RW} 0)">` +
    `<path d="M15 26 L${15 + a} 35 M15 26 L${15 + b} 35" stroke="#36454f" stroke-width="4" stroke-linecap="round"/>` +
    `<path d="M7 16 L${2} ${16 + arms} M23 16 L28 ${16 + arms}" stroke="#36454f" stroke-width="3" stroke-linecap="round"/>` +
    `<rect x="6" y="11" width="18" height="16" rx="3" fill="#b0c4de"/>` +
    `<rect x="7" y="1" width="18" height="11" rx="4" fill="#d6e2f0"/>` +
    `<rect x="17" y="${5 + (eye ? 0 : 1)}" width="5" height="${eye ? 3 : 1}" fill="#1e90ff"/>` +
    `<rect x="11" y="15" width="8" height="3" fill="#ff8c00"/></g>`;
};
put('robot.svg', svg(8 * RW, RH, [
  robot(0, [-4, 4], 5, 1), robot(1, [-4, 4], 5, 0),
  robot(2, [-6, 3], 3, 1), robot(3, [-2, 1], 5, 1), robot(4, [3, -6], 3, 1), robot(5, [1, -2], 5, 1),
  robot(6, [-5, 2], -8, 1), robot(7, [-6, 6], 0, 1),
].join('')));

// The crawler: a box 0.8 x 0.7 (a capsule on its side), a frame 32 x 28; the clip walk, two frames.
const CW = 32, CH = 28;
const crawler = (i: number, d: number): string => `<g transform="translate(${i * CW} 0)">` +
  `<path d="M${6 + d} 27 L9 20 M${16 - d} 27 L16 20 M${26 + d} 27 L23 20" stroke="#5a1e1e" stroke-width="3" stroke-linecap="round"/>` +
  `<ellipse cx="16" cy="14" rx="15" ry="10" fill="#e5533d"/>` +
  `<circle cx="24" cy="11" r="3" fill="#fff"/><circle cx="25" cy="11" r="1.5" fill="#000"/></g>`;
put('crawler.svg', svg(2 * CW, CH, crawler(0, 0) + crawler(1, 3)));

// The coin: a circle 0.5 across, a frame 20 x 20; the clip spin, six frames of a turning disc.
const coin = (i: number, rx: number): string => `<g transform="translate(${i * 20} 0)"><ellipse cx="10" cy="10" rx="${rx}" ry="9" fill="#ffd700" stroke="#b8860b" stroke-width="1.5"/></g>`;
put('coin.svg', svg(120, 20, [9, 6, 2, 1, 2, 6].map((rx, i) => coin(i, rx)).join('')));

// A spark for the bursts and a block for the walls.
put('spark.svg', svg(16, 16, '<path d="M8 0 L10 6 L16 8 L10 10 L8 16 L6 10 L0 8 L6 6 Z" fill="#fff4b0"/>'));
const block = (top: string, side: string): string => svg(32, 32,
  `<rect width="32" height="32" fill="${side}"/><rect width="32" height="6" fill="${top}"/>` +
  '<path d="M0 16 H32 M16 6 V16 M8 16 V32 M24 16 V32" stroke="#00000033" stroke-width="2"/>');
put('grass.svg', block('#7cb342', '#6b4f2a'));
put('stone.svg', block('#9aa5b1', '#5a6470'));
put('clay.svg', block('#d2a26b', '#8a5a2b'));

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
    phase += (f0 + ((f1 - f0) * i) / n) / RATE;
    const fade = Math.min(1, (n - i) / (RATE * 0.03), i / (RATE * 0.005));
    s.push((phase % 1 < 0.5 ? 1 : -1) * vol * fade);
  }
  return s;
};
// Noise that fades out over `sec` seconds, from a fixed sequence (the same bytes every run).
const noise = (sec: number, vol: number): number[] => {
  const n = Math.round(sec * RATE), s: number[] = [];
  let x = 12345;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    s.push(((x >>> 16) / 32768 - 1) * vol * (1 - i / n));
  }
  return s;
};
// The jump (the second jump plays it at pitch 1.5, as Godot's), a shot, a coin, a crawler blown up,
// the robot hurt, and a looping tune.
put('jump.wav', wav(tone(300, 600, 0.12, 0.4)));
put('shoot.wav', wav(tone(900, 300, 0.08, 0.3)));
put('coin.wav', wav([...tone(988, 988, 0.06, 0.3), ...tone(1319, 1319, 0.18, 0.3)]));
put('explode.wav', wav(noise(0.35, 0.6)));
put('hurt.wav', wav(tone(200, 80, 0.25, 0.5)));
const notes = [262, 330, 392, 330, 294, 349, 440, 349];
put('music.wav', wav(notes.flatMap((f) => tone(f, f, 0.25, 0.2))));
