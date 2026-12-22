// What a picture file looks like from afar, without a browser: its main colour and its colours on a 16 x 16 grid, for the
// display list (src/screen.ts). A PNG is read; an SVG's shapes are followed (their paths, strokes, groups, transforms and
// gradients), so that a hole in a picture is a hole in the list too, and what is behind it is seen.
import { readFileSync } from 'node:fs';
import { decodePng } from './png.ts';
import { alphaOf, css, mixed } from './screen.ts';
import type { ImagePart } from './screen.ts';

const N = 16;
interface Look { color: string; grid: string[] }

/** The look of a picture, or of one frame of a sheet of them (`part`). Undefined when the file cannot be read. */
export function imageLook(file: string, part?: ImagePart): Look | undefined {
  try {
    const bytes = readFileSync(file);
    const at = /\.png$/i.test(file) ? png(bytes, part) : /\.svg$/i.test(file) ? svg(bytes.toString('utf8'), part) : undefined;
    if (!at) return undefined;
    const grid: string[] = [], n = new Map<string, number>();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const c = at(i, j);
      grid.push(c);
      if (c !== 'transparent') n.set(c, (n.get(c) ?? 0) + 1);
    }
    if (!n.size) return undefined;
    // A picture of few colours is its commonest; one of many (a photograph, a gradient) their mean.
    const [top, most] = [...n].sort((a, b) => b[1] - a[1])[0], all = [...n.values()].reduce((a, b) => a + b, 0);
    return { color: most >= all / 8 ? top : hex([0, 1, 2].map((k) => [...n].reduce((s, [c, m]) => s + rgb(c)[k] * m, 0) / all)), grid };
  } catch { return undefined; }
}

const hex = (c: number[]): string => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const rgb = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

function png(bytes: Buffer, part: ImagePart = { at: 0, cols: 1, rows: 1 }): (i: number, j: number) => string {
  const p = decodePng(bytes), w = p.width / part.cols, h = p.height / part.rows, left = (part.at % part.cols) * w, top = Math.floor(part.at / part.cols) * h;
  return (i, j) => {
    const x0 = Math.floor(left + (i * w) / N), y0 = Math.floor(top + (j * h) / N), x1 = Math.max(x0 + 1, Math.floor(left + ((i + 1) * w) / N)), y1 = Math.max(y0 + 1, Math.floor(top + ((j + 1) * h) / N)), sum = [0, 0, 0];
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = (y * p.width + x) * 4; if (p.rgba[k + 3] > 127) { for (let c = 0; c < 3; c++) sum[c] += p.rgba[k + c]; n++; } }
    // Half of the cell or more is there.
    return 2 * n >= (x1 - x0) * (y1 - y0) ? hex(sum.map((v) => v / n)) : 'transparent';
  };
}

// ---- SVG ----

type M = [number, number, number, number, number, number];
const times = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const numbers = (s: string): number[] => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

