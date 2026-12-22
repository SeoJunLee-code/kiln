// Sounds and music the engine makes itself: `sound coin:kit/coin music=kit/calm` needs no file. Only a game that names a
// `kit/` sound carries this module (src/build.ts, the part `synth`). Each is worked out once, when the game's sounds are
// loaded, from nothing but its name: numbers from -1 to 1, played as a file's would be.
export const RATE = 22050;

/** One sound: notes that slide `from` -> `to` hertz over `s` seconds, `at` seconds in. wave: 0 sine, 1 triangle, 2 soft square, 3 noise. */
type Note = [at: number, s: number, from: number, to: number, wave: 0 | 1 | 2 | 3, loud: number];
export const SOUNDS: Record<string, Note[]> = {
  coin: [[0, 0.09, 988, 988, 2, 0.5], [0.07, 0.32, 1319, 1319, 2, 0.5]],
  gem: [[0, 0.1, 1047, 1047, 0, 0.5], [0.06, 0.1, 1319, 1319, 0, 0.5], [0.12, 0.35, 1568, 1568, 0, 0.5]],
  jump: [[0, 0.2, 260, 620, 1, 0.8]],
  land: [[0, 0.1, 160, 70, 0, 0.9], [0, 0.05, 900, 300, 3, 0.25]],
  step: [[0, 0.05, 700, 300, 3, 0.35]],
  hit: [[0, 0.16, 420, 90, 2, 0.6], [0, 0.12, 2400, 500, 3, 0.6]],
  shoot: [[0, 0.16, 1200, 240, 2, 0.5]],
  boom: [[0, 0.75, 1500, 90, 3, 1], [0, 0.5, 130, 36, 0, 0.9]],
  power: [[0, 0.1, 440, 554, 2, 0.45], [0.09, 0.1, 554, 659, 2, 0.45], [0.18, 0.34, 659, 880, 2, 0.45]],
  door: [[0, 0.22, 120, 170, 1, 0.8], [0.18, 0.24, 220, 200, 1, 0.6]],
  click: [[0, 0.05, 1400, 900, 1, 0.6]],
  start: [[0, 0.12, 523, 523, 1, 0.6], [0.1, 0.12, 784, 784, 1, 0.6], [0.2, 0.34, 1047, 1047, 1, 0.6]],
  win: [[0, 0.16, 523, 523, 2, 0.4], [0.14, 0.16, 659, 659, 2, 0.4], [0.28, 0.16, 784, 784, 2, 0.4], [0.42, 0.7, 1047, 1047, 2, 0.4], [0.42, 0.7, 659, 659, 1, 0.4]],
  lose: [[0, 0.24, 392, 380, 1, 0.7], [0.22, 0.24, 330, 320, 1, 0.7], [0.44, 0.6, 262, 236, 1, 0.7]],
};

/** A track: beats a minute, the root (a MIDI note), its scale in half tones, four chords (steps of the scale), how busy the tune is, its drums, its wave. */
interface Track { bpm: number; root: number; scale: number[]; chords: number[]; busy: number; drums: number; wave: 0 | 1 | 2; seed: number }
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];
export const TRACKS: Record<string, Track> = {
  calm: { bpm: 84, root: 60, scale: MAJOR, chords: [0, 5, 3, 4], busy: 0.45, drums: 0, wave: 0, seed: 5 },
  happy: { bpm: 126, root: 60, scale: MAJOR, chords: [0, 3, 4, 0], busy: 0.7, drums: 0.7, wave: 1, seed: 11 },
  chase: { bpm: 148, root: 57, scale: MINOR, chords: [0, 5, 2, 6], busy: 0.8, drums: 1, wave: 2, seed: 3 },
  night: { bpm: 96, root: 57, scale: MINOR, chords: [0, 5, 3, 4], busy: 0.5, drums: 0.45, wave: 1, seed: 8 },
  cave: { bpm: 70, root: 50, scale: MINOR, chords: [0, 1, 0, 6], busy: 0.35, drums: 0, wave: 0, seed: 21 },
};

/** A number from 0 to 1 that a whole number always gives. */
const noise = (n: number): number => { let h = Math.imul(n | 0, 374761393) + 1013904223; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Add a note to `out`; past its end it goes on at the start (a loop has no seam). */
function put(out: Float32Array, [at, s, from, to, wave, loud]: Note, long = 1): void {
  const n = Math.floor(s * RATE), i0 = Math.floor(at * RATE), rise = Math.max(1, Math.min(n / 4, RATE * 0.006 * long));
  let phase = 0, held = 0, low = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, f = from + (to - from) * k, was = phase;
    phase += f / RATE;
    // Noise is a new number each half turn, smoothed: its pitch falls as a tone's does.
    if (wave === 3 && Math.floor(phase * 2) !== Math.floor(was * 2)) held = noise(Math.floor(phase * 2)) * 2 - 1;
    low += (held - low) * 0.5;
    const x = phase % 1, sine = Math.sin(2 * Math.PI * x), v = wave === 0 ? sine : wave === 1 ? 1 - 4 * Math.abs(x - 0.5) : wave === 2 ? Math.tanh(3 * sine) * 0.7 : low;
    out[(i0 + i) % out.length] += v * loud * Math.min(1, i / rise) * (1 - k) ** (long > 1 ? 1.2 : 2);
  }
}

