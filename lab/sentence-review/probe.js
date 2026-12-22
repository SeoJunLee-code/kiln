// Runs in the measured page before its own scripts. Watches what is drawn, frame by frame, and writes down when.
// It never calls into the page: only the marked elements (CONTRACT.ko.md), the canvas's pixels and keys pressed.
(() => {
  const W = 320, H = 180, KEEP = 45;
  const p = window.__review = { asked: 0, enter: 0, early: false, first: 0, moving: false, press: null, game: '', games: [], frames: [], ticks: [], done: 0, proofFor: '', lines: [], refused: 0, unread: [], keys: [], errors: 0 };
  const small = document.createElement('canvas'); small.width = W; small.height = H;
  const g = small.getContext('2d', { willReadFrequently: true });
  const seen = (e) => { if (!e) return false; const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const text = (e) => (e.innerText || e.textContent || '').trim();
  addEventListener('error', () => { p.errors++; }); addEventListener('unhandledrejection', () => { p.errors++; });
  // The clock: from the moment the sentence is in its box. Its Enter follows at once, and is kept too.
  addEventListener('beforeinput', (e) => { if (e.target?.matches?.('[data-sentence]')) begin(performance.now()); }, true);
  addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Enter' && e.target?.matches?.('[data-sentence]')) p.enter = performance.now(); }, true);
  let was = '', last = -1, beat = 0;
  function begin(t) {
    const c = document.querySelector('canvas[data-game]');
    was = c?.dataset.game ?? ''; last = -1; beat = 0;
    Object.assign(p, { asked: t, enter: 0, first: 0, moving: false, game: '', games: [], frames: [], ticks: [], done: 0, proofFor: '', lines: [], refused: 0, unread: [], keys: [] });
  }
  /** The picture as W x H grey values, or null while it is one colour. */
  function picture(c) {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    try { g.drawImage(c, 0, 0, W, H); } catch { return null; }
    const d = g.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H); let flat = true;
    for (let i = 0, k = 0; i < d.length; i += 4, k++) { out[k] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; if (flat && (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2])) flat = false; }
    return flat ? null : out;
  }
  /** After this frame has been painted. */
  const painted = (f) => { const c = new MessageChannel(); c.port1.onmessage = () => f(performance.now()); c.port2.postMessage(0); };
  function frame() {
    if (p.asked && !p.stop) look();
    // Asked for again only after every callback of this frame has run, so that it comes after the game's own drawing.
    setTimeout(() => requestAnimationFrame(frame), 0);
  }
  function look() {
    const c = document.querySelector('canvas[data-game]'), id = c?.dataset.game ?? '';
    if (id && id !== was && seen(c)) {
      const tick = Number(c.dataset.tick);
      if (p.games.at(-1)?.id !== id) { const at = { id, ms: 0 }; p.games.push(at); painted((t) => { at.ms = t - p.asked; }); last = -1; }
      if (p.frames.length < KEEP && (!p.game || p.game === id)) {
        const im = picture(c);
        if (im && tick !== last) {
          // First picture: not one colour. It counts only once the game has gone on from it (`moving`), so a still made to be early is no game.
          if (!p.first) { p.game = id; p.first = -1; painted((t) => { p.first = t - p.asked; }); }
          else p.moving = true;
          const i = p.frames.length; p.frames.push(im); p.ticks.push([tick, 0]); painted((t) => { p.ticks[i][1] = t - p.asked; });
          last = tick;
        }
        // Held from the first picture on, and pressed again now and then as a person would who sees nothing happen.
        if (p.first && p.press && beat++ % 4 === 0) { const k = p.press; document.activeElement?.blur?.(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k, bubbles: true, cancelable: true })); }
      }
    }
    if (!p.refused && seen(document.querySelector('[data-refused]'))) { p.refused = -1; painted((t) => { p.refused = t - p.asked; }); }
    const q = document.querySelector('[data-proof]');
    if (!p.done && q && q.hasAttribute('data-done') && q.dataset.for && q.dataset.for === id && id !== was) {
      p.done = -1; p.proofFor = q.dataset.for;
      p.lines = [...q.querySelectorAll('[data-result]')].map((e) => ({ result: seen(e) ? e.dataset.result || 'unknown' : 'hidden', what: text(e) }));
      painted((t) => { p.done = t - p.asked; });
    }
    p.unread = [...document.querySelectorAll('[data-unread]')].filter(seen).map(text);
    p.keys = [...document.querySelectorAll('[data-key]')].map((e) => ({ key: e.dataset.key, seen: seen(e) && !!text(e) }));
  }
  requestAnimationFrame(frame);
  /** The kept frames as one base64 string (they are too many numbers for JSON). */
  window.__reviewFrames = async () => { const b = new Blob(p.frames), r = new FileReader(); await new Promise((f) => { r.onload = f; r.readAsDataURL(b); }); return { ticks: p.ticks, data: String(r.result).split(',')[1] ?? '' }; };
  window.__reviewState = () => ({ ...p, frames: p.frames.length, ticks: undefined });
})();
