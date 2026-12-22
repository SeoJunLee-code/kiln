// Samples and music: the part of the player that a scene with a `sound` component asks
// for. Nothing here touches the simulation; a game without `sound` ships without this file.
//
// A sample is `EVENT:FILE` and may say more after its file: `@0.5` its volume, `^1.5` its
// pitch (the rate it plays at), `~0.1` a spread of pitch drawn from the event's tick (the same
// every replay), `#ui` the bus it goes through, and `!` that it sounds from where the event's
// entity is: panned left or right of the view and quieter away from it. `tracks` changes the
// looping track on an event (`EVENT:-` stops it), over `fade` seconds; a scene's music fades
// in over them too, and out when the scene is left. `buses=NAME:VOL,...` are volumes of their
// own, under the sample volume `vol`. All of that is marked `mix` (src/build.ts): a game whose sound
// line names none of it goes without it, and plays each sample as it is and loops one track.
import { ONE } from '../src/fx.ts';
import type { World } from '../src/world.ts';

/** How a positional sample is heard: -1 (left) .. 1 (right), and a share of its volume. */
export interface Place { pan: number; gain: number }
/** One sample as its pair says. */
export interface Sample { file: string; vol: number; pitch: number; spread: number; bus: string; placed: boolean }
/** What one start of a file was, for checks. */
export interface Start { file: string; rate: number; pan: number; gain: number; bus: string }

export interface Sounds {
  /** Play what this event asks for: its sample (placed by `where` when the sample is positional) and its track. */
  play(event: string, tick?: number, where?: () => Place | null): void;
  mute(off: boolean): void;
  /** Fade everything out over `s` seconds (the scene is being left). */
  leave(s: number): void;
  /** How a positional sample from entity `name` is heard; `whole` is the scene's rectangle, the view without a camera. */
  place(w: World, name: string, whole: { x: number; w: number }): Place | null;
  /** The looping track and how far into it it is, for the next scene to go on with. */
  music(): { file: string; at: number } | null;
  /** Files started so far, in order (for checks). */
  played: string[];
  /** Each start with its rate, pan, volume and bus (for checks). */
  starts: Start[];
  /** Under `play`: files of the game saved again (their addresses). What plays next has the new sound, and the track that plays goes on with it. */
  renew?(files: Set<string>): Promise<void>;
  /** Settles when every file has arrived (or failed) and the music has started. */
  ready: Promise<void>;
}

