// Draws one frame of a devlog video at a given time, on a canvas the size of the video.
// Deterministic: the picture depends only on t (no timers, no CSS transitions), so make.ts
// can step it frame by frame and get the same video every time.
//
//   stage.setup({ episode, timeline, footage: { NAME: [frame URLs] }, width, height, fps })
//   await stage.frame(t) -> { key }   key repeats when the picture would be the same

const C = {
  bg: '#0e1013', bg2: '#141821', panel: '#181c24', line: '#262b36', text: '#ece9e4', dim: '#8d93a0',
  kiln: '#ff7a2f', godot: '#5aa0d8', win: '#4cc38a', loss: '#ef5b5b', part: '#e0b341', none: '#4a505c',
};
const SANS = '"Noto Sans CJK KR", "Noto Sans KR", NanumGothic, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const MONO = '"DejaVu Sans Mono", "Noto Sans Mono CJK KR", Menlo, Consolas, monospace';

let ep, tl, W, H, U, FPS, ctx, tall, footage = {}, images = new Map();

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
/** 0 before `start`, 1 after `start + dur`, eased between. */
const rise = (t, start, dur = 0.5) => ease((t - start) / dur);
const color = (name) => C[name] ?? name ?? C.text;

function font(px, weight = 400, mono = false) { ctx.font = `${weight} ${Math.round(px * U)}px ${mono ? MONO : SANS}`; }

function wrap(text, maxWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    // Korean wraps at spaces too; a word longer than the line is broken by characters.
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxWidth || !line) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

function textBlock(text, x, y, maxWidth, lineHeight, align = 'left') {
  ctx.textAlign = align;
  const lines = wrap(text, maxWidth);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight));
  return lines.length * lineHeight;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function background() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.bg2);
  g.addColorStop(1, C.bg);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // A faint grid: the engine's world is cells and ticks.
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  const step = 60 * U;
  ctx.beginPath();
  for (let x = (W % step) / 2; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = (H % step) / 2; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();
}

function hud() {
  const m = 48 * U;
  font(28, 700);
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.kiln;
  ctx.textAlign = 'left';
  ctx.fillText('▲ KILN', m, m);
  if (ep.tag) {
    const w = ctx.measureText('▲ KILN').width;
    font(28, 400);
    ctx.fillStyle = C.dim;
    ctx.fillText(`  ${ep.tag}`, m + w, m);
  }
  if (ep.corner) {
    font(28, 400);
    ctx.fillStyle = C.dim;
    ctx.textAlign = tall ? 'left' : 'right';
    ctx.fillText(ep.corner, tall ? m : W - m, tall ? m + 42 * U : m);
  }
}

/** The area a visual draws in: below the HUD, above the captions. */
function area() {
  const m = 96 * U;
  if (!tall) return { x: m, y: 130 * U, w: W - 2 * m, h: H - (ep.burn ? (W === H ? 400 : 330) : ep.size === 'card' ? 180 : 230) * U };
  return { x: 64 * U, y: 260 * U, w: W - 128 * U, h: H * 0.56 };
}

// ---- visuals: each draws scene `v` at `t` seconds into it, `d` the scene's length, and
// returns the time after which it stops moving (Infinity for footage).

