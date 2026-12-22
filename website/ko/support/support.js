// The sponsor page's script. Without it the page reads the same: the kiln stands still.
// The fire is Kiln itself: `kiln build` puts the engine in fire/ (.github/workflows/pages.yml), and
// this file steps the scene in fire/game/ and has the engine draw its particles over the still
// picture. It is asked for only after the page has loaded, and stops while nobody can see it.
const $ = (id) => document.getElementById(id);

// How many flames, and what that comes to.
const PRICE = 3000, field = $('flames'), row = $('row');
const FLAME = '<svg viewBox="0 0 20 32"><path fill="#e8501c" d="M10 0C12 9 19 13 19 22a9 9 0 0 1-18 0C1 15 8 11 10 0Z"/><path fill="#ffc25a" d="M10 13c1 5 5 6 5 11a5 5 0 0 1-10 0c0-4 4-6 5-11Z"/></svg>';
const count = () => Math.min(1000, Math.max(1, Math.trunc(Number(field.value)) || 1));
const show = () => {
  $('sum').textContent = `${(count() * PRICE).toLocaleString('ko-KR')}원`;
  row.innerHTML = FLAME.repeat(Math.min(count(), 30));
};
const add = (d) => { field.value = Math.min(1000, Math.max(1, count() + d)); show(); };
$('less').onclick = () => add(-1);
$('more').onclick = () => add(1);
field.oninput = show;
field.onchange = () => add(0);
$('pick').onsubmit = (e) => e.preventDefault();
$('pick').hidden = false;
show();

// Copying the account number, and saying so. The button is disabled while there is no number.
const copy = $('copy'), said = $('copied');
copy.onclick = async () => {
  const number = $('number').textContent;
  let ok = false;
  try { await navigator.clipboard.writeText(number); ok = true; } catch { /* said below */ }
  // Cleared first, so a second copy is read out again.
  said.textContent = '';
  setTimeout(() => { said.textContent = ok ? '계좌번호를 복사했습니다.' : '복사하지 못했습니다. 번호를 길게 눌러 복사해 주세요.'; }, 60);
};

// The fire.
const kiln = $('kiln'), button = $('motion'), still = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 760px)');
const SIZE = { wide: 16, tall: 8 }, STEP = 1000 / 60;
let engine, canvas, world, dots, shape, on = !still.matches, seen = true, going = 0;

const load = async () => {
  const at = (p) => new URL(`fire/${p}`, import.meta.url).href;
  const [scene, sim, particles] = await Promise.all(['engine/src/scene.js', 'engine/src/sim.js', 'engine/web/particles.js'].map((p) => import(at(p))));
  const text = {}, images = {};
  await Promise.all([
    ...Object.keys(SIZE).map(async (k) => { const r = await fetch(at(`game/kiln-${k}.kiln`)); if (!r.ok) throw new Error(`no scene ${k}`); text[k] = await r.text(); }),
    ...['flame', 'glow', 'smoke'].map((k) => { const im = images[`${k}.png`] = new Image(); im.src = at(`game/${k}.png`); return im.decode(); }),
  ]);
  return { parse: scene.parseScene, step: sim.step, make: particles.makeParticles, text, image: (p) => images[p] ?? null };
};
const tick = () => { engine.step(world); dots.update(world); };
const open = () => {
  shape = narrow.matches ? 'tall' : 'wide';
  world = engine.parse(engine.text[shape], shape).world;
  dots = engine.make();
  dots.reset();
  // A fire already burning, not one that starts from nothing.
  for (let i = 0; i < 200; i++) tick();
};
let g, scale = 1;
const fit = () => {
  const dpr = Math.min(devicePixelRatio || 1, 1.5), w = kiln.clientWidth, h = kiln.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  scale = w / SIZE[shape];
};
const draw = () => { g.clearRect(0, 0, kiln.clientWidth, kiln.clientHeight); dots.draw(g, world, scale, 0, 0, engine.image); };
let moved = -1e9;
addEventListener('scroll', () => { moved = performance.now(); }, { passive: true });
const run = () => {
  const want = !!engine && on && seen && !document.hidden;
  if (!want) { cancelAnimationFrame(going); going = 0; return; }
  if (going) return;
  let last = performance.now(), owed = 0;
  const frame = (now) => {
    going = requestAnimationFrame(frame);
    // The fire holds still while the page is scrolled: on a slow phone the two together drop frames.
    if (now - moved < 140) { last = now; return; }
    owed = Math.min(owed + now - last, 100);
    last = now;
    // Thirty pictures a second are enough for a fire, and leave a phone room to scroll.
    if (owed < STEP * 1.9) return;
    while (owed >= STEP) { owed -= STEP; tick(); }
    draw();
  };
  going = requestAnimationFrame(frame);
};
const label = () => { button.textContent = on ? '움직임 멈추기' : '움직임 켜기'; document.body.classList.toggle('stopped', !on); };
let asked = false;
const light = async () => {
  if (asked) return;
  asked = true;
  try { engine = await load(); } catch (e) { console.warn(`the still picture stays: ${e.message}`); button.hidden = true; return; }
  canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  open();
  fit();
  draw();
  kiln.append(canvas);
  kiln.classList.add('burning');
  new ResizeObserver(() => { if ((narrow.matches ? 'tall' : 'wide') !== shape) open(); fit(); draw(); }).observe(kiln);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(kiln);
  run();
};
button.onclick = () => { on = !on; label(); if (on) light(); run(); };
still.onchange = () => { on = !still.matches; label(); if (on) light(); run(); };
document.addEventListener('visibilitychange', run);
label();
button.hidden = false;
const later = () => (window.requestIdleCallback ?? ((f) => setTimeout(f, 200)))(() => { if (on) light(); }, { timeout: 1500 });
if (document.readyState === 'complete') later(); else addEventListener('load', later);