/** The sound `name` (without its `kit/`), or null when there is none. */
export function synth(name: string): Float32Array<ArrayBuffer> | null {
  const s = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null, t = Object.hasOwn(TRACKS, name) ? TRACKS[name] : null;
  let out: Float32Array<ArrayBuffer>;
  if (s) {
    out = new Float32Array(Math.ceil(Math.max(...s.map((n) => n[0] + n[1])) * RATE) + 1);
    for (const n of s) put(out, n);
  } else if (t) {
    // Sixteen bars of four beats: the four chords four times over, the tune drawn from the seed; bars 5 to 8 say 1 to 4 again.
    const beat = 60 / t.bpm, bars = 16, hz = (step: number, up = 0): number => 440 * 2 ** ((t.root - 69 + up + t.scale[((step % 7) + 7) % 7] + 12 * Math.floor(step / 7)) / 12);
    out = new Float32Array(Math.round(bars * 4 * beat * RATE));
    let at = 4;
    for (let b = 0; b < bars; b++) {
      const c = t.chords[b % 4], o = b * 4 * beat, said = b >= 4 && b < 8 ? b - 4 : b;
      for (const n of [0, 2, 4]) put(out, [o, 4.4 * beat, hz(c + n), hz(c + n), 0, 0.12], 40);
      for (const q of [0, 1.5, 2, 3]) put(out, [o + q * beat, 0.9 * beat, hz(c, -24), hz(c, -24), 1, 0.34], 2);
      if (said % 4 === 0) at = 4;
      for (let e = 0; e < 8; e++) {
        const r = said * 97 + e * 13 + t.seed * 1009;
        // On the beat a note of the chord, between them a step up or down.
        if (e && noise(r) > t.busy) continue;
        at = e % 4 === 0 ? c + [0, 2, 4, 7][Math.floor(noise(r + 1) * 4)] : Math.max(0, Math.min(11, at + (noise(r + 2) < 0.5 ? -1 : 1)));
        put(out, [o + (e * beat) / 2, beat * (e % 4 === 0 ? 1.1 : 0.7), hz(at, 12), hz(at, 12), t.wave, 0.22], 2);
      }
      if (t.drums) for (let q = 0; q < 8; q++) {
        if (q % 4 === 0) put(out, [o + (q * beat) / 2, 0.16, 130, 45, 0, 0.6 * t.drums]);
        if (q % 4 === 2) put(out, [o + (q * beat) / 2, 0.12, 5000, 2500, 3, 0.4 * t.drums]);
        put(out, [o + (q * beat) / 2, 0.035, 10000, 9000, 3, 0.16 * t.drums]);
      }
    }
  } else return null;
  // As loud as a sound may be without being cut: its peak at 0.8.
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.8 / peak;
  return out;
}

/** The page's sound button, at the right edge of the game, kept as it was set from scene to scene, and quiet while the page is hidden. `toggle` turns the sound off or on, and says whether it is off. */
export function hush(ctx: AudioContext, stage: HTMLElement, toggle: () => boolean): void {
  if (document.getElementById('hush')) return;
  const b = document.createElement('button');
  b.id = 'hush';
  b.type = 'button';
  b.style.cssText = 'position:absolute;right:0;top:50%;width:44px;height:44px;margin-top:-22px;border:6px solid transparent;border-radius:50%;padding:0;background:#140e26a0 padding-box;color:#fff;font:20px/1 system-ui;opacity:.75;cursor:pointer;z-index:2;touch-action:manipulation';
  const say = (off: boolean): void => { b.textContent = off ? '\u2715\u266a' : '\u266a'; b.setAttribute('aria-label', off ? 'Sound on' : 'Sound off'); b.setAttribute('aria-pressed', String(off)); };
  // Each scene is a page of its own: what was chosen in the one before is in the tab's storage.
  const KEY = 'kiln hush', set = (off: boolean): void => { say(off); try { sessionStorage.setItem(KEY, off ? '1' : ''); } catch { /* storage refused: it lasts the scene */ } };
  say(false);
  try { if (sessionStorage.getItem(KEY)) say(toggle()); } catch { /* as above */ }
  // The keys stay the game's: the button does not keep the focus, so space and enter do not press it again.
  b.onclick = () => { set(toggle()); b.blur(); };
  b.onpointerdown = (e) => e.stopPropagation();
  stage.append(b);
  document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
}