const V = {
  title(v, t) {
    const a = area(), y0 = a.y + a.h * (tall ? 0.3 : 0.4);
    ctx.globalAlpha = rise(t, 0.05, 0.6);
    ctx.textBaseline = 'alphabetic';
    font(tall ? 92 : 96, 800);
    ctx.fillStyle = C.text;
    const h = textBlock(v.title, a.x + a.w / 2, y0 + (1 - rise(t, 0.05, 0.6)) * 30 * U, a.w, (tall ? 108 : 112) * U, 'center');
    ctx.globalAlpha = rise(t, 0.5, 0.6);
    font(tall ? 44 : 40, 400);
    ctx.fillStyle = C.dim;
    if (v.sub) textBlock(v.sub, a.x + a.w / 2, y0 + h + 30 * U, a.w * 0.9, 56 * U, 'center');
    ctx.globalAlpha = 1;
    return 1.2;
  },

  stat(v, t) {
    const a = area(), cx = a.x + a.w / 2;
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = rise(t, 0, 0.4);
    font(tall ? 46 : 42, 500);
    ctx.fillStyle = C.dim;
    let y = a.y + a.h * (tall ? 0.18 : 0.16);
    if (v.label) y += textBlock(v.label, cx, y, a.w, 56 * U, 'center');
    // Count up the number in the value, keeping its decimals: "4.07×" goes 0.00 → 4.07.
    const m = /^(\D*)(\d+(?:\.(\d+))?)(.*)$/.exec(v.value);
    let shown = v.value;
    if (m && v.count !== false) {
      const k = rise(t, 0.15, 1.0), n = parseFloat(m[2]) * k;
      shown = `${m[1]}${n.toFixed(m[3]?.length ?? 0)}${m[4]}`;
    }
    ctx.globalAlpha = 1;
    font(tall ? 300 : 280, 900);
    ctx.fillStyle = color(v.color ?? 'kiln');
    ctx.textAlign = 'center';
    ctx.fillText(shown, cx, y + (tall ? 290 : 260) * U);
    y += (tall ? 360 : 330) * U;
    ctx.globalAlpha = rise(t, 0.9, 0.5);
    font(tall ? 44 : 40, 500);
    ctx.fillStyle = C.text;
    if (v.sub) y += textBlock(v.sub, cx, y, a.w * 0.92, 56 * U, 'center') + 10 * U;
    ctx.globalAlpha = rise(t, 1.3, 0.5);
    font(30, 400);
    ctx.fillStyle = C.dim;
    if (v.note) textBlock(v.note, cx, y + 24 * U, a.w * 0.9, 42 * U, 'center');
    ctx.globalAlpha = 1;
    return 1.8;
  },

  bars(v, t) {
    const a = area();
    ctx.textBaseline = 'alphabetic';
    font(tall ? 56 : 58, 700);
    ctx.fillStyle = C.text;
    let y = a.y + a.h * 0.1 + 56 * U;
    y += textBlock(v.title, a.x, y, a.w, 70 * U) + 50 * U;
    const max = Math.max(...v.rows.map((r) => r.value)) * 1.0;
    const labelW = tall ? 0 : 250 * U, barH = (tall ? 96 : 100) * U, gap = (tall ? 120 : 70) * U;
    v.rows.forEach((r, i) => {
      const k = rise(t, 0.3 + i * 0.35, 0.9);
      font(tall ? 46 : 50, 700);
      ctx.fillStyle = color(r.color);
      ctx.textAlign = 'left';
      if (tall) { ctx.fillText(r.label, a.x, y); y += 20 * U; }
      else ctx.fillText(r.label, a.x, y + barH * 0.66);
      const bw = (a.w - labelW - 260 * U) * (r.value / max) * k;
      roundRect(a.x + labelW, y, Math.max(bw, 2), barH, 10 * U);
      ctx.fillStyle = color(r.color);
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.globalAlpha = rise(t, 0.6 + i * 0.35, 0.5);
      font(tall ? 52 : 58, 800);
      ctx.fillStyle = C.text;
      ctx.fillText(r.text ?? String(r.value), a.x + labelW + bw + 20 * U, y + barH * 0.68);
      ctx.globalAlpha = 1;
      if (r.note) {
        font(32, 400);
        ctx.fillStyle = C.dim;
        ctx.globalAlpha = rise(t, 0.8 + i * 0.35, 0.5);
        ctx.fillText(r.note, a.x + labelW, y + barH + 44 * U);
        ctx.globalAlpha = 1;
      }
      y += barH + gap + (r.note ? 44 * U : 0);
    });
    if (v.note) {
      ctx.globalAlpha = rise(t, 1.2, 0.5);
      font(32, 400);
      ctx.fillStyle = C.dim;
      textBlock(v.note, a.x, y + 10 * U, a.w, 44 * U);
      ctx.globalAlpha = 1;
    }
    return 0.9 + v.rows.length * 0.35 + 0.5;
  },

  grid(v, t) {
    const a = area();
    ctx.textBaseline = 'middle';
    font(tall ? 56 : 58, 700);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'left';
    let y = a.y + a.h * 0.06 + 40 * U;
    ctx.textBaseline = 'alphabetic';
    y += textBlock(v.title, a.x, y + 16 * U, a.w, 70 * U) + 50 * U;
    ctx.textBaseline = 'middle';
    const cols = v.cols.length, labelW = (tall ? 250 : 440) * U, cw = (a.w - labelW) / cols, rh = (tall ? 150 : 140) * U;
    font(tall ? 44 : 46, 700);
    v.cols.forEach((c, j) => {
      ctx.fillStyle = color(c.color);
      ctx.textAlign = 'center';
      ctx.fillText(c.label, a.x + labelW + cw * (j + 0.5), y);
    });
    y += 50 * U;
    v.rows.forEach((r, i) => {
      font(tall ? 40 : 44, 500);
      ctx.fillStyle = C.text;
      ctx.textAlign = 'left';
      ctx.globalAlpha = rise(t, 0.1 + i * 0.25, 0.4);
      textBlock(r.label, a.x, y + rh / 2 - (wrap(r.label, labelW - 20 * U).length - 1) * 25 * U, labelW - 20 * U, 50 * U);
      r.cells.forEach((cell, j) => {
        const k = rise(t, 0.3 + i * 0.25 + j * 0.12, 0.35);
        const x = a.x + labelW + cw * j + 10 * U, w = cw - 20 * U;
        ctx.globalAlpha = k;
        roundRect(x, y + 8 * U, w, rh - 16 * U, 12 * U);
        ctx.fillStyle = C.panel;
        ctx.fill();
        ctx.lineWidth = 3 * U;
        ctx.strokeStyle = color(cell.tone === 'win' ? 'win' : cell.tone === 'loss' ? 'loss' : 'line');
        ctx.stroke();
        font(tall ? 58 : 60, 800);
        ctx.fillStyle = color(cell.tone === 'win' ? 'win' : cell.tone === 'loss' ? 'loss' : 'text');
        ctx.textAlign = 'center';
        ctx.fillText(cell.text, x + w / 2, y + rh / 2 - (cell.sub ? 16 * U : 0));
        if (cell.sub) { font(28, 400); ctx.fillStyle = C.dim; ctx.fillText(cell.sub, x + w / 2, y + rh / 2 + 36 * U); }
        ctx.globalAlpha = 1;
      });
      y += rh;
    });
    if (v.note) {
      ctx.textBaseline = 'alphabetic';
      ctx.globalAlpha = rise(t, 1.2, 0.5);
      font(32, 400);
      ctx.fillStyle = C.dim;
      ctx.textAlign = 'left';
      textBlock(v.note, a.x, y + 60 * U, a.w, 44 * U);
      ctx.globalAlpha = 1;
    }
    return 0.3 + v.rows.length * 0.25 + v.cols.length * 0.12 + 0.6;
  },

  stack(v, t) {
    const a = area();
    ctx.textBaseline = 'alphabetic';
    font(tall ? 56 : 58, 700);
    ctx.fillStyle = C.text;
    let y = a.y + a.h * 0.1 + 56 * U;
    y += textBlock(v.title, a.x, y, a.w, 70 * U) + 50 * U;
    const total = v.parts.reduce((s, p) => s + p.value, 0), bh = (tall ? 140 : 150) * U;
    let x = a.x;
    const k = rise(t, 0.2, 1.2);
    v.parts.forEach((p) => {
      const w = (a.w * p.value / total) * k;
      ctx.fillStyle = color(p.color);
      ctx.fillRect(x, y, Math.max(0, w - 4 * U), bh);
      if (w > 70 * U) {
        font(56, 800);
        ctx.fillStyle = C.bg;
        ctx.textAlign = 'center';
        ctx.fillText(String(p.value), x + w / 2, y + bh * 0.64);
      }
      x += w;
    });
    y += bh + 60 * U;
    v.parts.forEach((p, i) => {
      ctx.globalAlpha = rise(t, 0.8 + i * 0.2, 0.4);
      const col = tall ? 0 : i % 2, row = tall ? i : Math.floor(i / 2);
      const lx = a.x + col * a.w / 2, ly = y + row * 76 * U;
      ctx.fillStyle = color(p.color);
      ctx.fillRect(lx, ly - 34 * U, 34 * U, 34 * U);
      font(tall ? 42 : 44, 500);
      ctx.fillStyle = C.text;
      ctx.textAlign = 'left';
      ctx.fillText(`${p.value}  ${p.label}`, lx + 54 * U, ly);
      ctx.globalAlpha = 1;
    });
    y += Math.ceil(v.parts.length / (tall ? 1 : 2)) * 76 * U;
    if (v.note) {
      ctx.globalAlpha = rise(t, 1.6, 0.5);
      font(32, 400);
      ctx.fillStyle = C.dim;
      textBlock(v.note, a.x, y + 40 * U, a.w, 44 * U);
      ctx.globalAlpha = 1;
    }
    return 2.2;
  },

  /** Numbers side by side, each with what it is and where it came from: a week in one picture. */
  tiles(v, t) {
    const a = area(), n = v.tiles.length, cols = v.cols ?? (tall ? 1 : n === 4 ? 2 : Math.min(n, 3));
    ctx.textBaseline = 'alphabetic';
    font(tall ? 56 : 58, 700);
    ctx.fillStyle = C.text;
    let y = a.y + 56 * U;
    if (v.title) y += textBlock(v.title, a.x, y, a.w, 70 * U) + 30 * U;
    const rows = Math.ceil(n / cols), gap = 28 * U, footer = v.note ? 70 * U : 0;
    const tw = (a.w - gap * (cols - 1)) / cols, th = Math.min(330 * U, (a.y + a.h - y - footer - gap * (rows - 1)) / rows);
    v.tiles.forEach((tile, i) => {
      const x = a.x + (i % cols) * (tw + gap), ty = y + Math.floor(i / cols) * (th + gap);
      ctx.globalAlpha = rise(t, 0.1 + i * 0.15, 0.4);
      roundRect(x, ty, tw, th, 18 * U);
      ctx.fillStyle = C.panel;
      ctx.fill();
      ctx.lineWidth = 3 * U;
      ctx.strokeStyle = color(tile.tone === 'win' ? 'win' : tile.tone === 'loss' ? 'loss' : 'line');
      ctx.stroke();
      const pad = 30 * U;
      font(30, 500);
      ctx.fillStyle = C.dim;
      ctx.textAlign = 'left';
      ctx.fillText(tile.label, x + pad, ty + pad + 26 * U);
      font(Math.min(120, th / U * 0.36), 900);
      ctx.fillStyle = color(tile.color ?? (tile.tone === 'win' ? 'win' : tile.tone === 'loss' ? 'loss' : 'text'));
      ctx.fillText(tile.value, x + pad, ty + th * 0.62);
      if (tile.note) {
        font(26, 400);
        ctx.fillStyle = C.dim;
        textBlock(tile.note, x + pad, ty + th - pad - (wrap(tile.note, tw - 2 * pad).length - 1) * 34 * U, tw - 2 * pad, 34 * U);
      }
      ctx.globalAlpha = 1;
    });
    if (v.note) {
      ctx.globalAlpha = rise(t, 0.4 + n * 0.15, 0.4);
      font(26, 400);
      ctx.fillStyle = C.dim;
      ctx.textAlign = 'left';
      textBlock(v.note, a.x, y + rows * (th + gap) + 36 * U, a.w, 34 * U);
      ctx.globalAlpha = 1;
    }
    return 0.6 + n * 0.15;
  },

  terminal(v, t, d) { return console_(v, t, d, false); },
  code(v, t, d) { return console_(v, t, d, true); },

  clip(v, t) {
    const a = area(), frames = footage[v.src] ?? [];
    const img = frames.length ? images.get(frames[Math.min(frames.length - 1, Math.floor(t * FPS)) % frames.length]) : null;
    const capH = v.caption ? 70 * U : 0;
    let w = a.w, h = a.h - capH;
    if (img) { const r = img.width / img.height; if (w / h > r) w = h * r; else h = w / r; }
    const x = a.x + (a.w - w) / 2, y = a.y + (a.h - capH - h) / 2;
    ctx.save();
    roundRect(x, y, w, h, 16 * U);
    ctx.clip();
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
    if (img) ctx.drawImage(img, x, y, w, h);
    ctx.restore();
    roundRect(x, y, w, h, 16 * U);
    ctx.lineWidth = 2 * U;
    ctx.strokeStyle = C.line;
    ctx.stroke();
    if (v.caption) {
      font(30, 400, true);
      ctx.fillStyle = C.dim;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(v.caption, a.x + a.w / 2, y + h + 50 * U);
    }
    return Infinity;
  },

  list(v, t) {
    const a = area();
    ctx.textBaseline = 'alphabetic';
    font(tall ? 56 : 62, 700);
    ctx.fillStyle = C.text;
    let y = a.y + a.h * 0.1 + 56 * U;
    y += textBlock(v.title, a.x, y, a.w, 74 * U) + 56 * U;
    v.items.forEach((item, i) => {
      const k = rise(t, 0.3 + i * (v.step ?? 0.5), 0.4);
      ctx.globalAlpha = k;
      const x = a.x + (1 - k) * 30 * U;
      font(tall ? 46 : 50, 700);
      ctx.fillStyle = color(item.color ?? 'kiln');
      ctx.textAlign = 'left';
      ctx.fillText(item.mark ?? '→', x, y);
      font(tall ? 46 : 48, 500);
      ctx.fillStyle = C.text;
      const h = textBlock(item.text ?? item, x + 76 * U, y, a.w - 76 * U, 62 * U);
      ctx.globalAlpha = 1;
      y += h + (tall ? 40 : 34) * U;
    });
    return 0.7 + v.items.length * (v.step ?? 0.5);
  },

  countdown(v, t) {
    const a = area(), cx = a.x + a.w / 2;
    const day = 86400000, from = Date.parse(v.from), to = Date.parse(v.to), now = Date.parse(v.now ?? v.from);
    const left = Math.round((to - now) / day), all = Math.round((to - from) / day);
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = rise(t, 0, 0.4);
    font(tall ? 44 : 40, 500);
    ctx.fillStyle = C.dim;
    let y = a.y + a.h * 0.14;
    y += textBlock(v.label, cx, y, a.w, 54 * U, 'center');
    ctx.globalAlpha = 1;
    font(tall ? 260 : 240, 900);
    ctx.fillStyle = C.kiln;
    ctx.textAlign = 'center';
    ctx.fillText(`D-${left}`, cx, y + 240 * U);
    y += 320 * U;
    const bw = a.w * (tall ? 1 : 0.7), bx = cx - bw / 2, k = rise(t, 0.3, 1.0);
    roundRect(bx, y, bw, 22 * U, 11 * U);
    ctx.fillStyle = C.panel;
    ctx.fill();
    roundRect(bx, y, Math.max(22 * U, bw * ((all - left) / all) * k), 22 * U, 11 * U);
    ctx.fillStyle = C.kiln;
    ctx.fill();
    font(26, 400, true);
    ctx.fillStyle = C.dim;
    ctx.textAlign = 'left';
    ctx.fillText(v.from, bx, y + 64 * U);
    ctx.textAlign = 'right';
    ctx.fillText(v.to, bx + bw, y + 64 * U);
    if (v.sub) {
      ctx.globalAlpha = rise(t, 0.9, 0.5);
      font(tall ? 40 : 36, 500);
      ctx.fillStyle = C.text;
      textBlock(v.sub, cx, y + 150 * U, a.w * 0.9, 50 * U, 'center');
      ctx.globalAlpha = 1;
    }
    return 1.4;
  },

  end(v, t) {
    const a = area(), cx = a.x + a.w / 2;
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = rise(t, 0, 0.5);
    font(tall ? 80 : 84, 800);
    ctx.fillStyle = C.text;
    let y = a.y + a.h * 0.3;
    y += textBlock(v.title, cx, y, a.w, 96 * U, 'center') + 20 * U;
    (v.lines ?? []).forEach((l, i) => {
      ctx.globalAlpha = rise(t, 0.5 + i * 0.3, 0.4);
      font(tall ? 42 : 44, l.mono ? 500 : 400, !!l.mono);
      ctx.fillStyle = color(l.color ?? 'dim');
      y += textBlock(l.text ?? l, cx, y + 40 * U, a.w, 58 * U, 'center') + 20 * U;
    });
    ctx.globalAlpha = 1;
    return 0.9 + (v.lines?.length ?? 0) * 0.3;
  },
};