/** The samples of a sound line's `on`, by event; or what is wrong with a pair. */
export function samplesOf(on: string): Map<string, Sample> | string {
  const out = new Map<string, Sample>();
  for (const pair of on.split(',').filter(Boolean)) {
    const m = /^([\w-]+):([\w./-]+?)((?:[@^~][\d.]+|#[\w-]+|!)*)$/.exec(pair);
    if (!m) return `'${pair}', which is not EVENT:FILE`;
    const s: Sample = { file: m[2]/*mix*/, vol: 1, pitch: 1, spread: 0, bus: '', placed: false/*/mix*/ } as Sample;
    /*mix*/for (const [, k, v] of m[3].matchAll(/([@^~#!])([\w.-]*)/g)) {
      if (k === '!') s.placed = true;
      else if (k === '#') s.bus = v;
      else if (!/^\d*\.?\d+$/.test(v)) return `'${pair}', whose ${k}${v} is not a number`;
      else if (k === '@') s.vol = +v;
      else if (k === '^') s.pitch = +v;
      else s.spread = +v;
    }
    if (!s.pitch) return `'${pair}', whose pitch is 0`;/*/mix*/
    out.set(m[1], s);
  }
  return out;
}

/*mix*/
/** `EVENT:FILE` or `EVENT:-` pairs of `tracks`, and `NAME:VOL` pairs of `buses`. */
const pairs = (text: string): [string, string][] => text.split(',').filter(Boolean).map((p) => [p.slice(0, p.indexOf(':')), p.slice(p.indexOf(':') + 1)]);

/** 0..1 from an event and a tick: the same spread of pitch every replay. */
const noise = (name: string, tick: number): number => {
  let h = 2166136261 ^ tick;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * How a positional sample sounds from entity `name`: panned by where it is across the view, and
 * quieter the further it is outside it (silent a view's width away). The view is the 2D camera's,
 * or the whole scene; over a 3D view, a band 20 units wide across the eye's entity, turned with it.
 */
function place(w: World, name: string, whole: { x: number; w: number }): Place | null {
  const id = name ? w.ids.get(name) : undefined;
  if (id === undefined || !w.has(id, 'pos')) return null;
  const mid = (i: number): number[] => { const p = w.get(i, 'pos')!, b = w.get(i, 'box'); return ['x', 'y', 'z'].map((k, n) => ((p[k] as number) + (((b?.['whd'[n]] as number) ?? 0) / 2)) / ONE); };
  const at = mid(id), eye = w.query('eye', 'pos')[0], cam = w.query('camera', 'pos')[0];
  let off: number, half: number;
  if (eye !== undefined) {
    const e = mid(eye), t = ((w.get(eye, 'eye')!.turn as number) / ONE) * (Math.PI / 180);
    off = (at[0] - e[0]) * Math.cos(t) - (at[2] - e[2]) * Math.sin(t);
    half = 10;
  } else if (cam !== undefined) {
    off = at[0] - mid(cam)[0];
    half = (w.get(cam, 'camera')!.w as number) / ONE / 2;
  } else {
    off = at[0] - (whole.x + whole.w / 2);
    half = whole.w / 2;
  }
  const out = Math.max(0, Math.abs(off) - half);
  return { pan: Math.max(-1, Math.min(1, off / half)), gain: Math.max(0, 1 - out / (2 * half)) };
}
/*/mix*/

/** `c` is the sound component; `from` the track the scene before left playing. Works on any context, also one that renders to a buffer. */
export function makeSounds(ctx: BaseAudioContext, base: URL, c: Record<string, number | string>/*mix*/, from?: { file: string; at: number } | null/*/mix*/): Sounds {
  const out = ctx.createGain(), sfx = ctx.createGain(), mus = ctx.createGain();
  sfx.gain.value = (c.vol as number) / ONE;
  mus.gain.value = (c.mvol as number) / ONE;
  sfx.connect(out);
  mus.connect(out);
  out.connect(ctx.destination);
  const buffers = new Map<string, AudioBuffer>(), played: string[] = [];
  const load = async (file: string): Promise<void> => {
    try {
      // `kit/NAME`: made here (web/synth.ts, the part `synth`), no file.
      /*synth*/if (file.startsWith('kit/')) {
        const { RATE, synth } = await import('./synth.ts'), made = synth(file.slice(4));
        if (!made) throw new Error('the kit has no such sound');
        const b = ctx.createBuffer(1, made.length, RATE);
        b.copyToChannel(made, 0);
        return void buffers.set(file, b);
      }/*/synth*/
      const r = await fetch(new URL(file, base));
      if (!r.ok) throw new Error(`${r.status}`);
      buffers.set(file, await ctx.decodeAudioData(await r.arrayBuffer()));
    } catch (e) {
      // Reported, so a check sees it; the event is then silent.
      console.error(`sound ${file}: ${(e as Error).message}`);
    }
  };
  const start = (file: string, to: AudioNode, loop = false/*mix*/, rate = 1, at = 0/*/mix*/): AudioBufferSourceNode | undefined => {
    const buffer = buffers.get(file);
    if (!buffer) return;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = loop;
    /*mix*/s.playbackRate.value = rate;/*/mix*/
    s.connect(to);
    s.start(/*mix*/0, at % buffer.duration/*/mix*/);
    played.push(file);
    /*mix*/return s;/*/mix*/
  };
  const got = samplesOf(c.on as string), samples = typeof got === 'string' ? (/*mix*/console.error(`sound: ${got}`), /*/mix*/new Map<string, Sample>()) : got;
  /*mix*/
  const fade = ((c.fade as number) ?? 0) / ONE, starts: Start[] = [];
  const buses = new Map(pairs((c.buses as string) ?? '').map(([n, v]) => {
    const g = ctx.createGain();
    g.gain.value = Number(v) || 0;
    g.connect(sfx);
    return [n, g] as const;
  }));
  const tracks = new Map(pairs((c.tracks as string) ?? ''));

  // The looping track: its source, its own gain (for fades), its file and when it began.
  let now: { src: AudioBufferSourceNode; gain: GainNode; file: string; began: number } | null = null;
  const ramp = (g: GainNode, to: number, s: number): void => {
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    if (s > 0) g.gain.linearRampToValueAtTime(to, t + s);
    else g.gain.setValueAtTime(to, t);
  };
  /** Change the looping track to `file` ('' or '-': none), fading over `s` seconds; the same file goes on. */
  const track = (file: string, s: number, at = 0): void => {
    if (file === '-') file = '';
    if (now?.file === file) return;
    if (now) {
      const was = now;
      ramp(was.gain, 0, s);
      was.src.stop(ctx.currentTime + s);
      now = null;
    }
    if (!file) return;
    const gain = ctx.createGain();
    gain.gain.value = s > 0 ? 0 : 1;
    gain.connect(mus);
    const src = start(file, gain, true, 1, at);
    if (!src) return;
    if (s > 0) ramp(gain, 1, s);
    now = { src, gain, file, began: ctx.currentTime - at };
  };
  /*/mix*/

  const music = c.music as string;
  // Each file once: the samples', the music and (`mix`) the tracks'.
  const ready = Promise.all([...new Set([...samples.values()].map((s) => s.file).concat(music || [])/*mix*/.concat([...tracks.values()].filter((f) => f !== '-'))/*/mix*/)].map(load)).then(() => {
    // The track the scene before was playing goes on where it was, without a fade.
    /*mix*/if (music) return from?.file === music ? track(music, 0, from.at) : track(music, fade);/*/mix*/
    if (music) start(music, mus, true);
  });
  return {
    play: (event/*mix*/, tick = 0, where/*/mix*/) => {
      /*mix*/const t = tracks.get(event);
      if (t !== undefined) track(t, fade);/*/mix*/
      const s = samples.get(event);
      /*mix*/if (s) {
        const place = s.placed ? where?.() ?? null : null;
        const rate = s.pitch * (s.spread ? 1 + (noise(event, tick) * 2 - 1) * s.spread : 1);
        let to: AudioNode = buses.get(s.bus) ?? sfx;
        const gain = s.vol * (place?.gain ?? 1), pan = place?.pan ?? 0;
        if (gain !== 1) { const g = ctx.createGain(); g.gain.value = gain; g.connect(to); to = g; }
        if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(to); to = p; }
        if (start(s.file, to, false, rate)) starts.push({ file: s.file, rate, pan, gain, bus: s.bus });
        return;
      }/*/mix*/
      if (s) start(s.file, sfx);
    },
    mute: (off) => { out.gain.value = off ? 0 : 1; },
    /*mix*/leave: (s) => ramp(out, 0, s),
    place,
    music: () => now && { file: now.file, at: ctx.currentTime - now.began },
    starts,/*/mix*/
    played,
    ready,
    /*play*/
    renew: async (files) => {
      const mine = [...buffers.keys()].filter((f) => files.has(new URL(f, base).href));
      await Promise.all(mine.map(load));
      // The track that plays goes on where it was, with the new sound.
      if (now && mine.includes(now.file)) { const { src, file, began } = now; src.stop(); now = null; track(file, 0, ctx.currentTime - began); }
    },
    /*/play*/
  };
}
