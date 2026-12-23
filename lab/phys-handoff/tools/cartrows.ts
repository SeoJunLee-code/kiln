// node carts.ts ROOT N : N carts, each a little otherwise (speed of the motor, density, size, where it starts), 600 ticks: gone aside |z| mm, yaw deg, pin open
const [root, N] = [process.argv[2], +process.argv[3]]; const { textOf } = await import('/home/user/kiln/bench/physversus/kiln.ts'), { sceneOf } = await import('/home/user/kiln/bench/physversus/scenes.ts');
const { parseScene } = await import(root + '/src/scene.ts'), { step } = await import(root + '/src/sim.ts'), { loadBackend } = await import(root + '/src/physics.ts'); await loadBackend('box3d');
let q = 7; const r = (): number => { q = (q + 0x6d2b79f5) >>> 0; let t = q; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rows: number[][] = [];
for (let i = 0; i < N; i++) { const s = structuredClone(sceneOf('cart')); const X = r() * 10 - 5, Z = r() * 4 - 2, sp = 0.5 + r(), d = 0.5 + 2 * r(); for (const b of s.bodies) if (b.kind === 'dynamic') { b.at = [b.at[0] + X, b.at[1], b.at[2] + Z]; if (b.name === 'cart') b.density = d; } for (const h of s.hinges) { h.at = [h.at[0] + X, h.at[1], h.at[2] + Z]; if (h.motor) h.motor = [h.motor[0] * sp, h.motor[1]]; }
  const w = parseScene(textOf(s, 'box3d')).world, id = w.ids.get('cart'), z0 = w.get(id,"pos").z, x0=w.get(id,"pos").x; for (let k = 0; k < 600; k++) step(w); const p=w.get(id,"pos"),qq=w.get(id,"quat"); rows.push([Math.abs(w.get(id, 'pos').z - z0) / 65.536, sp, d, X, Z, 2*Math.asin(qq.y/65536)*57.3, (p.x-x0)/65536]); }

rows.sort((a,b)=>b[0]-a[0]); for (const r of [...rows.slice(0,14),...rows.slice(-6)]) console.log(r.map(x=>x.toFixed(2).padStart(9)).join("")); process.exit()