function console_(v, t, d, numbered) {
  const a = area();
  const pad = 30 * U, bar = 54 * U;
  roundRect(a.x, a.y, a.w, a.h, 16 * U);
  ctx.fillStyle = '#0a0c10';
  ctx.fill();
  ctx.lineWidth = 2 * U;
  ctx.strokeStyle = C.line;
  ctx.stroke();
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.beginPath();
    ctx.arc(a.x + pad + i * 30 * U, a.y + bar / 2, 9 * U, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  });
  font(24, 400, true);
  ctx.fillStyle = C.dim;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(v.title ?? '', a.x + a.w / 2, a.y + bar / 2);
  // Lines come in over the first part of the scene, a typed command more slowly than its output.
  const lines = v.lines, size = v.size ?? (tall ? 26 : 30), lh = size * 1.45 * U;
  const span = Math.min(d * 0.7, v.reveal ?? lines.length * 0.25 + 1);
  const shown = clamp(t / span) * lines.length;
  font(size, 400, true);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const visible = Math.floor((a.h - bar - pad) / lh);
  const first = Math.max(0, Math.ceil(shown) - visible);
  for (let i = first; i < Math.min(lines.length, Math.ceil(shown)); i++) {
    let s = lines[i];
    if (i === Math.floor(shown) && s.startsWith('$ ')) s = s.slice(0, Math.floor((shown % 1) * s.length));
    const y = a.y + bar + pad / 2 + (i - first + 1) * lh;
    let x = a.x + pad;
    if (numbered) {
      ctx.fillStyle = C.none;
      ctx.fillText(String(i + 1).padStart(2, ' '), x, y);
      x += size * 2.4 * U;
    }
    ctx.fillStyle = s.startsWith('$ ') ? C.kiln : /^(pass|ok)\b/.test(s) ? C.win : /^(FAIL|E )/.test(s) ? C.loss : s.startsWith('#') ? C.dim : C.text;
    ctx.fillText(s, x, y);
  }
  return span + 0.1;
}