function transform(s: string | undefined): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  for (const [, name, arg] of (s ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = numbers(arg), a = ((n[0] ?? 0) * Math.PI) / 180;
    if (name === 'translate') m = times(m, [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]);
    else if (name === 'scale') m = times(m, [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]);
    else if (name === 'rotate') m = times(times(times(m, [1, 0, 0, 1, n[1] ?? 0, n[2] ?? 0]), [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), [1, 0, 0, 1, -(n[1] ?? 0), -(n[2] ?? 0)]);
    else if (name === 'skewX') m = times(m, [1, 0, Math.tan(a), 1, 0, 0]);
    else if (name === 'skewY') m = times(m, [1, Math.tan(a), 0, 1, 0, 0]);
    else if (name === 'matrix' && n.length === 6) m = times(m, n as M);
  }
  return m;
}

/** A path as lines: each piece of it a list of x, y; whether it is closed only matters to a stroke. */
function path(d: string): { pts: number[]; shut: boolean }[] {
  const out: { pts: number[]; shut: boolean }[] = [];
  let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, was = '', now: { pts: number[]; shut: boolean } | undefined;
  const line = (a: number, b: number): void => { if (!now) out.push((now = { pts: [x, y], shut: false })); now.pts.push(a, b); x = a; y = b; };
  const curve = (p: number[]): void => { const x0 = x, y0 = y; for (let i = 1; i <= 10; i++) { const t = i / 10, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; line(k[0] * x0 + k[1] * p[0] + k[2] * p[2] + k[3] * p[4], k[0] * y0 + k[1] * p[1] + k[2] * p[3] + k[3] * p[5]); } };
  for (const [, c, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const C = c.toUpperCase(), rel = c !== C, size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[C]!;
    if (C === 'Z') { if (now) now.shut = true; now = undefined; x = sx; y = sy; was = C; continue; }
    // The two flags of an arc may be written with no space after them.
    const n = C === 'A' ? [...rest.matchAll(/([-+.\de]+)[\s,]+([-+.\de]+)[\s,]+([-+.\de]+)[\s,]+([01])[\s,]*([01])[\s,]*([-+]?[.\d]+)[\s,]*([-+]?[.\d]+)/gi)].flatMap((m) => m.slice(1).map(Number)) : numbers(rest);
    for (let i = 0; i + size <= n.length; i += size) {
      const q = n.slice(i, i + size), ax = rel ? x : 0, ay = rel ? y : 0, p = C === 'H' ? [q[0] + ax] : C === 'V' ? [q[0] + ay] : q.map((v, k) => v + (k % 2 ? ay : ax));
      if (C === 'M' && i === 0) { x = sx = p[0]; y = sy = p[1]; now = undefined; } else if (C === 'M' || C === 'L') line(p[0], p[1]);
      else if (C === 'H') line(p[0], y);
      else if (C === 'V') line(x, p[0]);
      else if (C === 'C') { curve(p); cx = p[2]; cy = p[3]; } else if (C === 'S') { const f = 'CS'.includes(was) && was ? [2 * x - cx, 2 * y - cy] : [x, y]; curve([...f, ...p]); cx = p[0]; cy = p[1]; } else if (C === 'Q' || C === 'T') {
        const f = C === 'Q' ? p : 'QT'.includes(was) && was ? [2 * x - cx, 2 * y - cy] : [x, y], e = C === 'Q' ? p.slice(2) : p, x0 = x, y0 = y;
        curve([x0 + (2 / 3) * (f[0] - x0), y0 + (2 / 3) * (f[1] - y0), e[0] + (2 / 3) * (f[0] - e[0]), e[1] + (2 / 3) * (f[1] - e[1]), e[0], e[1]]);
        cx = f[0]; cy = f[1];
      } else arc(x, y, q, q[5] + ax, q[6] + ay, line);
      was = C;
    }
  }
  return out;
}

/** An arc of an ellipse, from its ends to its middle as the SVG standard has it (F.6.5). */
function arc(x0: number, y0: number, q: number[], x: number, y: number, line: (x: number, y: number) => void): void {
  let rx = Math.abs(q[0]), ry = Math.abs(q[1]);
  if (!rx || !ry) return line(x, y);
  const a = (q[2] * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), dx = (x0 - x) / 2, dy = (y0 - y) / 2, u = c * dx + s * dy, v = c * dy - s * dx;
  const grow = Math.sqrt(Math.max(1, (u / rx) ** 2 + (v / ry) ** 2));
  rx *= grow; ry *= grow;
  const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u || 1))) * (!!q[3] === !!q[4] ? -1 : 1), mx = (k * rx * v) / ry, my = (-k * ry * u) / rx;
  const from = Math.atan2((v - my) / ry, (u - mx) / rx);
  let turn = Math.atan2((-v - my) / ry, (-u - mx) / rx) - from;
  if (q[4] && turn < 0) turn += 2 * Math.PI; else if (!q[4] && turn > 0) turn -= 2 * Math.PI;
  for (let i = 1; i <= 12; i++) { const t = from + (turn * i) / 12, ex = rx * Math.cos(t), ey = ry * Math.sin(t); line(c * (ex + mx) - s * (ey + my) + (x0 + x) / 2, s * (ex + mx) + c * (ey + my) + (y0 + y) / 2); }
}

