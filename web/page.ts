// A game of one file (src/page/kit.ts) as its player has it: a 2D canvas over a 3D one, keys, mouse and touch, sound, sixty steps a second
// whatever the screen does. The same kit and the same bits as headless; only the pen is a real one.
import { makeRenderer3 } from './gl.ts';
import type { Box3, Renderer3 } from './mesh.ts';
import type { Backend } from '../src/physics.ts';
import { H, keyOf, Kit, lineOf, stateOf, W } from '../src/page/kit.ts';
import type { Eye, Meshes, Mouse, Solid } from '../src/page/kit.ts';
import { rgba } from '../src/page/pen.ts';
import { ready } from '../src/page/words.ts';

/** Triangles, six numbers a corner, of a turned outline: smooth round it, and along it where it bends by less than 50 degrees. */
export function turnedMesh(profile: number[][], sides = 40): Float32Array {
  const out: number[] = [], r = Math.max(...profile.map((p) => p[0])) || 1, lo = Math.min(...profile.map((p) => p[1])), hi = Math.max(...profile.map((p) => p[1]));
  const n = profile.slice(1).map(([x, y], i) => { const dx = (x - profile[i][0]) / r / 2, dy = (y - profile[i][1]) / (hi - lo || 1), l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
  const mix = (a: number[], b: number[] | undefined): number[] => { if (!b || a[0] * b[0] + a[1] * b[1] < 0.64) return a; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  const at = (i: number, a: number, m: number[]): number[] => { const c = Math.cos(a), s = Math.sin(a), q = profile[i][0] / r / 2; return [0.5 + q * c, 0.5 - ((profile[i][1] - lo) / (hi - lo || 1) - 0.5), 0.5 + q * s, m[0] * c, -m[1], m[0] * s]; };
  for (let i = 0; i + 1 < profile.length; i++) for (let k = 0; k < sides; k++) {
    const a = (2 * Math.PI * k) / sides, b = (2 * Math.PI * (k + 1)) / sides, m0 = mix(n[i], n[i - 1]), m1 = mix(n[i], n[i + 1]), p = at(i, a, m0), q = at(i, b, m0), s = at(i + 1, b, m1), t = at(i + 1, a, m1);
    out.push(...p, ...t, ...s, ...p, ...s, ...q);
  }
  return new Float32Array(out);
}

/** Draws the solids of a frame. The renderer has y down, the game up. */
export function solidsOn(canvas: HTMLCanvasElement): (solids: Solid[], eye: Eye | undefined, meshes: Meshes) => void {
  let gl: Renderer3 | null | undefined; const have = new Set<string>();
  return (solids, eye, meshes) => {
    canvas.style.visibility = eye ? 'visible' : 'hidden'; if (!eye) return;
    gl ??= makeRenderer3(canvas); if (!gl) throw new Error('this browser has no WebGL 2');
    for (const [name, profile] of meshes) if (!have.has(name)) { have.add(name); gl.addMesh(name, turnedMesh(profile)); }
    const color = (s: string): number[] => rgba(s).slice(0, 3).map((v) => v / 255);
    const boxes: Box3[] = solids.map((s) => ({ p: [s.p[0] - s.size[0] / 2, -s.p[1] - s.size[1] / 2, s.p[2] - s.size[2] / 2], s: s.size, color: color(s.color), mesh: s.mesh, q: s.rot && [-s.rot[0], s.rot[1], -s.rot[2], s.rot[3]] }));
    boxes.sort((a, b) => ((a.mesh ?? '') < (b.mesh ?? '') ? -1 : (a.mesh ?? '') > (b.mesh ?? '') ? 1 : 0));
    const sky = color(eye.sky), look = eye.look;
    gl.draw(boxes, [eye.at[0], -eye.at[1], eye.at[2], 90], [look[0], -look[1], look[2]], eye.fov, [], [...sky, 1]);
  };
}

/** The two canvases in a box that keeps the shape of the view. */
export function stage(): { front: HTMLCanvasElement; back: HTMLCanvasElement; size: () => number } {
  document.body.style.cssText = 'margin:0;height:100vh;background:#000;overflow:hidden;display:grid;place-items:center;touch-action:none;user-select:none';
  const box = document.createElement('div'), front = document.createElement('canvas'), back = document.createElement('canvas');
  box.style.cssText = `position:relative;width:min(100vw,${(100 * W) / H}vh);aspect-ratio:${W}/${H}`;
  for (const c of [back, front]) { c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; box.append(c); }
  document.body.append(box);
  return { front, back, size: () => { const k = Math.max(0.25, (box.clientWidth / W) * devicePixelRatio), w = Math.round(W * k), h = Math.round(H * k); if (front.width !== w) { front.width = w; front.height = h; } return front.width / W; } };
}

export async function play(src: string, backend?: () => Promise<Backend>): Promise<void> {
  const { front, back, size } = stage(), real = front.getContext('2d')!, solids = solidsOn(back), code = ready(src, false), three = code.words.some((w, i) => w.t === 'camera' && code.words[i + 1]?.t === '(' && code.words[i - 1]?.t !== 'function');
  let k = size(), kit: Kit; const asked = new URLSearchParams(location.search), seed = Number(asked.get('seed')) || crypto.getRandomValues(new Uint32Array(1))[0], ended = (e: unknown): void => { const line = lineOf(e, code); document.body.dataset.error = `game.js:${line} ${(e as Error).message}`; console.error(`game.js:${line} ${(e as Error).stack ?? e}`); real.setTransform(k, 0, 0, k, 0, 0); real.fillStyle = '#fff'; real.font = '16px monospace'; real.textAlign = 'left'; real.fillText(`game.js:${line} ${(e as Error).message}`, 20, 30, W - 40); throw e; };
  // The game's own transforms begin at its pixels, whatever the screen has.
  const pen = new Proxy(real, { get: (c, n) => { if (n === 'reset') return () => { c.reset(); c.setTransform(k, 0, 0, k, 0, 0); }; if (n === 'resetTransform') return () => c.setTransform(k, 0, 0, k, 0, 0); if (n === 'setTransform') return (...m: number[]) => { c.setTransform(k, 0, 0, k, 0, 0); if (m.length === 6) c.transform(...m as [number, number, number, number, number, number]); else if (m[0]) { const o = m[0] as unknown as DOMMatrix; c.transform(o.a, o.b, o.c, o.d, o.e, o.f); } }; const v = Reflect.get(c, n, c) as unknown; return typeof v === 'function' ? v.bind(c) : v; }, set: (c, n, v) => Reflect.set(c, n, v, c) }) as CanvasRenderingContext2D;
  let audio: AudioContext | undefined;
  const beep = (freq: number, secs: number, type: string, loud: number): void => { try { if (!audio) return; const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.type = type as OscillatorType; o.frequency.value = freq; g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.001, t + secs); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + secs); } catch { /* a page without sound */ } };
  const store = ((): Storage => { try { localStorage.setItem('kiln', '1'); localStorage.removeItem('kiln'); return localStorage; } catch { const m = new Map<string, string>(); return { getItem: (n: string) => m.get(n) ?? null, setItem: (n: string, v: string) => { m.set(n, String(v)); }, removeItem: (n: string) => { m.delete(n); } } as unknown as Storage; } })();
  try { kit = new Kit(code, { ctx: pen, seed, store, beep, backend: backend && await backend() }, three); } catch (e) { ended(e); return; }
  const down = new Set<string>(), hit = new Set<string>(), m: Mouse = { x: W / 2, y: H / 2, on: false, hit: false, up: false };
  const wake = (): void => { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* without sound */ } };
  addEventListener('keydown', (e) => { const n = keyOf(e.key); if (/^(left|right|up|down|space|enter|tab|backspace)$/.test(n) && !e.ctrlKey && !e.metaKey) e.preventDefault(); wake(); if (!e.repeat && !down.has(n)) { down.add(n); hit.add(n); } });
  addEventListener('keyup', (e) => { down.delete(keyOf(e.key)); }); addEventListener('blur', () => { down.clear(); m.on = false; });
  const place = (e: PointerEvent): void => { const r = front.getBoundingClientRect(); m.x = ((e.clientX - r.left) / r.width) * W; m.y = ((e.clientY - r.top) / r.height) * H; };
  addEventListener('pointermove', place); addEventListener('pointerdown', (e) => { place(e); wake(); m.on = m.hit = true; }); addEventListener('pointerup', (e) => { place(e); m.on = false; m.up = true; }); addEventListener('contextmenu', (e) => e.preventDefault());
  let last: number | undefined, owed = 0;
  const step = (): void => { kit.step(down, hit, m); hit.clear(); m.hit = m.up = false; }, paint = (): void => { k = size(); kit.draw(); solids(kit.solids, kit.eye, kit.meshes); };
  const frame = (now: number): void => {
    try { owed += last === undefined ? 1 : Math.min(15, (now - last) * 0.06); last = now; let any = false; while (owed > 0.999) { step(); owed -= 1; any = true; } if (owed < 0) owed = 0; if (any) paint(); } catch (e) { ended(e); }
    requestAnimationFrame(frame);
  };
  // `?steps=N`: goes so far at once and stands there, for whoever compares it with a run without a browser.
  if (asked.has('steps')) { const marks: [string, number, number][] = []; try { for (const w of (asked.get('keys') ?? '').split(',').filter(Boolean)) { const [n, a, b] = w.split(':'); marks.push([n, Number(a), Number(b)]); } for (let i = 1; i <= Number(asked.get('steps')); i++) { for (const [n, a, b] of marks) { if (i === a) { down.add(n); hit.add(n); } if (i === b) down.delete(n); } step(); } paint(); document.body.dataset.state = stateOf(kit); } catch (e) { ended(e); } return; }
  try { paint(); } catch (e) { ended(e); }
  requestAnimationFrame(frame);
}
/** Paint kept calls again: how a picture of a moment is made for one who looks (src/page/go.ts). */
export function again(c: CanvasRenderingContext2D, calls: [string, ...unknown[]][]): void {
  const fades = new Map<number, CanvasGradient>(), base = c.getTransform();
  for (const [n, ...a] of calls) {
    if (n === '=') (c as unknown as Record<string, unknown>)[a[0] as string] = (a[1] as { fade?: number })?.fade ? fades.get((a[1] as { fade: number }).fade) : a[1];
    else if (n === 'stop') fades.get(a[0] as number)!.addColorStop(a[1] as number, a[2] as string);
    else if (n === 'linear' || n === 'radial' || n === 'conic') { const g = a.slice(1) as [number, number, number, number, number, number]; fades.set(a[0] as number, n === 'linear' ? c.createLinearGradient(g[0], g[1], g[2], g[3]) : n === 'radial' ? c.createRadialGradient(...g) : c.createConicGradient(g[0], g[1], g[2])); } else if (n === 'reset') { c.setTransform(base); c.globalAlpha = 1; } else if (n === 'setTransform') { c.setTransform(base); c.transform(...a as [number, number, number, number, number, number]); } else if (n === 'resetTransform') c.setTransform(base); else (c as unknown as Record<string, (...x: unknown[]) => void>)[n](...a);
  }
}