/** The sentence being spoken at t (seconds from the start of the video), drawn as a caption. */
function captions(t, scene) {
  const lang = ep.burn;
  const cue = scene.cues.find((c) => t >= c.start && t < c.end + 0.2);
  if (!lang || !cue?.text[lang]) return '';
  const text = cue.text[lang];
  font(tall ? 50 : 42, 700);
  const maxW = W * (tall ? 0.86 : 0.8), lh = (tall ? 66 : 56) * U;
  const lines = wrap(text, maxW);
  const yBase = tall ? H * 0.80 : H - 90 * U - (lines.length - 1) * lh;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 48 * U;
  roundRect(W / 2 - w / 2, yBase - lh * 0.95, w, lines.length * lh + 26 * U, 14 * U);
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, yBase + i * lh));
  return text;
}

window.stage = {
  async setup(o) {
    ep = o.episode; tl = o.timeline; W = o.width; H = o.height; FPS = o.fps;
    tall = H > W;
    U = Math.min(W, H) / 1080;
    const canvas = document.getElementById('c');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d');
    footage = o.footage ?? {};
    await Promise.all(Object.values(footage).flat().map((src) => new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => { images.set(src, img); ok(); };
      img.onerror = () => fail(new Error(`no image ${src}`));
      img.src = src;
    })));
    await Promise.all([`700 40px ${SANS}`, `400 40px ${SANS}`, `400 30px ${MONO}`].map((f) => document.fonts.load(f, '가A')));
    return { images: images.size };
  },

  async frame(t) {
    const scene = tl.scenes.find((s) => t < s.end) ?? tl.scenes[tl.scenes.length - 1];
    const local = t - scene.start, d = scene.end - scene.start, v = ep.scenes[scene.index].visual;
    ctx.globalAlpha = 1;
    background();
    hud();
    const fade = clamp(local / 0.25);
    ctx.save();
    ctx.globalAlpha = 1;
    const draw = V[v.kind];
    if (!draw) throw new Error(`no visual '${v.kind}'`);
    // Fade a scene in by drawing it, then laying the background back over it.
    const settles = draw(v, local, d);
    ctx.restore();
    if (fade < 1) {
      ctx.globalAlpha = 1 - fade;
      ctx.fillStyle = C.bg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    const said = captions(t, scene);
    const still = fade >= 1 && local > settles;
    return { key: still ? `${scene.index}|${said}` : null };
  },
};
