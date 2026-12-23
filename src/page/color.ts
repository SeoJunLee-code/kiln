// Colours as a canvas is told them, read as numbers.
const NAMED: Record<string, string> = { black: '#000', white: '#fff', red: '#f00', green: '#008000', blue: '#00f', yellow: '#ff0', orange: '#ffa500', cyan: '#0ff', magenta: '#f0f', gray: '#808080', grey: '#808080', silver: '#c0c0c0', purple: '#800080', brown: '#a52a2a', pink: '#ffc0cb', gold: '#ffd700', lime: '#0f0', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', darkgray: '#a9a9a9', lightgray: '#d3d3d3', dimgray: '#696969', whitesmoke: '#f5f5f5', transparent: '#0000' };
const known = new Map<string, [number, number, number, number]>();
/** A colour as red, green, blue (0 to 255) and how solid it is (0 to 1). One this does not know is a grey. */
export function rgba(s: string): [number, number, number, number] {
  const had = known.get(s); if (had) return had;
  let out: [number, number, number, number] = [128, 128, 128, 1];
  const t = NAMED[s.trim().toLowerCase()] ?? s.trim().toLowerCase(), hex = /^#([\da-f]{3,8})$/.exec(t), f = /^(rgb|hsl)a?\(([^)]*)\)/.exec(t);
  if (hex) { const h = hex[1].length < 5 ? [...hex[1]].map((c) => c + c).join('') : hex[1]; out = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1) as typeof out; } else if (f) {
    const v = f[2].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? (parseFloat(x) / 100) * (f[1] === 'rgb' ? 255 : 1) : parseFloat(x))), a = v[3] === undefined ? 1 : /%\s*$/.test(f[2]) && f[1] === 'rgb' ? v[3] / 255 : v[3];
    if (f[1] === 'rgb') out = [v[0], v[1], v[2], a]; else { const [h, sat, l] = v, k = (n: number): number => (n + h / 30) % 12, g = (n: number): number => 255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))); out = [g(0), g(8), g(4), a]; }
  }
  known.set(s, out); return out;
}
/** Hue in degrees, and how far from grey (0 to 1). */
export const hueOf = ([r, g, b]: number[]): [number, number] => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; return [d ? ((hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) : 0, hi ? d / hi : 0]; };