interface Stop { at: number; color: string; alpha: number }
interface Gradient { stops: Stop[]; far: (u: number, v: number, x: number, y: number) => number }
type Attrs = Record<string, string>;
const attrsOf = (s: string): Attrs => {
  const out: Attrs = {};
  for (const [, k, a, b] of s.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[k] = a ?? b;
  // What `style` says is over what the attributes say.
  for (const [, k, v] of (out.style ?? '').matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) out[k] = v.trim();
  return out;
};
const share = (s: string | undefined, d: number): number => { const v = parseFloat(s ?? ''); return isNaN(v) ? d : s!.trim().endsWith('%') ? v / 100 : v; };

/** What is seen at a cell of an SVG: the shapes over it, later over earlier, each mixed in by how solid it is. */
function svg(source: string, part?: ImagePart): (i: number, j: number) => string {
  const text = source.replace(/<!--[^]*?-->/g, ''), root = attrsOf(/<svg\b([^>]*)>/.exec(text)?.[1] ?? ''), box = numbers(root.viewBox ?? '');
  const [bx, by, bw, bh] = box.length === 4 ? box : [0, 0, parseFloat(root.width) || 100, parseFloat(root.height) || 100], cols = part?.cols ?? 1, rows = part?.rows ?? 1, w = bw / cols, h = bh / rows, left = bx + ((part?.at ?? 0) % cols) * w, top = by + Math.floor((part?.at ?? 0) / cols) * h;
  const grads = new Map<string, Gradient>(), stopsOf = new Map<string, Stop[]>();
  for (const [, kind, head, , body = ''] of text.matchAll(/<(linear|radial)Gradient\b([^>]*?)(\/>|>([^]*?)<\/\1Gradient>)/g)) {
    const a = attrsOf(head), own = a.gradientUnits === 'userSpaceOnUse', g = (k: string, d: number): number => share(a[k], d);
    let stops = [...body.matchAll(/<stop\b([^>]*)>/g)].map(([, s]) => { const t = attrsOf(s), c = t['stop-color'] ?? 'black'; return { at: share(t.offset, 0), color: css(c), alpha: alphaOf(c) * share(t['stop-opacity'], 1) }; });
    if (!stops.length) stops = stopsOf.get((a.href ?? a['xlink:href'] ?? '').slice(1)) ?? [];
    stopsOf.set(a.id, stops);
    const x1 = g('x1', 0), y1 = g('y1', 0), x2 = g('x2', own ? 0 : 1), y2 = g('y2', 0), l = (x2 - x1) ** 2 + (y2 - y1) ** 2, cx = g('cx', 0.5), cy = g('cy', 0.5), r = g('r', 0.5);
    grads.set(a.id, { stops, far: (u, v, x, y) => { const p = own ? x : u, q = own ? y : v; return kind === 'linear' ? ((p - x1) * (x2 - x1) + (q - y1) * (y2 - y1)) / (l || 1) : Math.hypot(p - cx, q - cy) / (r || 1); } });
  }
  const shapes: ((x: number, y: number) => { color: string; alpha: number } | undefined)[] = [];
  // What stands in <defs> and the like is not drawn where it stands.
  const drawn = text.replace(/<(defs|clipPath|mask|symbol|pattern|linearGradient|radialGradient|style|title|desc)\b[^>]*?(?:\/>|>[^]*?<\/\1>)/g, '');
  const up: { a: Attrs; m: M; solid: number }[] = [{ a: { fill: 'black' }, m: [1, 0, 0, 1, 0, 0], solid: 1 }];
  for (const [, end, tag, head, alone] of drawn.matchAll(/<(\/?)(svg|g|a|rect|circle|ellipse|line|polyline|polygon|path)\b([^>]*?)(\/?)>/g)) {
    const group = tag === 'svg' || tag === 'g' || tag === 'a';
    if (end) { if (group && up.length > 1) up.pop(); continue; }
    const own = attrsOf(head), over = up.at(-1)!, a: Attrs = { ...over.a }, m = times(over.m, transform(own.transform)), solid = over.solid * share(own.opacity, 1) * +(own.display !== 'none' && own.visibility !== 'hidden');
    for (const k of ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'color']) if (own[k] !== undefined && own[k] !== 'inherit') a[k] = own[k];
    if (group) { if (!alone) up.push({ a, m, solid }); continue; }
    const n = (k: string): number => parseFloat(own[k] ?? '') * (/%\s*$/.test(own[k] ?? '') ? (/^(y|cy|height|ry)$/.test(k) ? bh : bw) / 100 : 1) || 0;
    let pieces: { pts: number[]; shut: boolean }[];
    if (tag === 'path') pieces = path(own.d ?? '');
    else if (tag === 'polygon' || tag === 'polyline') pieces = [{ pts: numbers(own.points ?? ''), shut: tag === 'polygon' }];
    else if (tag === 'line') pieces = [{ pts: [n('x1'), n('y1'), n('x2'), n('y2')], shut: false }];
    else {
      // A box with round corners, an ellipse: an outline of points.
      const rw = tag === 'rect' ? n('width') / 2 : tag === 'circle' ? n('r') : n('rx'), rh = tag === 'rect' ? n('height') / 2 : tag === 'circle' ? n('r') : n('ry'), mx = tag === 'rect' ? n('x') + rw : n('cx'), my = tag === 'rect' ? n('y') + rh : n('cy');
      const kx = tag === 'rect' ? Math.min(rw, n('rx') || n('ry')) : rw, ky = tag === 'rect' ? Math.min(rh, n('ry') || n('rx')) : rh, pts: number[] = [];
      if (!(rw > 0) || !(rh > 0)) continue;
      for (let q = 0; q < 4; q++) for (let i = 0; i <= (kx ? 8 : 0); i++) { const t = (Math.PI / 2) * (q + i / 8), sx = q === 0 || q === 3 ? 1 : -1, sy = q < 2 ? 1 : -1; pts.push(mx + sx * (rw - kx) + (kx ? kx * Math.cos(t) : 0), my + sy * (rh - ky) + (kx ? ky * Math.sin(t) : 0)); }
      pieces = [{ pts, shut: true }];
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { pts } of pieces) for (let i = 0; i + 1 < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    const det = m[0] * m[3] - m[1] * m[2] || 1, wide = parseFloat(a['stroke-width'] ?? '1') / 2;
    const paint = (what: string | undefined, k: number, x: number, y: number): { color: string; alpha: number } | undefined => {
      const said = what === 'currentColor' ? a.color ?? 'black' : what;
      if (!said || said === 'none') return undefined;
      const gr = grads.get(/^url\(\s*["']?#([^)"']+)/.exec(said)?.[1] ?? '');
      if (!gr) return /^url/.test(said) ? undefined : { color: css(said), alpha: k * alphaOf(said) };
      if (!gr.stops.length) return undefined;
      const f = gr.far((x - x0) / (x1 - x0 || 1), (y - y0) / (y1 - y0 || 1), x, y), i = gr.stops.findIndex((s) => s.at > f), b = gr.stops[i < 0 ? gr.stops.length - 1 : i], c = i < 1 ? b : gr.stops[i - 1], t = i < 1 ? 0 : (f - c.at) / (b.at - c.at || 1);
      return { color: mixed(c.color, b.color, t), alpha: k * (c.alpha + (b.alpha - c.alpha) * t) };
    };
    const line = tag === 'line';
    const here = (X: number, Y: number): number[] => [(m[3] * (X - m[4]) - m[2] * (Y - m[5])) / det, (m[0] * (Y - m[5]) - m[1] * (X - m[4])) / det];
    if (tag !== 'line') shapes.push((X, Y) => {
      const [x, y] = here(X, Y);
      let turns = 0, odd = false;
      for (const { pts } of pieces) for (let i = 0, n = pts.length; i < n; i += 2) {
        const ay = pts[i + 1], ex = pts[(i + 2) % n], ey = pts[(i + 3) % n];
        if (ay > y !== ey > y && x < pts[i] + ((y - ay) / (ey - ay)) * (ex - pts[i])) { turns += ey > ay ? 1 : -1; odd = !odd; }
      }
      return (a['fill-rule'] === 'evenodd' ? odd : turns) ? paint(a.fill, solid * share(a['fill-opacity'], 1), x, y) : undefined;
    });
    if (a.stroke && a.stroke !== 'none' && wide > 0) shapes.push((X, Y) => {
      const [x, y] = here(X, Y);
      for (const { pts, shut } of pieces) for (let i = 0, n = pts.length; i < n - (shut ? 0 : 2); i += 2) {
        const ax = pts[i], ay = pts[i + 1], dx = pts[(i + 2) % n] - ax, dy = pts[(i + 3) % n] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= wide) return paint(a.stroke, solid * share(a['stroke-opacity'], 1), x, y);
      }
      return undefined;
    });
  }
  return (i, j) => {
    const x = left + ((i + 0.5) * w) / N, y = top + ((j + 0.5) * h) / N;
    let c = 'transparent', solid = 0;
    for (const s of shapes) {
      const p = s(x, y);
      if (!p || p.alpha <= 0 || p.color === 'transparent') continue;
      // Over what is there already; with nothing there, its own colour as solid as it is.
      const k = p.alpha + solid * (1 - p.alpha);
      c = solid ? mixed(c, p.color, p.alpha / k) : p.color;
      solid = k;
    }
    return solid >= 0.5 ? css(c) : 'transparent';
  };
}
